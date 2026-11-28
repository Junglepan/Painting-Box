//! Image encoding + disk write. Format dispatched from output path extension.

use std::{
    collections::HashSet,
    fs::File,
    io::{BufWriter, Seek, Write},
    path::{Path, PathBuf},
    sync::{Mutex, OnceLock},
};

use crate::render::types::ExportConflictStrategy;
use image::{
    codecs::{png::PngEncoder, webp::WebPEncoder},
    ImageEncoder, RgbaImage,
};

#[derive(Debug, PartialEq, Eq)]
pub enum ExportOutcome {
    Written(PathBuf),
    Skipped,
}

fn active_outputs() -> &'static Mutex<HashSet<PathBuf>> {
    static OUTPUTS: OnceLock<Mutex<HashSet<PathBuf>>> = OnceLock::new();
    OUTPUTS.get_or_init(|| Mutex::new(HashSet::new()))
}

struct OutputReservation(PathBuf);

impl Drop for OutputReservation {
    fn drop(&mut self) {
        if let Ok(mut outputs) = active_outputs().lock() {
            outputs.remove(&self.0);
        }
    }
}

fn output_key(path: &Path) -> Result<PathBuf, String> {
    let parent = path
        .parent()
        .filter(|parent| !parent.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    let parent = parent
        .canonicalize()
        .map_err(|err| format!("无法访问导出目录：{err}"))?;
    let name = path
        .file_name()
        .ok_or_else(|| "导出路径缺少文件名".to_string())?;
    let key = parent.join(name);
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    let key = PathBuf::from(key.to_string_lossy().to_lowercase());
    Ok(key)
}

pub fn save_image(image: &RgbaImage, path: &Path, quality: u8) -> Result<(), String> {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .unwrap_or_else(|| "png".into());

    write_export(
        path,
        ExportConflictStrategy::Overwrite,
        |_| Ok(()),
        |file| write_image(image, file, &ext, quality),
    )
    .map(|_| ())
}

pub(crate) fn write_export(
    path: &Path,
    strategy: ExportConflictStrategy,
    validate_overwrite: impl Fn(&Path) -> Result<(), String>,
    write: impl FnOnce(&mut File) -> Result<(), String>,
) -> Result<ExportOutcome, String> {
    let _reservation = if strategy != ExportConflictStrategy::Rename {
        let key = output_key(path)?;
        let mut outputs = active_outputs()
            .lock()
            .map_err(|_| "无法读取导出任务状态".to_string())?;
        if outputs.contains(&key) {
            return Err("该目标文件正在导出，请稍后重试或选择其他文件名".to_string());
        }
        let exists = output_exists(path)?;
        if strategy == ExportConflictStrategy::Skip && exists {
            return Ok(ExportOutcome::Skipped);
        }
        outputs.insert(key.clone());
        Some(OutputReservation(key))
    } else {
        None
    };
    if strategy == ExportConflictStrategy::Overwrite {
        validate_overwrite(path)?;
    }
    let parent = path
        .parent()
        .filter(|parent| !parent.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    let mut temporary = tempfile::Builder::new()
        .prefix(".painting-box-")
        .tempfile_in(parent)
        .map_err(|err| format!("无法创建临时导出文件：{err}"))?;
    write(temporary.as_file_mut())?;
    temporary
        .as_file()
        .sync_all()
        .map_err(|err| format!("无法完成导出文件写入：{err}"))?;
    if strategy == ExportConflictStrategy::Overwrite {
        validate_overwrite(path)?;
        temporary
            .persist(path)
            .map_err(|err| format!("无法提交导出文件：{err}"))?;
        return Ok(ExportOutcome::Written(path.to_path_buf()));
    }

    let mut candidate = path.to_path_buf();
    let mut suffix = 0_u32;
    loop {
        let outputs = active_outputs()
            .lock()
            .map_err(|_| "无法读取导出任务状态".to_string())?;
        if strategy == ExportConflictStrategy::Rename && outputs.contains(&output_key(&candidate)?)
        {
            suffix = suffix
                .checked_add(1)
                .ok_or_else(|| "无法分配导出文件名".to_string())?;
            candidate = renamed_path(path, suffix)?;
            continue;
        }
        match temporary.persist_noclobber(&candidate) {
            Ok(_) => return Ok(ExportOutcome::Written(candidate)),
            Err(err)
                if err.error.kind() == std::io::ErrorKind::AlreadyExists
                    || (strategy == ExportConflictStrategy::Rename && candidate.is_dir()) =>
            {
                temporary = err.file;
                if strategy == ExportConflictStrategy::Skip {
                    output_exists(&candidate)?;
                    return Ok(ExportOutcome::Skipped);
                }
                suffix = suffix
                    .checked_add(1)
                    .ok_or_else(|| "无法分配导出文件名".to_string())?;
                candidate = renamed_path(path, suffix)?;
            }
            Err(err) => return Err(format!("无法提交导出文件：{err}")),
        }
    }
}

fn output_exists(path: &Path) -> Result<bool, String> {
    match std::fs::symlink_metadata(path) {
        Ok(metadata) if metadata.is_dir() || path.is_dir() => {
            Err("导出路径指向文件夹，请选择文件名".to_string())
        }
        Ok(_) => Ok(true),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(false),
        Err(err) => Err(format!("无法检查导出路径：{err}")),
    }
}

fn renamed_path(path: &Path, suffix: u32) -> Result<PathBuf, String> {
    let mut name = path
        .file_stem()
        .ok_or_else(|| "导出路径缺少文件名".to_string())?
        .to_os_string();
    name.push(format!("_{suffix}"));
    if let Some(extension) = path.extension() {
        name.push(".");
        name.push(extension);
    }
    Ok(path.with_file_name(name))
}

pub(crate) fn write_image(
    image: &RgbaImage,
    writer: impl Write + Seek,
    extension: &str,
    quality: u8,
) -> Result<(), String> {
    let mut w = BufWriter::new(writer);
    let q = quality.clamp(60, 100);

    match extension {
        "jpg" | "jpeg" => {
            let jpeg = turbojpeg::compress_image(image, q as i32, turbojpeg::Subsamp::None)
                .map_err(|e| format!("JPEG 导出失败：{e}"))?;
            std::io::Write::write_all(&mut w, &jpeg).map_err(|e| format!("JPEG 写入失败：{e}"))?;
        }
        "webp" => {
            WebPEncoder::new_lossless(&mut w)
                .write_image(
                    image.as_raw(),
                    image.width(),
                    image.height(),
                    image::ExtendedColorType::Rgba8,
                )
                .map_err(|e| format!("WebP 导出失败：{e}"))?;
        }
        _ => {
            PngEncoder::new(&mut w)
                .write_image(
                    image.as_raw(),
                    image.width(),
                    image.height(),
                    image::ExtendedColorType::Rgba8,
                )
                .map_err(|e| format!("PNG 导出失败：{e}"))?;
        }
    }
    w.flush().map_err(|e| format!("导出文件写入失败：{e}"))
}

#[cfg(test)]
mod tests {
    use super::{save_image, write_export, write_image, ExportConflictStrategy, ExportOutcome};
    use std::io::{self, Cursor, Seek, SeekFrom, Write};

    struct FlushFailure<W>(W);

    impl<W: Write> Write for FlushFailure<W> {
        fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
            self.0.write(bytes)
        }

        fn flush(&mut self) -> io::Result<()> {
            Err(io::Error::other("disk flush failed"))
        }
    }

    impl<W: Seek> Seek for FlushFailure<W> {
        fn seek(&mut self, position: SeekFrom) -> io::Result<u64> {
            self.0.seek(position)
        }
    }

    #[test]
    fn encoding_failure_preserves_existing_output() {
        let dir = tempfile::tempdir().expect("create test directory");
        let path = dir.path().join("export.jpg");
        std::fs::write(&path, b"previous export").expect("write previous export");
        let result = save_image(&image::RgbaImage::new(0, 0), &path, 92);
        assert!(result.is_err(), "zero-sized JPEG must fail to encode");
        assert_eq!(
            std::fs::read(&path).expect("read previous export"),
            b"previous export"
        );
        assert_eq!(
            std::fs::read_dir(dir.path())
                .expect("list output directory")
                .count(),
            1
        );
    }

    #[test]
    fn encoding_failure_leaves_no_output_or_temporary_files() {
        let dir = tempfile::tempdir().expect("create test directory");
        let path = dir.path().join("export.jpg");
        let result = save_image(&image::RgbaImage::new(0, 0), &path, 92);
        assert!(result.is_err());
        assert_eq!(
            std::fs::read_dir(dir.path())
                .expect("list output directory")
                .count(),
            0
        );
    }

    #[test]
    fn skip_preserves_existing_file_without_encoding() {
        let dir = tempfile::tempdir().expect("create test directory");
        let path = dir.path().join("export.png");
        std::fs::write(&path, b"existing").expect("write existing export");
        let result = write_export(
            &path,
            ExportConflictStrategy::Skip,
            |_| Ok(()),
            |_| {
                panic!("skip must not encode an existing output");
            },
        )
        .expect("skip existing output");
        assert_eq!(result, ExportOutcome::Skipped);
        assert_eq!(
            std::fs::read(&path).expect("read existing export"),
            b"existing"
        );
        assert_eq!(
            std::fs::read_dir(dir.path())
                .expect("list directory")
                .count(),
            1
        );
    }

    #[test]
    fn skip_handles_a_file_created_during_encoding() {
        let dir = tempfile::tempdir().expect("create test directory");
        let path = dir.path().join("export.png");
        let result = write_export(
            &path,
            ExportConflictStrategy::Skip,
            |_| Ok(()),
            |file| {
                file.write_all(b"encoded").expect("write staging file");
                std::fs::write(&path, b"racing writer").expect("write competing file");
                Ok(())
            },
        )
        .expect("skip competing export");
        assert_eq!(result, ExportOutcome::Skipped);
        assert_eq!(
            std::fs::read(&path).expect("read competing file"),
            b"racing writer"
        );
        assert_eq!(
            std::fs::read_dir(dir.path())
                .expect("list directory")
                .count(),
            1
        );
    }

    #[test]
    fn rename_avoids_every_existing_candidate_without_encoding_again() {
        let dir = tempfile::tempdir().expect("create test directory");
        let path = dir.path().join("export.png");
        let first = dir.path().join("export_1.png");
        let expected = dir.path().join("export_2.png");
        let encodes = std::cell::Cell::new(0);
        let result = write_export(
            &path,
            ExportConflictStrategy::Rename,
            |_| Ok(()),
            |file| {
                encodes.set(encodes.get() + 1);
                file.write_all(b"encoded").expect("write staging file");
                std::fs::write(&path, b"racing writer").expect("write competing file");
                std::fs::write(&first, b"another writer").expect("write competing candidate");
                Ok(())
            },
        )
        .expect("rename competing export");
        assert_eq!(result, ExportOutcome::Written(expected.clone()));
        assert_eq!(encodes.get(), 1);
        assert_eq!(
            std::fs::read(&path).expect("read competing file"),
            b"racing writer"
        );
        assert_eq!(
            std::fs::read(&first).expect("read competing candidate"),
            b"another writer"
        );
        assert_eq!(
            std::fs::read(&expected).expect("read new export"),
            b"encoded"
        );
        assert_eq!(
            std::fs::read_dir(dir.path())
                .expect("list directory")
                .count(),
            3
        );
    }

    #[test]
    fn flush_failure_preserves_existing_output_and_removes_staging_file() {
        let dir = tempfile::tempdir().expect("create test directory");
        let path = dir.path().join("export.jpg");
        std::fs::write(&path, b"previous export").expect("write previous export");
        let image = image::RgbaImage::from_pixel(2, 3, image::Rgba([10, 20, 30, 255]));
        let result = write_export(
            &path,
            ExportConflictStrategy::Overwrite,
            |_| Ok(()),
            |file| write_image(&image, FlushFailure(file), "jpg", 92),
        );
        assert!(result
            .expect_err("flush failure must abort commit")
            .contains("disk flush failed"));
        assert_eq!(
            std::fs::read(&path).expect("read previous export"),
            b"previous export"
        );
        assert_eq!(
            std::fs::read_dir(dir.path())
                .expect("list directory")
                .count(),
            1
        );
    }

    #[test]
    fn failed_commit_preserves_destination_contents_and_removes_staging_file() {
        let dir = tempfile::tempdir().expect("create test directory");
        let path = dir.path().join("export.png");
        let result = write_export(
            &path,
            ExportConflictStrategy::Overwrite,
            |_| Ok(()),
            |file| {
                file.write_all(b"encoded").expect("write staging file");
                std::fs::create_dir(&path).expect("competing writer creates directory");
                std::fs::write(path.join("existing.png"), b"existing content")
                    .expect("write competing content");
                Ok(())
            },
        );
        assert!(result
            .expect_err("cannot replace a directory with a file")
            .contains("提交"));
        assert_eq!(
            std::fs::read(path.join("existing.png")).expect("read competing content"),
            b"existing content"
        );
        assert_eq!(
            std::fs::read_dir(dir.path())
                .expect("list directory")
                .count(),
            1
        );
    }

    #[test]
    fn overwrite_keeps_old_bytes_visible_until_commit() {
        let dir = tempfile::tempdir().expect("create test directory");
        let path = dir.path().join("export.png");
        std::fs::write(&path, b"previous export").expect("write previous export");
        let result = write_export(
            &path,
            ExportConflictStrategy::Overwrite,
            |_| Ok(()),
            |file| {
                file.write_all(b"complete new export")
                    .expect("write staging file");
                assert_eq!(
                    std::fs::read(&path).expect("read current export"),
                    b"previous export"
                );
                Ok(())
            },
        )
        .expect("commit replacement");
        assert_eq!(result, ExportOutcome::Written(path.clone()));
        assert_eq!(
            std::fs::read(&path).expect("read replacement"),
            b"complete new export"
        );
        assert_eq!(
            std::fs::read_dir(dir.path())
                .expect("list directory")
                .count(),
            1
        );
    }

    #[test]
    fn overwrite_rechecks_source_identity_after_encoding() {
        let dir = tempfile::tempdir().expect("create test directory");
        let path = dir.path().join("export.png");
        let source = dir.path().join("source.png");
        std::fs::write(&source, b"original source").expect("write source");
        let sources = vec![source.to_string_lossy().into_owned()];
        let result = write_export(
            &path,
            ExportConflictStrategy::Overwrite,
            |candidate| crate::render::compose::ensure_output_is_not_source(candidate, &sources),
            |file| {
                file.write_all(b"encoded").expect("write staging file");
                std::fs::hard_link(&source, &path)
                    .expect("target becomes a source alias during encoding");
                Ok(())
            },
        );
        assert!(result
            .expect_err("source must remain protected at commit")
            .contains("原照片"));
        assert_eq!(
            std::fs::read(&source).expect("read source"),
            b"original source"
        );
        assert_eq!(
            std::fs::read_dir(dir.path())
                .expect("list directory")
                .count(),
            2
        );
    }

    #[test]
    fn skip_rejects_directory_instead_of_reporting_an_export() {
        let dir = tempfile::tempdir().expect("create test directory");
        let result = write_export(
            dir.path(),
            ExportConflictStrategy::Skip,
            |_| Ok(()),
            |_| {
                panic!("directory conflict must be detected before encoding");
            },
        );
        assert!(result
            .expect_err("cannot skip a directory as an image")
            .contains("文件夹"));
    }

    #[test]
    fn rename_avoids_directory_at_original_path() {
        let dir = tempfile::tempdir().expect("create test directory");
        let path = dir.path().join("export.png");
        std::fs::create_dir(&path).expect("create occupied directory");
        let result = write_export(
            &path,
            ExportConflictStrategy::Rename,
            |_| Ok(()),
            |file| file.write_all(b"encoded").map_err(|err| err.to_string()),
        )
        .expect("rename around directory");
        assert_eq!(
            result,
            ExportOutcome::Written(dir.path().join("export_1.png"))
        );
        assert!(path.is_dir());
    }

    #[test]
    fn rename_avoids_directory_at_numbered_candidate() {
        let dir = tempfile::tempdir().expect("create test directory");
        let path = dir.path().join("export.png");
        std::fs::write(&path, b"existing").expect("write occupied output");
        std::fs::create_dir(dir.path().join("export_1.png"))
            .expect("create occupied candidate directory");
        let result = write_export(
            &path,
            ExportConflictStrategy::Rename,
            |_| Ok(()),
            |file| file.write_all(b"encoded").map_err(|err| err.to_string()),
        )
        .expect("rename around candidate directory");
        assert_eq!(
            result,
            ExportOutcome::Written(dir.path().join("export_2.png"))
        );
        assert_eq!(
            std::fs::read(&path).expect("read existing export"),
            b"existing"
        );
        assert!(dir.path().join("export_1.png").is_dir());
    }

    #[test]
    fn concurrent_renames_never_replace_each_others_outputs() {
        let dir = tempfile::tempdir().expect("create test directory");
        let path = dir.path().join("export.png");
        let barrier = std::sync::Arc::new(std::sync::Barrier::new(8));
        let results = std::thread::scope(|scope| {
            let workers: Vec<_> = (0_u8..8)
                .map(|index| {
                    let barrier = barrier.clone();
                    let path = path.clone();
                    scope.spawn(move || {
                        let outcome = write_export(
                            &path,
                            ExportConflictStrategy::Rename,
                            |_| Ok(()),
                            |file| {
                                file.write_all(&[index; 32]).expect("write staging file");
                                barrier.wait();
                                Ok(())
                            },
                        )
                        .expect("commit concurrent export");
                        (index, outcome)
                    })
                })
                .collect();
            workers
                .into_iter()
                .map(|worker| worker.join().expect("export worker"))
                .collect::<Vec<_>>()
        });
        let mut paths = std::collections::HashSet::new();
        for (index, outcome) in results {
            let ExportOutcome::Written(path) = outcome else {
                panic!("rename must produce an output");
            };
            assert!(
                paths.insert(path.clone()),
                "every writer needs a distinct path"
            );
            assert_eq!(
                std::fs::read(path).expect("read concurrent export"),
                [index; 32]
            );
        }
        assert_eq!(
            std::fs::read_dir(dir.path())
                .expect("list directory")
                .count(),
            8
        );
    }

    fn assert_rename_avoids_active_overwrite(
        original: &std::path::Path,
        reserved: &std::path::Path,
        expected: &std::path::Path,
    ) {
        std::fs::write(original, b"existing base").expect("occupy original output");
        let (started_tx, started_rx) = std::sync::mpsc::channel();
        let (release_tx, release_rx) = std::sync::mpsc::channel();
        let (renamed, overwritten) = std::thread::scope(|scope| {
            let worker = scope.spawn(move || {
                write_export(
                    reserved,
                    ExportConflictStrategy::Overwrite,
                    |_| Ok(()),
                    |file| {
                        started_tx.send(()).expect("signal overwrite rendering");
                        release_rx.recv().expect("wait for competing rename");
                        file.write_all(b"overwrite result")
                            .map_err(|err| err.to_string())
                    },
                )
            });
            started_rx.recv().expect("wait for overwrite to start");
            let renamed = write_export(
                original,
                ExportConflictStrategy::Rename,
                |_| Ok(()),
                |file| {
                    file.write_all(b"rename result")
                        .map_err(|err| err.to_string())
                },
            );
            release_tx.send(()).expect("finish overwrite rendering");
            (renamed, worker.join().expect("overwrite worker"))
        });
        assert_eq!(
            renamed.expect("commit rename"),
            ExportOutcome::Written(expected.to_path_buf())
        );
        assert_eq!(
            overwritten.expect("commit overwrite"),
            ExportOutcome::Written(reserved.to_path_buf())
        );
        assert_eq!(
            std::fs::read(reserved).expect("read overwrite result"),
            b"overwrite result"
        );
        assert_eq!(
            std::fs::read(expected).expect("read rename result"),
            b"rename result"
        );
    }

    #[test]
    fn rename_reserves_a_different_path_from_an_active_overwrite() {
        let dir = tempfile::tempdir().expect("create test directory");
        assert_rename_avoids_active_overwrite(
            &dir.path().join("export.png"),
            &dir.path().join("export_1.png"),
            &dir.path().join("export_2.png"),
        );
    }

    #[cfg(unix)]
    #[test]
    fn output_reservations_recognize_symlinked_parent_directories() {
        let dir = tempfile::tempdir().expect("create test directory");
        let real = dir.path().join("real");
        let alias = dir.path().join("alias");
        std::fs::create_dir(&real).expect("create output directory");
        std::os::unix::fs::symlink(&real, &alias).expect("create directory alias");
        assert_rename_avoids_active_overwrite(
            &alias.join("export.png"),
            &real.join("export_1.png"),
            &alias.join("export_2.png"),
        );
    }

    #[cfg(any(target_os = "macos", target_os = "windows"))]
    #[test]
    fn output_reservations_recognize_filename_case_aliases() {
        let dir = tempfile::tempdir().expect("create test directory");
        assert_rename_avoids_active_overwrite(
            &dir.path().join("export.png"),
            &dir.path().join("EXPORT_1.PNG"),
            &dir.path().join("export_2.png"),
        );
    }

    #[test]
    fn skip_reports_busy_for_an_in_flight_target() {
        let dir = tempfile::tempdir().expect("create test directory");
        let path = dir.path().join("export.png");
        std::fs::write(&path, b"existing export").expect("write existing export");
        let mut competing = None;
        write_export(
            &path,
            ExportConflictStrategy::Overwrite,
            |_| Ok(()),
            |file| {
                competing = Some(write_export(
                    &path,
                    ExportConflictStrategy::Skip,
                    |_| Ok(()),
                    |_| Ok(()),
                ));
                file.write_all(b"overwrite result")
                    .map_err(|err| err.to_string())
            },
        )
        .expect("finish overwrite");
        assert!(competing
            .expect("competing request")
            .expect_err("busy output must not be reported as skipped")
            .contains("正在导出"));
    }

    #[test]
    fn output_reservations_recognize_relative_parent_paths() {
        let dir = tempfile::tempdir_in(".").expect("create relative test directory");
        let absolute = dir.path().canonicalize().expect("resolve output directory");
        assert_rename_avoids_active_overwrite(
            &dir.path().join("export.png"),
            &absolute.join("export_1.png"),
            &dir.path().join("export_2.png"),
        );
    }

    #[test]
    fn simultaneous_overwrites_to_the_same_path_report_busy() {
        let dir = tempfile::tempdir().expect("create test directory");
        let path = dir.path().join("export.png");
        let mut competing = None;
        write_export(
            &path,
            ExportConflictStrategy::Overwrite,
            |_| Ok(()),
            |file| {
                competing = Some(write_export(
                    &path,
                    ExportConflictStrategy::Overwrite,
                    |_| Ok(()),
                    |_| {
                        panic!("busy overwrite must not render");
                    },
                ));
                file.write_all(b"first writer")
                    .map_err(|err| err.to_string())
            },
        )
        .expect("finish first overwrite");
        assert!(competing
            .expect("competing request")
            .expect_err("duplicate overwrite must fail")
            .contains("正在导出"));
        assert_eq!(
            std::fs::read(path).expect("read first output"),
            b"first writer"
        );
    }

    #[test]
    fn failed_exports_release_their_output_reservations() {
        let dir = tempfile::tempdir().expect("create test directory");
        for fail_validation in [false, true] {
            let path = dir.path().join(format!("export-{fail_validation}.png"));
            let failed = write_export(
                &path,
                ExportConflictStrategy::Overwrite,
                |_| {
                    if fail_validation {
                        Err("validation failed".to_string())
                    } else {
                        Ok(())
                    }
                },
                |_| Err("encoding failed".to_string()),
            );
            assert!(failed.is_err());
            let retried = write_export(
                &path,
                ExportConflictStrategy::Overwrite,
                |_| Ok(()),
                |file| {
                    file.write_all(b"retried export")
                        .map_err(|err| err.to_string())
                },
            )
            .expect("failed export must release its reservation");
            assert_eq!(retried, ExportOutcome::Written(path));
        }
        assert_eq!(
            std::fs::read_dir(dir.path())
                .expect("list directory")
                .count(),
            2
        );
    }

    #[test]
    fn independent_overwrites_can_render_concurrently() {
        let dir = tempfile::tempdir().expect("create test directory");
        let (started_tx, started_rx) = std::sync::mpsc::channel();
        let both_started = std::thread::scope(|scope| {
            let mut releases = Vec::new();
            let workers: Vec<_> = (0..2)
                .map(|index| {
                    let path = dir.path().join(format!("export-{index}.png"));
                    let started = started_tx.clone();
                    let (release_tx, release_rx) = std::sync::mpsc::channel();
                    releases.push(release_tx);
                    scope.spawn(move || {
                        write_export(
                            &path,
                            ExportConflictStrategy::Overwrite,
                            |_| Ok(()),
                            |file| {
                                started.send(()).expect("signal rendering");
                                release_rx.recv().expect("wait for peer rendering");
                                file.write_all(b"encoded").map_err(|err| err.to_string())
                            },
                        )
                    })
                })
                .collect();
            let both_started = started_rx
                .recv_timeout(std::time::Duration::from_secs(5))
                .is_ok()
                && started_rx
                    .recv_timeout(std::time::Duration::from_secs(5))
                    .is_ok();
            for release in releases {
                release.send(()).expect("release rendering");
            }
            for worker in workers {
                worker
                    .join()
                    .expect("render worker")
                    .expect("commit output");
            }
            both_started
        });
        assert!(
            both_started,
            "output reservations must not serialize independent renders"
        );
    }

    #[test]
    fn lossless_encoding_preserves_existing_format_bytes() {
        let image = image::RgbaImage::from_fn(11, 7, |x, y| {
            image::Rgba([(x * 23) as u8, (y * 37) as u8, 100, ((x + y) * 13) as u8])
        });
        for (extension, format) in [
            ("png", image::ImageFormat::Png),
            ("webp", image::ImageFormat::WebP),
        ] {
            let mut expected = Cursor::new(Vec::new());
            image::DynamicImage::ImageRgba8(image.clone())
                .write_to(&mut expected, format)
                .expect("encode reference");
            let mut actual = Cursor::new(Vec::new());
            write_image(&image, &mut actual, extension, 92).expect("encode export");
            assert_eq!(
                actual.get_ref(),
                expected.get_ref(),
                "{extension} encoding must remain unchanged"
            );
        }
    }

    #[test]
    fn reports_final_flush_failure_for_every_export_format() {
        let image = image::RgbaImage::from_pixel(2, 2, image::Rgba([10, 20, 30, 255]));
        for extension in ["jpg", "png", "webp"] {
            let result = write_image(&image, FlushFailure(Cursor::new(Vec::new())), extension, 92);
            assert!(result.is_err(), "{extension} must report flush failures");
            assert!(result
                .expect_err("flush must fail")
                .contains("disk flush failed"));
        }
    }

    #[test]
    fn writes_complete_decodable_images_for_every_export_format() {
        let image = image::RgbaImage::from_pixel(2, 3, image::Rgba([10, 20, 30, 255]));
        for extension in ["jpg", "png", "webp"] {
            let mut output = Cursor::new(Vec::new());
            write_image(&image, &mut output, extension, 92).expect("write image");
            let decoded = image::load_from_memory(output.get_ref()).expect("decode export");
            assert_eq!((decoded.width(), decoded.height()), (2, 3));
        }
    }
}
