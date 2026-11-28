use std::path::Path;
use std::sync::{Arc, OnceLock};

use resvg::{tiny_skia, usvg};

use crate::images::{decode_image, read_orientation, supported_extension};
use crate::render::{
    io::{write_export, write_image, ExportOutcome},
    types::ExportConflictStrategy,
};

const PHOTO_PLACEHOLDER: &str = "__FUJI_PHOTO__";

/// Cached fontdb loaded once and shared across all export jobs. Building a fresh
/// fontdb per photo (with several `include_bytes!` font files) burned cycles on
/// every batch worker for no benefit.
fn shared_fontdb() -> Arc<usvg::fontdb::Database> {
    static DB: OnceLock<Arc<usvg::fontdb::Database>> = OnceLock::new();
    DB.get_or_init(|| {
        let mut db = usvg::fontdb::Database::new();
        #[cfg(bundled_inter)]
        {
            db.load_font_data(include_bytes!("../../fonts/inter-regular.ttf").to_vec());
            db.load_font_data(include_bytes!("../../fonts/inter-bold.ttf").to_vec());
        }
        #[cfg(bundled_noto_sans_sc)]
        {
            db.load_font_data(include_bytes!("../../fonts/noto-sans-sc-regular.ttf").to_vec());
            db.load_font_data(include_bytes!("../../fonts/noto-sans-sc-bold.ttf").to_vec());
        }
        #[cfg(bundled_playfair_display)]
        {
            db.load_font_data(include_bytes!("../../fonts/playfair-display-regular.ttf").to_vec());
            db.load_font_data(include_bytes!("../../fonts/playfair-display-bold.ttf").to_vec());
        }
        #[cfg(bundled_bebas_neue)]
        {
            db.load_font_data(include_bytes!("../../fonts/bebas-neue-regular.ttf").to_vec());
        }
        Arc::new(db)
    })
    .clone()
}

/// Load photo from `photo_path`, resolve `__FUJI_PHOTO__` as an in-memory image,
/// render the SVG template via resvg, and write the result to `output_path`.
pub fn render_svg_export(
    photo_path: &str,
    svg_template: &str,
    output_path: &str,
    quality: u8,
) -> Result<(), String> {
    render_svg_export_with_strategy(
        photo_path,
        svg_template,
        output_path,
        quality,
        ExportConflictStrategy::Overwrite,
        |candidate| {
            crate::render::compose::ensure_output_is_not_source(
                candidate,
                &[photo_path.to_string()],
            )
        },
    )
    .map(|_| ())
}

pub(crate) fn render_svg_export_with_strategy(
    photo_path: &str,
    svg_template: &str,
    output_path: &str,
    quality: u8,
    strategy: ExportConflictStrategy,
    validate_overwrite: impl Fn(&Path) -> Result<(), String>,
) -> Result<ExportOutcome, String> {
    let path = Path::new(output_path);
    let extension = path
        .extension()
        .and_then(|ext| ext.to_str())
        .unwrap_or("png")
        .to_ascii_lowercase();
    write_export(path, strategy, validate_overwrite, |file| {
        run_export_work(|| {
            let image = render_svg_image(photo_path, svg_template)?;
            write_image(&image, file, &extension, quality)
        })
    })
}

fn run_export_work<T: Send>(work: impl FnOnce() -> Result<T, String> + Send) -> Result<T, String> {
    static POOL: OnceLock<Result<rayon::ThreadPool, String>> = OnceLock::new();
    let pool = POOL
        .get_or_init(|| {
            rayon::ThreadPoolBuilder::new()
                .num_threads(2)
                .thread_name(|index| format!("painting-box-export-{index}"))
                .build()
                .map_err(|err| format!("无法启动图片导出工作线程：{err}"))
        })
        .as_ref()
        .map_err(Clone::clone)?;
    pool.install(work)
}

