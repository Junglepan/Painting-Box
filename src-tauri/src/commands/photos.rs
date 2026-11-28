use std::{
    path::{Path, PathBuf},
    sync::atomic::{AtomicUsize, Ordering},
};

use base64::{engine::general_purpose::STANDARD, Engine};
use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use tauri::Emitter;
use uuid::Uuid;

use crate::exif::{read_exif, ExifData};
use crate::images::{decode_image, supported_extension};
use crate::render::compose::{render_to_path, render_to_path_with_sources};
use crate::render::io::ExportOutcome;
use crate::render::types::{
    ExportConflictStrategy, ExportExif, ExportFrameParams, ExportTemplateConfig,
};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PhotoImportError {
    pub path: String,
    pub message: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PhotoRecord {
    pub id: String,
    pub path: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PhotoPreviewRecord {
    pub thumbnail_data_url: String,
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadPhotosResponse {
    pub photos: Vec<PhotoRecord>,
    pub errors: Vec<PhotoImportError>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportSinglePhotoRequest {
    pub photo_path: String,
    pub output_path: String,
    #[serde(default)]
    pub protected_source_paths: Vec<String>,
    #[serde(default)]
    pub conflict_strategy: ExportConflictStrategy,
    pub template_kind: String,
    pub frame_params: ExportFrameParams,
    pub exif: Option<ExportExif>,
    pub config: ExportTemplateConfig,
    /// Pre-built SVG template (with `__FUJI_PHOTO__` placeholder) for SVG-path export.
    /// When present, bypasses the image-crate renderer and uses resvg instead.
    pub svg_template: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportSinglePhotoResult {
    pub output_path: Option<String>,
    pub skipped: bool,
}

impl From<ExportOutcome> for ExportSinglePhotoResult {
    fn from(outcome: ExportOutcome) -> Self {
        match outcome {
            ExportOutcome::Written(path) => Self {
                output_path: Some(path.to_string_lossy().into_owned()),
                skipped: false,
            },
            ExportOutcome::Skipped => Self {
                output_path: None,
                skipped: true,
            },
        }
    }
}

#[tauri::command]
pub async fn load_photos(paths: Vec<String>) -> LoadPhotosResponse {
    tauri::async_runtime::spawn_blocking(move || {
        let mut photos = Vec::new();
        let mut errors = Vec::new();

        for path in paths {
            match load_photo(Path::new(&path)) {
                Ok(photo) => photos.push(photo),
                Err(message) => errors.push(PhotoImportError { path, message }),
            }
        }

        LoadPhotosResponse { photos, errors }
    })
    .await
    .unwrap_or_else(|_| LoadPhotosResponse {
        photos: Vec::new(),
        errors: vec![PhotoImportError {
            path: String::new(),
            message: "导入任务执行失败".to_string(),
        }],
    })
}

#[tauri::command]
pub async fn export_single_photo(
    request: ExportSinglePhotoRequest,
) -> Result<ExportSinglePhotoResult, String> {
    let outcome = tauri::async_runtime::spawn_blocking(move || render_to_path(&request))
        .await
        .map_err(|err| format!("导出任务执行失败：{err}"))??;

    Ok(outcome.into())
}

/// Exports multiple photos in parallel using Rayon.
/// Emits `"export-progress"` events: `{ jobId, completed, total, outputPath?, error? }`.
#[tauri::command]
pub async fn export_batch_photos(
    requests: Vec<ExportBatchRequest>,
    app: tauri::AppHandle,
) -> Result<Vec<ExportBatchResult>, String> {
    run_batch_export_task(move || {
        render_batch_photos(requests, |result, completed, total| {
            let _ = app.emit(
                "export-progress",
                serde_json::json!({
                    "jobId": result.job_id,
                    "completed": completed,
                    "total": total,
                    "outputPath": result.output_path,
                    "error": result.error,
                    "skipped": result.skipped,
                }),
            );
        })
    })
    .await
}

fn render_batch_photos(
    requests: Vec<ExportBatchRequest>,
    on_progress: impl Fn(&ExportBatchResult, usize, usize) + Sync,
) -> Vec<ExportBatchResult> {
    let total = requests.len();
    let source_paths: Vec<_> = requests
        .iter()
        .map(|req| req.request.photo_path.clone())
        .collect();
    let completed = AtomicUsize::new(0);
    requests
        .into_par_iter()
        .map(|req| {
            let result = render_to_path_with_sources(&req.request, &source_paths);
            let (output_path, error, skipped) = match result {
                Ok(outcome) => {
                    let result = ExportSinglePhotoResult::from(outcome);
                    (result.output_path, None, result.skipped)
                }
                Err(error) => (None, Some(error), false),
            };
            let result = ExportBatchResult {
                job_id: req.job_id,
                output_path,
                error,
                skipped,
            };
            let done = completed.fetch_add(1, Ordering::Relaxed) + 1;
            on_progress(&result, done, total);
            result
        })
        .collect()
}

async fn run_batch_export_task(
    task: impl FnOnce() -> Vec<ExportBatchResult> + Send + 'static,
) -> Result<Vec<ExportBatchResult>, String> {
    tauri::async_runtime::spawn_blocking(task)
        .await
        .map_err(|err| format!("批量导出任务执行失败：{err}"))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportBatchRequest {
    pub job_id: String,
    pub request: ExportSinglePhotoRequest,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportBatchResult {
    pub job_id: String,
    pub output_path: Option<String>,
    pub error: Option<String>,
    pub skipped: bool,
}

#[tauri::command]
pub async fn load_photo_exif(path: String) -> Result<ExifData, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let path = PathBuf::from(path);
        ensure_supported(&path)?;
        Ok(read_exif(&path))
    })
    .await
    .map_err(|err| format!("EXIF 任务执行失败：{err}"))?
}

#[tauri::command]
pub async fn load_photo_preview(path: String) -> Result<PhotoPreviewRecord, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let path = PathBuf::from(path);
        ensure_supported(&path)?;
        build_preview(&path)
    })
    .await
    .map_err(|err| format!("预览任务执行失败：{err}"))?
}

fn load_photo(path: &Path) -> Result<PhotoRecord, String> {
    ensure_supported(path)?;
    let path_str = normalize_path(path)?;
    Ok(PhotoRecord {
        id: Uuid::new_v4().to_string(),
        path: path_str,
    })
}

fn build_preview(path: &Path) -> Result<PhotoPreviewRecord, String> {
    use fast_image_resize::{
        images::{Image, ImageRef},
        FilterType, PixelType, ResizeAlg, ResizeOptions, Resizer,
    };

    let image = decode_image(path)?;
    let width = image.width();
    let height = image.height();

    let (thumb_w, thumb_h) = thumbnail_dims(width, height, 1200);
    let src = image.into_rgba8();

    let src_ref = ImageRef::new(width, height, src.as_raw(), PixelType::U8x4)
        .map_err(|e| format!("缩略图初始化失败：{e}"))?;
    let mut dst = Image::new(thumb_w, thumb_h, PixelType::U8x4);
    let opts = ResizeOptions::new().resize_alg(ResizeAlg::Convolution(FilterType::Box));

    Resizer::new()
        .resize(&src_ref, &mut dst, &opts)
        .map_err(|e| format!("缩略图缩放失败：{e}"))?;

    let thumb = image::RgbaImage::from_raw(thumb_w, thumb_h, dst.into_vec())
        .ok_or_else(|| "缩略图转换失败".to_string())?;

    let jpeg = turbojpeg::compress_image(&thumb, 85, turbojpeg::Subsamp::Sub2x2)
        .map_err(|err| format!("缩略图编码失败：{err}"))?;

    Ok(PhotoPreviewRecord {
        thumbnail_data_url: format!(
            "data:image/jpeg;base64,{}",
            STANDARD.encode(&jpeg)
        ),
        width,
        height,
    })
}

fn thumbnail_dims(w: u32, h: u32, max: u32) -> (u32, u32) {
    if w <= max && h <= max {
        return (w, h);
    }
    if w >= h {
        (max, ((h as f64 / w as f64) * max as f64).round().max(1.0) as u32)
    } else {
        (((w as f64 / h as f64) * max as f64).round().max(1.0) as u32, max)
    }
}

fn ensure_supported(path: &Path) -> Result<(), String> {
    let ext = supported_extension(path)?;

    match ext.as_str() {
        "jpg" | "jpeg" | "png" | "heic" => Ok(()),
        _ => Err("仅支持 JPG / JPEG / PNG / HEIC".to_string()),
    }
}

fn normalize_path(path: &Path) -> Result<String, String> {
    path.canonicalize()
        .unwrap_or_else(|_| PathBuf::from(path))
        .to_str()
        .map(ToOwned::to_owned)
        .ok_or_else(|| "文件路径包含无效字符".to_string())
}

#[cfg(test)]
mod tests {
    use super::{
        render_batch_photos, render_to_path, run_batch_export_task, ExportBatchRequest,
        ExportBatchResult, ExportSinglePhotoRequest,
    };
    use std::path::{Path, PathBuf};

    struct SourcePhotos {
        dir: PathBuf,
        first: PathBuf,
        second: PathBuf,
        original_second: Vec<u8>,
    }

    impl SourcePhotos {
        fn new() -> Self {
            let dir = std::env::temp_dir()
                .join(format!("painting-box-protection-{}", uuid::Uuid::new_v4()));
            std::fs::create_dir(&dir).expect("create test directory");
            let first = dir.join("first.png");
            let second = dir.join("second.png");
            image::RgbaImage::from_pixel(2, 3, image::Rgba([240, 8, 8, 255]))
                .save(&first)
                .expect("write first source");
            image::RgbaImage::from_pixel(3, 2, image::Rgba([8, 8, 240, 255]))
                .save(&second)
                .expect("write second source");
            let original_second = std::fs::read(&second).expect("read original source");
            Self {
                dir,
                first,
                second,
                original_second,
            }
        }

        fn second_output_path(&self, hard_link: bool) -> PathBuf {
            if hard_link {
                let alias = self.dir.join("alias.png");
                std::fs::hard_link(&self.second, &alias).expect("create hard link");
                alias
            } else {
                self.second.clone()
            }
        }

        fn assert_second_unchanged(&self) {
            assert_eq!(
                std::fs::read(&self.second).expect("read protected source"),
                self.original_second,
                "other source bytes must remain unchanged"
            );
        }
    }

    impl Drop for SourcePhotos {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.dir);
        }
    }

    fn export_request(
        source: &Path,
        output: &Path,
        protected_sources: &[PathBuf],
    ) -> ExportSinglePhotoRequest {
        let mut value = serde_json::json!({
            "photoPath": source,
            "outputPath": output,
            "protectedSourcePaths": protected_sources,
            "templateKind": "classic-bottom",
            "frameParams": {
                "infoBarHeight": 0, "mainImageWidthRatio": 90, "minTopBottomMargin": 0,
                "innerRadius": 0, "shadow": false, "shadowBlur": 0, "shadowOffsetY": 0,
                "shadowOpacity": 0, "photoBorder": 0, "background": "white",
                "bgColor": "#ffffff", "textColor": "#000000", "logoKey": "",
                "logoVariant": "original", "logoSize": 20, "logoGap": 10,
                "fontFamily": "inter", "fontSize": 14, "autoTextContrast": true,
                "dividerShow": false, "dividerColor": "", "canvasRatio": "3:2",
                "canvasOrientation": "landscape", "exportQuality": 92
            },
            "config": {
                "showWatermark": true, "showLogo": false, "showCamera": false,
                "showLens": false, "showParams": false
            },
            "svgTemplate": r##"<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="#00ff00"/></svg>"##
        });
        if protected_sources.is_empty() {
            value
                .as_object_mut()
                .expect("request object")
                .remove("protectedSourcePaths");
        }
        serde_json::from_value(value).expect("deserialize export request")
    }

    fn assert_single_protects_other_source(hard_link: bool) {
        let photos = SourcePhotos::new();
        let output = photos.second_output_path(hard_link);
        let request = export_request(
            &photos.first,
            &output,
            &[photos.dir.join("deleted.png"), photos.second.clone()],
        );
        let result = render_to_path(&request);
        photos.assert_second_unchanged();
        assert!(
            result.is_err(),
            "export must reject another imported source"
        );
    }

    #[test]
    fn single_export_protects_another_imported_photo() {
        assert_single_protects_other_source(false);
    }

    #[test]
    fn single_export_protects_another_imported_photo_hard_link() {
        assert_single_protects_other_source(true);
    }

    fn assert_batch_protects_other_source(hard_link: bool) {
        let photos = SourcePhotos::new();
        let output = photos.second_output_path(hard_link);
        let second_output = photos.dir.join("export.png");
        let requests = vec![
            ExportBatchRequest {
                job_id: "first".to_string(),
                request: export_request(&photos.first, &output, &[]),
            },
            ExportBatchRequest {
                job_id: "second".to_string(),
                request: export_request(&photos.second, &second_output, &[]),
            },
        ];
        let results = render_batch_photos(requests, |_, _, _| {});
        photos.assert_second_unchanged();
        assert_eq!(results.len(), 2);
        assert!(
            results[0].error.is_some(),
            "batch must reject writes to any input"
        );
        assert!(results[0].output_path.is_none());
        assert!(results[1].error.is_none(), "safe jobs should still export");
        assert!(second_output.exists());
    }

    #[test]
    fn batch_export_protects_every_input_path() {
        assert_batch_protects_other_source(false);
    }

    #[test]
    fn batch_export_protects_input_hard_links() {
        assert_batch_protects_other_source(true);
    }

    #[test]
    fn deleted_protected_sources_do_not_block_valid_export() {
        let photos = SourcePhotos::new();
        let output = photos.dir.join("export.png");
        std::fs::write(&output, b"previous export").expect("write existing export");
        let request = export_request(&photos.first, &output, &[photos.dir.join("deleted.png")]);
        render_to_path(&request).expect("export with a stale protected path");
        assert!(output.exists());
        photos.assert_second_unchanged();
    }

    #[test]
    fn skip_request_preserves_existing_output() {
        let photos = SourcePhotos::new();
        let output = photos.dir.join("export.png");
        std::fs::write(&output, b"existing export").expect("create existing export");
        let mut request = export_request(&photos.first, &output, &[]);
        request.conflict_strategy = super::ExportConflictStrategy::Skip;
        let outcome = render_to_path(&request).expect("skip existing export");
        assert_eq!(outcome, super::ExportOutcome::Skipped);
        let result = super::ExportSinglePhotoResult::from(outcome);
        assert!(result.skipped);
        assert!(result.output_path.is_none());
        assert_eq!(
            std::fs::read(output).expect("read existing export"),
            b"existing export"
        );
    }

    #[test]
    fn rename_request_preserves_existing_output() {
        let photos = SourcePhotos::new();
        let output = photos.dir.join("export.png");
        std::fs::write(&output, b"existing export").expect("create existing export");
        let mut request = export_request(&photos.first, &output, &[]);
        request.conflict_strategy = super::ExportConflictStrategy::Rename;
        let outcome = render_to_path(&request).expect("rename existing export");
        assert_eq!(
            outcome,
            super::ExportOutcome::Written(photos.dir.join("export_1.png"))
        );
        let result = super::ExportSinglePhotoResult::from(outcome);
        assert!(!result.skipped);
        assert_eq!(
            result.output_path.as_deref(),
            photos.dir.join("export_1.png").to_str()
        );
        assert_eq!(
            std::fs::read(output).expect("read existing export"),
            b"existing export"
        );
        assert!(photos.dir.join("export_1.png").exists());
    }

    #[test]
    fn skip_returns_no_written_path_without_reading_source() {
        let photos = SourcePhotos::new();
        let output = photos.dir.join("export.png");
        std::fs::write(&output, b"existing export").expect("create existing export");
        let mut request = export_request(&photos.dir.join("missing.png"), &output, &[]);
        request.conflict_strategy = super::ExportConflictStrategy::Skip;
        let result = tauri::async_runtime::block_on(super::export_single_photo(request))
            .expect("skip existing export");
        assert!(result.skipped);
        assert!(result.output_path.is_none());
        assert_eq!(
            std::fs::read(output).expect("read existing export"),
            b"existing export"
        );
    }

    #[test]
    fn batch_results_and_progress_report_actual_paths_and_skips() {
        let photos = SourcePhotos::new();
        let output = photos.dir.join("export.png");
        std::fs::write(&output, b"existing export").expect("create existing export");
        let mut renamed = export_request(&photos.first, &output, &[]);
        renamed.conflict_strategy = super::ExportConflictStrategy::Rename;
        let mut skipped = export_request(&photos.second, &output, &[]);
        skipped.conflict_strategy = super::ExportConflictStrategy::Skip;
        let events = std::sync::Mutex::new(std::collections::HashMap::new());
        let results = render_batch_photos(
            vec![
                ExportBatchRequest {
                    job_id: "rename".into(),
                    request: renamed,
                },
                ExportBatchRequest {
                    job_id: "skip".into(),
                    request: skipped,
                },
            ],
            |result, completed, total| {
                assert!((1..=2).contains(&completed));
                assert_eq!(total, 2);
                events.lock().expect("progress events").insert(
                    result.job_id.clone(),
                    serde_json::to_value(result).expect("serialize progress result"),
                );
            },
        );
        assert_eq!(
            results[0].output_path.as_deref(),
            photos.dir.join("export_1.png").to_str()
        );
        assert!(!results[0].skipped);
        assert!(results[1].output_path.is_none());
        assert!(results[1].skipped);
        for result in results {
            assert!(result.error.is_none());
            assert_eq!(
                events.lock().expect("progress events").get(&result.job_id),
                Some(&serde_json::to_value(&result).expect("serialize result"))
            );
        }
        assert_eq!(
            std::fs::read(output).expect("read existing export"),
            b"existing export"
        );
    }

    #[test]
    fn rename_avoids_protected_sources_at_numbered_candidates() {
        let photos = SourcePhotos::new();
        let output = photos.dir.join("export.png");
        std::fs::write(&output, b"existing export").expect("create existing export");
        std::fs::hard_link(&photos.second, photos.dir.join("export_1.png"))
            .expect("reserve candidate with original photo");
        let mut request =
            export_request(&photos.first, &output, std::slice::from_ref(&photos.second));
        request.conflict_strategy = super::ExportConflictStrategy::Rename;
        let result = tauri::async_runtime::block_on(super::export_single_photo(request))
            .expect("rename around original photo");
        assert_eq!(
            result.output_path.as_deref(),
            photos.dir.join("export_2.png").to_str()
        );
        assert!(!result.skipped);
        photos.assert_second_unchanged();
    }

    #[test]
    fn reports_batch_worker_panic_instead_of_empty_success() {
        let result = tauri::async_runtime::block_on(run_batch_export_task(|| {
            panic!("simulated export worker failure");
        }));
        assert!(result.is_err(), "worker failure must reject the batch");
    }

    #[test]
    fn returns_completed_batch_results() {
        let results = tauri::async_runtime::block_on(run_batch_export_task(|| {
            vec![ExportBatchResult {
                job_id: "job-1".to_string(),
                output_path: Some("export.png".to_string()),
                error: None,
                skipped: false,
            }]
        }))
        .expect("batch completes");
        assert_eq!(results.len(), 1);
        assert_eq!(results[0].job_id, "job-1");
        assert_eq!(results[0].output_path.as_deref(), Some("export.png"));
        assert!(results[0].error.is_none());
    }
}
