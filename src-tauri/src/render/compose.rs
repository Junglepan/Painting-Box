//! Top-level export entry. The frontend always pre-builds the SVG template
//! (see `src/lib/watermark/svg/templates.ts`); this dispatches to resvg.

use crate::commands::photos::ExportSinglePhotoRequest;
use crate::render::io::ExportOutcome;
use std::path::Path;

pub fn render_to_path(request: &ExportSinglePhotoRequest) -> Result<ExportOutcome, String> {
    render_to_path_with_sources(request, &[])
}

pub(crate) fn render_to_path_with_sources(
    request: &ExportSinglePhotoRequest,
    batch_sources: &[String],
) -> Result<ExportOutcome, String> {
    let Some(svg_template) = request.svg_template.as_ref() else {
        return Err("缺少 SVG 模板：前端未生成水印图层".to_string());
    };
    crate::render::svg_export::render_svg_export_with_strategy(
        &request.photo_path,
        svg_template,
        &request.output_path,
        request.frame_params.export_quality,
        request.conflict_strategy,
        |candidate| {
            ensure_output_is_not_source(candidate, std::slice::from_ref(&request.photo_path))?;
            ensure_output_is_not_source(candidate, &request.protected_source_paths)?;
            ensure_output_is_not_source(candidate, batch_sources)
        },
    )
}

pub(crate) fn ensure_output_is_not_source(
    output_path: &Path,
    source_paths: &[String],
) -> Result<(), String> {
    if source_paths.is_empty() {
        return Ok(());
    }
    let output = match same_file::Handle::from_path(output_path) {
        Ok(handle) => handle,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(err) => return Err(format!("无法检查导出路径：{err}")),
    };
    for path in source_paths {
        match same_file::Handle::from_path(path) {
            Ok(source) if source == output => {
                return Err("导出路径不能覆盖已导入的原照片，请选择其他文件名".to_string());
            }
            Ok(_) => {}
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => {}
            Err(err) => return Err(format!("无法检查原照片路径：{err}")),
        }
    }
    Ok(())
}
