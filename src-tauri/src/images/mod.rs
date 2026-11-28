use std::{
    env,
    fs,
    io::BufReader,
    path::{Path, PathBuf},
    process::Command,
};

use image::{metadata::Orientation, DynamicImage, ImageReader};
use uuid::Uuid;

pub fn decode_image(path: &Path) -> Result<DynamicImage, String> {
    if is_heic(path) {
        return decode_heic(path);
    }
    // Use libjpeg-turbo for JPEG — 4-6x faster than the pure-Rust decoder.
    let mut image = if is_jpeg(path) {
        decode_jpeg_turbo(path)?
    } else {
        ImageReader::open(path)
            .map_err(|err| format!("无法打开图片：{err}"))?
            .with_guessed_format()
            .map_err(|err| format!("无法识别图片格式：{err}"))?
            .decode()
            .map_err(|err| format!("暂不支持该图片编码：{err}"))?
    };
    if let Some(orientation) = read_orientation(path) {
        image.apply_orientation(orientation);
    }
    Ok(image)
}

pub(crate) fn read_orientation(path: &Path) -> Option<Orientation> {
    let file = fs::File::open(path).ok()?;
    let exif = exif::Reader::new()
        .read_from_container(&mut BufReader::new(file))
        .ok()?;
    let value = exif
        .get_field(exif::Tag::Orientation, exif::In::PRIMARY)?
        .value
        .get_uint(0)?;
    Orientation::from_exif(u8::try_from(value).ok()?)
}

fn decode_jpeg_turbo(path: &Path) -> Result<DynamicImage, String> {
    let bytes = fs::read(path).map_err(|e| format!("无法读取图片：{e}"))?;
    // Decode directly to Rgba8 — avoids the Rgb→Rgba conversion that
    // resize_photo() would otherwise trigger on every export.
    let image = turbojpeg::decompress_image::<image::Rgba<u8>>(&bytes)
        .map_err(|e| format!("JPEG 解码失败：{e}"))?;
    Ok(DynamicImage::ImageRgba8(image))
}

fn is_jpeg(path: &Path) -> bool {
    if !matches!(
        supported_extension(path).ok().as_deref(),
        Some("jpg") | Some("jpeg")
    ) {
        return false;
    }
    // Verify JPEG magic bytes (FF D8 FF) — some files have the wrong extension.
    let Ok(mut f) = std::fs::File::open(path) else { return false };
    let mut magic = [0u8; 3];
    use std::io::Read;
    f.read_exact(&mut magic).is_ok() && magic == [0xFF, 0xD8, 0xFF]
}

pub fn supported_extension(path: &Path) -> Result<String, String> {
    path.extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| ext.to_ascii_lowercase())
        .ok_or_else(|| "文件缺少扩展名".to_string())
}

pub fn is_heic(path: &Path) -> bool {
    matches!(supported_extension(path).ok().as_deref(), Some("heic"))
}

fn decode_heic(path: &Path) -> Result<DynamicImage, String> {
    #[cfg(target_os = "macos")]
    {
        let temp_path = temp_png_path();
        let status = Command::new("/usr/bin/sips")
            .arg("-s")
            .arg("format")
            .arg("png")
            .arg(path)
            .arg("--out")
            .arg(&temp_path)
            .status()
            .map_err(|err| format!("HEIC 转换失败：{err}"))?;

        if !status.success() {
            let _ = fs::remove_file(&temp_path);
            return Err("当前系统无法解码该 HEIC 文件".to_string());
        }

        // Only apply the converted PNG's metadata; sips may consume HEIC container transforms.
        let result = decode_image(&temp_path)
            .map_err(|err| format!("转换后的 HEIC 图片解码失败：{err}"));

        let _ = fs::remove_file(&temp_path);
        result
    }

    #[cfg(not(target_os = "macos"))]
    {
        let _ = path;
        Err("当前构建暂未接入 HEIC 解码".to_string())
    }
}

fn temp_png_path() -> PathBuf {
    env::temp_dir().join(format!("painting-box-{}.png", Uuid::new_v4()))
}