fn render_svg_image(photo_path: &str, svg_template: &str) -> Result<image::RgbaImage, String> {
    let source_path = Path::new(photo_path);
    let photo_kind = photo_placeholder_kind(source_path)?;

    let db = shared_fontdb();

    let default_data_resolver = usvg::ImageHrefResolver::default_data_resolver();
    let default_string_resolver = usvg::ImageHrefResolver::default_string_resolver();
    let photo_resolver_kind = photo_kind.clone();

    let opt = usvg::Options {
        fontdb: db,
        font_family: "Inter".to_string(),
        image_href_resolver: usvg::ImageHrefResolver {
            resolve_data: default_data_resolver,
            resolve_string: Box::new(move |href, opts| {
                if href == PHOTO_PLACEHOLDER {
                    Some(photo_resolver_kind.clone())
                } else {
                    default_string_resolver(href, opts)
                }
            }),
        },
        ..Default::default()
    };

    let tree = usvg::Tree::from_str(svg_template, &opt).map_err(|e| format!("parse svg: {e}"))?;
    let size = tree.size().to_int_size();

    let mut pixmap = tiny_skia::Pixmap::new(size.width(), size.height())
        .ok_or_else(|| "alloc pixmap failed".to_string())?;
    resvg::render(&tree, tiny_skia::Transform::default(), &mut pixmap.as_mut());

    let rgba = image::RgbaImage::from_raw(size.width(), size.height(), pixmap.take())
        .ok_or_else(|| "pixmap→image conversion failed".to_string())?;

    Ok(rgba)
}

fn photo_placeholder_kind(photo_path: &Path) -> Result<usvg::ImageKind, String> {
    use image::metadata::Orientation;

    match supported_extension(photo_path).ok().as_deref() {
        Some("jpg") | Some("jpeg")
            if has_jpeg_magic(photo_path)
                && matches!(
                    read_orientation(photo_path),
                    None | Some(Orientation::NoTransforms)
                ) =>
        {
            let bytes = std::fs::read(photo_path).map_err(|e| format!("read jpeg photo: {e}"))?;
            Ok(usvg::ImageKind::JPEG(Arc::new(bytes)))
        }
        Some("png")
            if has_png_magic(photo_path)
                && matches!(
                    read_orientation(photo_path),
                    None | Some(Orientation::NoTransforms)
                ) =>
        {
            let bytes = std::fs::read(photo_path).map_err(|e| format!("read png photo: {e}"))?;
            Ok(usvg::ImageKind::PNG(Arc::new(bytes)))
        }
        _ => {
            let img = decode_image(photo_path).map_err(|e| format!("load photo: {e}"))?;
            let mut png_buf: Vec<u8> = Vec::new();
            {
                use image::codecs::png::PngEncoder;
                use image::{ColorType, ImageEncoder};
                let rgba = img.into_rgba8();
                let enc = PngEncoder::new(&mut png_buf);
                enc.write_image(
                    rgba.as_raw(),
                    rgba.width(),
                    rgba.height(),
                    ColorType::Rgba8.into(),
                )
                .map_err(|e| format!("encode photo png: {e}"))?;
            }
            Ok(usvg::ImageKind::PNG(Arc::new(png_buf)))
        }
    }
}

fn has_jpeg_magic(path: &Path) -> bool {
    let Ok(mut file) = std::fs::File::open(path) else {
        return false;
    };
    let mut magic = [0u8; 3];
    use std::io::Read;
    file.read_exact(&mut magic).is_ok() && magic == [0xFF, 0xD8, 0xFF]
}

fn has_png_magic(path: &Path) -> bool {
    let Ok(mut file) = std::fs::File::open(path) else {
        return false;
    };
    let mut magic = [0u8; 8];
    use std::io::Read;
    file.read_exact(&mut magic).is_ok() && magic == [0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]
}

#[cfg(test)]
mod tests {
    use super::{photo_placeholder_kind, render_svg_export};
    use image::{Rgba, RgbaImage};
    use resvg::usvg;
    use std::path::Path;

