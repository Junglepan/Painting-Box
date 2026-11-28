use std::{env, fs, path::Path, time::Instant};

use painting_box_lib::render::svg_export::render_svg_export;
use rayon::prelude::*;
use serde::Serialize;

#[derive(Serialize)]
struct Output {
    file: String,
    elapsed_ms: f64,
    width: u32,
    height: u32,
    bytes: u64,
}

#[derive(Serialize)]
struct Report {
    source: String,
    source_width: u32,
    source_height: u32,
    source_bytes: u64,
    svg: String,
    format: String,
    threads: usize,
    count: usize,
    elapsed_ms: f64,
    throughput_photos_per_second: f64,
    mean_job_ms: f64,
    wall_ms_per_photo: f64,
    outputs: Vec<Output>,
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<String> = env::args().collect();
    if args.len() == 3 && args[1] == "prepare" {
        let path = Path::new(&args[2]);
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)?;
        }
        let sample =
            Path::new(env!("CARGO_MANIFEST_DIR")).join("../public/images/preview-default.jpg");
        let image =
            image::open(sample)?.resize_exact(6000, 4000, image::imageops::FilterType::Lanczos3);
        let jpeg = turbojpeg::compress_image(&image.to_rgb8(), 92, turbojpeg::Subsamp::None)?;
        fs::write(path, &jpeg)?;
        println!(
            "Prepared 6000×4000 enlarged sample: {} ({} bytes)",
            path.display(),
            jpeg.len()
        );
        return Ok(());
    }
    if !(6..=7).contains(&args.len()) {
        return Err("usage: export_benchmark prepare SOURCE.jpg | SOURCE.jpg TEMPLATE.svg OUTPUT_DIR COUNT THREADS [jpg|png]".into());
    }
    let source = &args[1];
    let svg_path = &args[2];
    let output_dir = Path::new(&args[3]);
    let count: usize = args[4].parse()?;
    let threads: usize = args[5].parse()?;
    let format = args.get(6).map(String::as_str).unwrap_or("jpg");
    if !matches!(format, "jpg" | "png") {
        return Err("FORMAT must be jpg or png".into());
    }
    if !(1..=100).contains(&count) || !(1..=8).contains(&threads) {
        return Err("COUNT must be 1–100 and THREADS must be 1–8".into());
    }
    fs::create_dir_all(output_dir)?;
    let source_dimensions = image::image_dimensions(source)?;
    let source_bytes = fs::metadata(source)?.len();
    let svg = fs::read_to_string(svg_path)?;
    if !svg.contains("__FUJI_PHOTO__") || !svg.contains("<text") {
        return Err("benchmark requires a real photo-and-watermark template".into());
    }
    let pool = rayon::ThreadPoolBuilder::new()
        .num_threads(threads)
        .build()?;
    let started = Instant::now();
    let results: Vec<Result<(String, f64), String>> = pool.install(|| {
        (0..count)
            .into_par_iter()
            .map(|index| {
                let output = output_dir.join(format!("photo-{:03}.{format}", index + 1));
                let path = output.to_string_lossy().into_owned();
                let job_started = Instant::now();
                render_svg_export(source, &svg, &path, 92)?;
                let elapsed_ms = job_started.elapsed().as_secs_f64() * 1000.0;
                eprintln!("completed {}/{count}: {:.1} ms", index + 1, elapsed_ms);
                Ok((path, elapsed_ms))
            })
            .collect()
    });
    let elapsed_ms = started.elapsed().as_secs_f64() * 1000.0;
    let mut outputs = Vec::with_capacity(count);
    for result in results {
        let (file, job_ms) = result.map_err(std::io::Error::other)?;
        let (width, height) = image::image_dimensions(&file)?;
        let bytes = fs::metadata(&file)?.len();
        if width != 6000 || height != 4000 || bytes < 100_000 {
            return Err(format!(
                "unexpected output dimensions or size: {file} {width}×{height}, {bytes} bytes"
            )
            .into());
        }
        outputs.push(Output {
            file,
            elapsed_ms: job_ms,
            width,
            height,
            bytes,
        });
    }
    let report = Report {
        source: source.clone(),
        source_width: source_dimensions.0,
        source_height: source_dimensions.1,
        source_bytes,
        svg: svg_path.clone(),
        format: format.into(),
        threads,
        count,
        elapsed_ms,
        throughput_photos_per_second: count as f64 / (elapsed_ms / 1000.0),
        mean_job_ms: outputs.iter().map(|output| output.elapsed_ms).sum::<f64>() / count as f64,
        wall_ms_per_photo: elapsed_ms / count as f64,
        outputs,
    };
    let report_json = serde_json::to_string_pretty(&report)?;
    fs::write(output_dir.join("report.json"), &report_json)?;
    println!("{report_json}");
    Ok(())
}
