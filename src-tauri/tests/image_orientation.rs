use std::path::{Path, PathBuf};

use base64::{engine::general_purpose::STANDARD, Engine};
use image::{
    codecs::{jpeg::JpegEncoder, png::PngEncoder},
    ImageEncoder, Rgb, RgbImage,
};
use painting_box_lib::{
    commands::photos::load_photo_preview, images::decode_image,
    render::svg_export::render_svg_export,
};

const COLORS: [[u8; 3]; 4] = [[240, 16, 16], [16, 240, 16], [16, 16, 240], [240, 240, 16]];
const CORNERS: [[usize; 4]; 8] = [
    [0, 1, 2, 3],
    [1, 0, 3, 2],
    [3, 2, 1, 0],
    [2, 3, 0, 1],
    [0, 2, 1, 3],
    [2, 0, 3, 1],
    [3, 1, 2, 0],
    [1, 3, 0, 2],
];

struct FixtureDir(PathBuf);

impl FixtureDir {
    fn new() -> Self {
        let path =
            std::env::temp_dir().join(format!("painting-box-orientation-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir(&path).expect("create orientation fixture directory");
        Self(path)
    }

    fn photo(&self, extension: &str, orientation: u16) -> PathBuf {
        let path = self
            .0
            .join(format!("orientation-{orientation}.{extension}"));
        let image = RgbImage::from_fn(80, 48, |x, y| {
            Rgb(COLORS[usize::from(x >= 40) + 2 * usize::from(y >= 24)])
        });
        let exif = vec![
            b'I',
            b'I',
            42,
            0,
            8,
            0,
            0,
            0,
            1,
            0,
            0x12,
            1,
            3,
            0,
            1,
            0,
            0,
            0,
            orientation as u8,
            (orientation >> 8) as u8,
            0,
            0,
            0,
            0,
            0,
            0,
        ];
        let file = std::fs::File::create(&path).expect("create oriented photo");
        if extension == "png" {
            let mut encoder = PngEncoder::new(file);
            encoder.set_exif_metadata(exif).expect("set PNG EXIF");
            encoder
                .write_image(image.as_raw(), 80, 48, image::ColorType::Rgb8.into())
                .expect("encode PNG");
        } else {
            let mut encoder = JpegEncoder::new_with_quality(file, 100);
            encoder.set_exif_metadata(exif).expect("set JPEG EXIF");
            encoder.encode_image(&image).expect("encode JPEG");
        }
        path
    }
}

impl Drop for FixtureDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn assert_oriented(image: &RgbImage, orientation: u16) {
    let expected_size = if (5..=8).contains(&orientation) {
        (48, 80)
    } else {
        (80, 48)
    };
    assert_eq!(
        image.dimensions(),
        expected_size,
        "orientation {orientation} dimensions"
    );
    let (w, h) = expected_size;
    let positions = [(8, 8), (w - 9, 8), (8, h - 9), (w - 9, h - 9)];
    let corners = CORNERS[usize::from(orientation - 1)];
    for ((x, y), color_index) in positions.into_iter().zip(corners) {
        let actual = image.get_pixel(x, y).0;
        let expected = COLORS[color_index];
        assert!(
            actual.iter().zip(expected).all(|(a, b)| a.abs_diff(b) < 12),
            "orientation {orientation}, ({x}, {y}): expected {expected:?}, got {actual:?}"
        );
    }
}

#[test]
fn jpeg_decoding_applies_every_exif_mirror_and_rotation() {
    let dir = FixtureDir::new();
    for orientation in 1..=8 {
        let source = dir.photo("jpg", orientation);
        let decoded = decode_image(&source)
            .expect("decode oriented JPEG")
            .to_rgb8();
        assert_oriented(&decoded, orientation);
    }
}

fn assert_preview_and_export_match(source: &Path, output: &Path, orientation: u16) {
    let preview =
        tauri::async_runtime::block_on(load_photo_preview(source.to_string_lossy().into_owned()))
            .expect("load oriented preview");
    let bytes = STANDARD
        .decode(
            preview
                .thumbnail_data_url
                .trim_start_matches("data:image/jpeg;base64,"),
        )
        .expect("decode preview data URL");
    let preview_image = image::load_from_memory(&bytes)
        .expect("read preview JPEG")
        .to_rgb8();
    assert_eq!((preview.width, preview.height), preview_image.dimensions());
    assert_oriented(&preview_image, orientation);
    let svg = format!(
        r#"<svg xmlns="http://www.w3.org/2000/svg" width="{}" height="{}"><image width="100%" height="100%" href="__FUJI_PHOTO__" preserveAspectRatio="none"/></svg>"#,
        preview.width, preview.height
    );
    render_svg_export(
        &source.to_string_lossy(),
        &svg,
        &output.to_string_lossy(),
        92,
    )
    .expect("export oriented photo");
    let exported = image::open(output).expect("read exported photo").to_rgb8();
    assert_oriented(&exported, orientation);
    assert_eq!(preview_image.dimensions(), exported.dimensions());
}

#[test]
fn jpeg_preview_and_svg_export_agree_for_every_orientation() {
    let dir = FixtureDir::new();
    for orientation in 1..=8 {
        let source = dir.photo("jpg", orientation);
        assert_preview_and_export_match(&source, &dir.0.join("export.png"), orientation);
    }
}

#[test]
fn png_exif_orientation_is_applied_in_preview_and_export() {
    let dir = FixtureDir::new();
    for orientation in 1..=8 {
        let source = dir.photo("png", orientation);
        assert_preview_and_export_match(&source, &dir.0.join("export.png"), orientation);
    }
}

#[test]
fn invalid_exif_orientation_keeps_original_pixels() {
    let dir = FixtureDir::new();
    for orientation in [0, 9, 258] {
        let source = dir.photo("jpg", orientation);
        let decoded = decode_image(&source)
            .expect("decode invalid orientation")
            .to_rgb8();
        assert_oriented(&decoded, 1);
    }
}

#[cfg(target_os = "macos")]
#[test]
fn heic_preview_and_export_apply_converted_orientation_once() {
    let dir = FixtureDir::new();
    for orientation in 1..=8 {
        let jpeg = dir.photo("jpg", orientation);
        let heic = dir.0.join(format!("orientation-{orientation}.heic"));
        let conversion = std::process::Command::new("/usr/bin/sips")
            .args(["-s", "format", "heic"])
            .arg(jpeg)
            .arg("--out")
            .arg(&heic)
            .output()
            .expect("run HEIC fixture conversion");
        assert!(
            conversion.status.success(),
            "HEIC fixture conversion failed: {}",
            String::from_utf8_lossy(&conversion.stderr)
        );
        assert_preview_and_export_match(&heic, &dir.0.join("export.png"), orientation);
    }
}
