use std::path::Path;

use image::{Rgb, RgbImage};
use painting_box_lib::render::svg_export::render_svg_export;
use resvg::usvg::roxmltree::{Document, Node};

const FIXTURE: &str = include_str!("fixtures/svg/typography-font-runs.svg");
const LABEL: &str = "WMWM 中文 WMWM";
const RUNS: [&str; 3] = ["WMWM ", "中文", " WMWM"];

fn attribute<'a>(node: Node<'a, '_>, name: &str) -> &'a str {
    node.attribute(name).expect("fixture attribute")
}

fn number(node: Node<'_, '_>, name: &str) -> f64 {
    attribute(node, name).parse().expect("numeric attribute")
}

fn render(svg: &str, directory: &Path, name: &str) -> RgbImage {
    let source = directory.join("source.png");
    if !source.exists() {
        RgbImage::from_pixel(2, 2, Rgb([255, 255, 255]))
            .save(&source)
            .expect("write source photo");
    }
    let output = directory.join(format!("{name}.png"));
    render_svg_export(
        source.to_str().expect("source path"),
        svg,
        output.to_str().expect("output path"),
        92,
    )
    .expect("render typography fixture");
    image::open(output).expect("read rendered PNG").to_rgb8()
}

fn cases<'a>(document: &'a Document<'_>) -> Vec<Node<'a, 'a>> {
    document
        .descendants()
        .filter(|node| node.has_tag_name("g") && node.has_attribute("data-family"))
        .collect()
}

fn independent_reference(document: &Document<'_>) -> String {
    let height = attribute(document.root_element(), "height");
    let mut svg = format!(
        r#"<svg xmlns="http://www.w3.org/2000/svg" width="900" height="{height}"><rect width="900" height="{height}" fill="white"/>"#
    );
    for case in cases(document) {
        let family = attribute(case, "data-family");
        let weight = attribute(case, "data-weight");
        let text = case
            .children()
            .find(|node| node.has_tag_name("text"))
            .expect("case text");
        let y = attribute(text, "y");
        let spans: Vec<_> = text
            .children()
            .filter(|node| node.has_tag_name("tspan"))
            .collect();
        if family == "Noto Sans SC Thin" {
            assert!(spans.is_empty(), "a fully covered line needs no fallback");
            let anchor = attribute(case, "data-anchor");
            let length = if attribute(case, "data-mode") == "fit" {
                r#" textLength="180" lengthAdjust="spacingAndGlyphs""#
            } else {
                ""
            };
            svg.push_str(&format!(
                r#"<text x="450" y="{y}" text-anchor="{anchor}" font-family="Noto Sans SC Thin" font-weight="{weight}" font-size="24"{length}>{LABEL}</text>"#
            ));
            continue;
        }
        assert_eq!(spans.len(), RUNS.len());
        for (index, span) in spans.iter().enumerate() {
            let expected_family = if index == 1 {
                "Noto Sans SC Thin"
            } else {
                family
            };
            let expected_weight = if expected_family == "Bebas Neue" {
                "400"
            } else {
                weight
            };
            assert_eq!(span.text(), Some(RUNS[index]));
            assert_eq!(attribute(*span, "font-family"), expected_family);
            assert_eq!(attribute(*span, "font-weight"), expected_weight);
            assert_eq!(attribute(*span, "text-anchor"), "start");
            let x = attribute(*span, "x");
            let length = attribute(*span, "textLength");
            let value = RUNS[index];
            svg.push_str(&format!(
                r#"<text x="{x}" y="{y}" xml:space="preserve" font-family="{expected_family}" font-weight="{expected_weight}" font-size="24" textLength="{length}" lengthAdjust="spacingAndGlyphs">{value}</text>"#
            ));
        }
    }
    svg.push_str("</svg>");
    svg
}

#[test]
fn generated_mixed_font_runs_match_independent_text_rendering() {
    let document = Document::parse(FIXTURE).expect("generated SVG fixture");
    let directory = tempfile::tempdir().expect("typography directory");
    let actual = render(FIXTURE, directory.path(), "actual");
    let reference = render(
        &independent_reference(&document),
        directory.path(),
        "reference",
    );
    let cases = cases(&document);
    assert_eq!(cases.len(), 48);
    for (row, case) in cases.iter().enumerate() {
        let mut different = 0;
        let mut ink = 0;
        for y in row as u32 * 60..(row as u32 + 1) * 60 {
            for x in 0..actual.width() {
                let pixel = actual.get_pixel(x, y);
                different += usize::from(pixel != reference.get_pixel(x, y));
                ink += usize::from(pixel.0 != [255, 255, 255]);
            }
        }
        assert!(ink > 100, "{} is visibly rendered", attribute(*case, "id"));
        assert_eq!(
            different,
            0,
            "{} preserves each chosen font and its spaces",
            attribute(*case, "id")
        );
    }
}

#[test]
fn generated_fitted_runs_keep_the_requested_width_and_anchor() {
    let document = Document::parse(FIXTURE).expect("generated SVG fixture");
    let directory = tempfile::tempdir().expect("typography directory");
    let actual = render(FIXTURE, directory.path(), "bounded");
    let mut checked = 0;
    for (row, case) in cases(&document).iter().enumerate() {
        if attribute(*case, "data-mode") != "fit" {
            continue;
        }
        let left = match attribute(*case, "data-anchor") {
            "start" => 450.0,
            "middle" => 360.0,
            "end" => 270.0,
            _ => panic!("unknown fixture anchor"),
        };
        let spans: Vec<_> = case
            .descendants()
            .filter(|node| node.has_tag_name("tspan"))
            .collect();
        if !spans.is_empty() {
            let mut cursor = left;
            for span in spans {
                assert!((number(span, "x") - cursor).abs() < 1e-6);
                cursor += number(span, "textLength");
            }
            assert!((cursor - left - 180.0).abs() < 1e-6);
        }
        let mut bounds = (900, 0);
        for y in row as u32 * 60..(row as u32 + 1) * 60 {
            for x in 0..actual.width() {
                if actual.get_pixel(x, y).0 != [255, 255, 255] {
                    bounds = (bounds.0.min(x), bounds.1.max(x));
                }
            }
        }
        assert!(
            f64::from(bounds.0) >= left - 1.0,
            "left edge: {}",
            attribute(*case, "id")
        );
        assert!(
            f64::from(bounds.1) <= left + 181.0,
            "right edge: {}",
            attribute(*case, "id")
        );
        assert!(bounds.1 - bounds.0 > 160, "textLength was applied");
        checked += 1;
    }
    assert_eq!(checked, 24);
}

#[test]
fn bundled_chinese_regular_and_bold_have_distinct_visible_glyphs() {
    let directory = tempfile::tempdir().expect("typography directory");
    let svg = |weight| {
        format!(
            r#"<svg xmlns="http://www.w3.org/2000/svg" width="120" height="70"><rect width="120" height="70" fill="white"/><text x="10" y="50" font-family="Noto Sans SC Thin" font-size="40" font-weight="{weight}">中文</text></svg>"#
        )
    };
    let regular = render(&svg(400), directory.path(), "regular");
    let bold = render(&svg(700), directory.path(), "bold");
    let different = regular
        .pixels()
        .zip(bold.pixels())
        .filter(|(a, b)| a != b)
        .count();
    assert!(
        different > 100,
        "the bold fallback must not silently use regular glyphs"
    );
}