    #[test]
    fn all_export_callers_share_a_two_worker_limit() {
        use std::sync::{
            atomic::{AtomicUsize, Ordering},
            mpsc, Arc, Barrier, Condvar, Mutex,
        };
        use std::time::Duration;

        let active = Arc::new(AtomicUsize::new(0));
        let peak = Arc::new(AtomicUsize::new(0));
        let dispatch = Arc::new(Barrier::new(9));
        let release = Arc::new((Mutex::new(false), Condvar::new()));
        let (started_tx, started_rx) = mpsc::channel();
        let (two_started, third_started) = std::thread::scope(|scope| {
            let mut workers = Vec::new();
            for batch in 0..2 {
                for index in 0..4 {
                    let active = active.clone();
                    let peak = peak.clone();
                    let dispatch = dispatch.clone();
                    let release = release.clone();
                    let started = started_tx.clone();
                    workers.push(scope.spawn(move || {
                        dispatch.wait();
                        super::run_export_work(|| {
                            let running = active.fetch_add(1, Ordering::SeqCst) + 1;
                            peak.fetch_max(running, Ordering::SeqCst);
                            started.send(()).expect("signal heavy export work");
                            let (ready, wake) = &*release;
                            let mut ready = ready.lock().expect("lock release signal");
                            while !*ready {
                                ready = wake.wait(ready).expect("wait for release signal");
                            }
                            active.fetch_sub(1, Ordering::SeqCst);
                            Ok(batch * 4 + index)
                        })
                    }));
                }
            }
            dispatch.wait();
            let two_started = started_rx.recv_timeout(Duration::from_secs(5)).is_ok()
                && started_rx.recv_timeout(Duration::from_secs(5)).is_ok();
            let third_started =
                two_started && started_rx.recv_timeout(Duration::from_millis(100)).is_ok();
            let (ready, wake) = &*release;
            *ready.lock().expect("release heavy work") = true;
            wake.notify_all();
            for (index, worker) in workers.into_iter().enumerate() {
                assert_eq!(
                    worker.join().expect("export caller").expect("export work"),
                    index
                );
            }
            (two_started, third_started)
        });
        assert!(
            two_started,
            "the export pool must allow two workers to progress"
        );
        assert!(
            !third_started,
            "a third heavy export must wait for a shared slot"
        );
        assert_eq!(
            peak.load(Ordering::SeqCst),
            2,
            "the limit applies across separate caller groups"
        );
        assert_eq!(active.load(Ordering::SeqCst), 0);
    }

    #[test]
    fn failed_export_work_does_not_block_later_exports() {
        let failure = super::run_export_work(|| Err::<usize, _>("render failed".to_string()));
        assert_eq!(failure, Err("render failed".to_string()));
        let success = super::run_export_work(|| Ok(42));
        assert_eq!(success, Ok(42));
    }

    fn assert_source_is_protected(alias: impl FnOnce(&Path, &Path) -> std::path::PathBuf) {
        let dir =
            std::env::temp_dir().join(format!("painting-box-source-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir(&dir).expect("create test directory");
        let source = dir.join("source.png");
        RgbaImage::from_pixel(8, 8, Rgba([240, 8, 8, 255]))
            .save(&source)
            .expect("write source");
        let original = std::fs::read(&source).expect("read source");
        let output = alias(&source, &dir);
        let result = render_svg_export(
            &source.to_string_lossy(),
            r##"<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="#000"/></svg>"##,
            &output.to_string_lossy(),
            92,
        );
        let after = std::fs::read(&source).expect("read source after export");
        std::fs::remove_dir_all(dir).expect("remove test directory");

        assert!(
            result.is_err(),
            "export must refuse to overwrite its source"
        );
        assert_eq!(after, original, "source bytes must remain unchanged");
    }

    #[test]
    fn refuses_to_export_over_source() {
        assert_source_is_protected(|source, _| source.to_path_buf());
    }

    #[test]
    fn refuses_to_export_over_source_path_alias() {
        assert_source_is_protected(|_, dir| dir.join(".").join("source.png"));
    }

    #[test]
    fn refuses_to_export_over_source_hard_link() {
        assert_source_is_protected(|source, dir| {
            let alias = dir.join("hard-link.png");
            std::fs::hard_link(source, &alias).expect("create hard link");
            alias
        });
    }

    #[cfg(unix)]
    #[test]
    fn refuses_to_export_over_source_symbolic_link() {
        assert_source_is_protected(|source, dir| {
            let alias = dir.join("symbolic-link.png");
            std::os::unix::fs::symlink(source, &alias).expect("create symbolic link");
            alias
        });
    }

    #[test]
    fn resolves_photo_placeholder_without_data_url_replacement() {
        let dir = std::env::temp_dir();
        let suffix = format!(
            "{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .expect("clock before unix epoch")
                .as_nanos()
        );
        let source = dir.join(format!("painting-box-svg-source-{suffix}.png"));
        let output = dir.join(format!("painting-box-svg-output-{suffix}.png"));

        let source_image = RgbaImage::from_pixel(8, 8, Rgba([240, 8, 8, 255]));
        source_image.save(&source).expect("write source image");

        let svg = r##"<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="8" height="8" viewBox="0 0 8 8">
  <rect x="0" y="0" width="8" height="8" fill="#ffffff"/>
  <image x="0" y="0" width="8" height="8" href="__FUJI_PHOTO__" xlink:href="__FUJI_PHOTO__" preserveAspectRatio="none"/>
</svg>"##;

        render_svg_export(
            &source.to_string_lossy(),
            svg,
            &output.to_string_lossy(),
            92,
        )
        .expect("render svg export");

        let rendered = image::open(&output)
            .expect("read rendered image")
            .to_rgba8();
        let center = rendered.get_pixel(4, 4);
        assert!(center[0] > 180, "expected red photo pixel, got {center:?}");
        assert!(
            center[1] < 100,
            "expected low green channel, got {center:?}"
        );
        assert!(center[2] < 100, "expected low blue channel, got {center:?}");

        let _ = std::fs::remove_file(source);
        let _ = std::fs::remove_file(output);
    }

    #[test]
    fn renders_svg_text_with_bundled_fonts() {
        let dir = std::env::temp_dir();
        let suffix = format!(
            "{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .expect("clock before unix epoch")
                .as_nanos()
        );
        let source = dir.join(format!("painting-box-svg-text-source-{suffix}.png"));
        let output = dir.join(format!("painting-box-svg-text-output-{suffix}.png"));

        let source_image = RgbaImage::from_pixel(8, 8, Rgba([255, 255, 255, 255]));
        source_image.save(&source).expect("write source image");

        let svg = r##"<svg xmlns="http://www.w3.org/2000/svg" width="240" height="80" viewBox="0 0 240 80">
  <rect x="0" y="0" width="240" height="80" fill="#ffffff"/>
  <text x="12" y="52" font-family="Noto Sans SC Thin, Inter, sans-serif" font-weight="700" font-size="40" fill="#111827">Z 7II</text>
</svg>"##;

        render_svg_export(
            &source.to_string_lossy(),
            svg,
            &output.to_string_lossy(),
            92,
        )
        .expect("render svg export");

        let rendered = image::open(&output)
            .expect("read rendered image")
            .to_rgba8();
        let dark_pixels = rendered
            .pixels()
            .filter(|pixel| pixel[0] < 80 && pixel[1] < 90 && pixel[2] < 110)
            .count();
        assert!(
            dark_pixels > 80,
            "expected rendered text pixels, got {dark_pixels}"
        );

        let _ = std::fs::remove_file(source);
        let _ = std::fs::remove_file(output);
    }

    #[test]
    fn preserves_original_jpeg_bytes_for_photo_placeholder() {
        let dir = std::env::temp_dir();
        let suffix = format!(
            "{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .expect("clock before unix epoch")
                .as_nanos()
        );
        let source = dir.join(format!("painting-box-svg-original-jpeg-{suffix}.jpg"));
        let source_image = image::RgbImage::from_pixel(8, 8, image::Rgb([12, 34, 56]));
        source_image.save(&source).expect("write source image");
        let original = std::fs::read(&source).expect("read original source");

        let kind = photo_placeholder_kind(&source).expect("resolve placeholder kind");

        match kind {
            usvg::ImageKind::JPEG(bytes) => {
                assert_eq!(&*bytes, &original);
            }
            _ => panic!("expected original JPEG bytes"),
        }

        let _ = std::fs::remove_file(source);
    }

    #[test]
    fn preserves_original_jpeg_bytes_with_identity_exif_orientation() {
        use image::ImageEncoder;

        let source = std::env::temp_dir().join(format!(
            "painting-box-identity-{}.jpg",
            uuid::Uuid::new_v4()
        ));
        let file = std::fs::File::create(&source).expect("create identity JPEG");
        let mut encoder = image::codecs::jpeg::JpegEncoder::new(file);
        encoder
            .set_exif_metadata(vec![
                b'I', b'I', 42, 0, 8, 0, 0, 0, 1, 0, 0x12, 1, 3, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0,
                0, 0,
            ])
            .expect("set identity EXIF");
        encoder
            .encode_image(&image::RgbImage::from_pixel(8, 8, image::Rgb([12, 34, 56])))
            .expect("encode identity JPEG");
        drop(encoder);
        let original = std::fs::read(&source).expect("read identity JPEG");
        let kind = photo_placeholder_kind(&source).expect("resolve identity JPEG");
        std::fs::remove_file(source).expect("remove identity JPEG");
        match kind {
            usvg::ImageKind::JPEG(bytes) => assert_eq!(&*bytes, &original),
            _ => panic!("identity orientation must preserve the original JPEG fast path"),
        }
    }
}
