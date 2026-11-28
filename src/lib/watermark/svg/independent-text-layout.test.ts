import { describe, expect, test } from "bun:test";
import { getTemplateDefaults } from "@/stores/template-store";
import type { TemplateKind, WatermarkFontFamily } from "@/stores/types";
import { buildWatermarkSvgTemplate } from "./templates";
import { measureSvgText } from "./text-layout";

const long = "山川湖海日月星辰春夏秋冬远近高低晨昏风雨城市乡村旅行记录四季风光";
const photo = { width: 6000, height: 4000, exif: {
  camera: { make: "", model: long }, lens: `SUPER TELEPHOTO ${"W".repeat(65)}`,
  focalLength: 600, aperture: 11, shutterSpeed: "1/8000 s", iso: 12800, takenAt: "2026-11-28T10:20:30",
} };

function number(tag: string, key: string, fallback = 0) {
  return Number(tag.match(new RegExp(`\\b${key}="([^"]*)"`))?.[1] ?? fallback);
}

function textBoxes(svg: string, family: WatermarkFontFamily) {
  return [...svg.matchAll(/<text\b([^>]*)>([\s\S]*?)<\/text>/g)].map((match) => {
    const tag = match[1];
    const value = match[2].replace(/<[^>]+>/g, "").replace(/&amp;/g, "&");
    const fontSize = number(tag, "font-size");
    const width = tag.includes("textLength=") ? number(tag, "textLength") : measureSvgText(value, { family, fontSize, weight: number(tag, "font-weight", 400), letterSpacing: number(tag, "letter-spacing") }).width;
    const anchor = tag.match(/text-anchor="([^"]+)"/)?.[1];
    const x = number(tag, "x") - (anchor === "end" ? width : anchor === "middle" ? width / 2 : 0);
    return { value, x, right: x + width, y: number(tag, "y"), fontSize, width };
  });
}

function render(kind: TemplateKind, canvasWidth = 900) {
  const defaults = getTemplateDefaults(kind);
  const frameParams = { ...defaults.frameParams, fontSize: 18, fontFamily: "noto-sans-sc" as const, canvasOrientation: "landscape" as const };
  const config = { ...defaults.config, showCamera: true, showLens: true, showParams: true, showDate: true, customLines: [long, long] };
  return { svg: buildWatermarkSvgTemplate(photo, kind, frameParams, config, "photo.jpg", canvasWidth)!, frameParams };
}

describe("independent template text boundaries", () => {
  test("film-strip gives mixed Chinese metadata breathing room without moving default Latin rows", () => {
    const defaults = getTemplateDefaults("film-strip");
    const sample = { ...photo, exif: { ...photo.exif, camera: { make: "NIKON CORPORATION", model: "NIKON Z 8" }, focalLength: 70, aperture: 2.8, shutterSpeed: "1/250 s", iso: 200 } };
    const config = { ...defaults.config, customLines: ["把远方的山海与此刻的光影认真收藏在这一张照片里", "每一次按下快门都是一次与世界温柔而坚定的相遇"] };
    for (const canvasWidth of [900, 6000]) {
      const scale = canvasWidth / 900;
      const svg = buildWatermarkSvgTemplate(sample, "film-strip", { ...defaults.frameParams, fontSize: 18 }, config, "photo.jpg", canvasWidth)!;
      const [params, detail] = textBoxes(svg, defaults.frameParams.fontFamily).slice(-2);
      // Browser bbox extents from the bundled Inter/Noto mixed-script regression.
      const paramsBottom = params.y + params.fontSize * (8.75667038 / 18);
      const detailTop = detail.y - detail.fontSize * (13.42093506 / 14.424426336986045);
      expect(detailTop - paramsBottom).toBeGreaterThanOrEqual(2 * scale);
      expect((params.y + detail.y) / 2).toBeCloseTo(554 * scale);
    }
    const normal = buildWatermarkSvgTemplate(sample, "film-strip", defaults.frameParams, defaults.config, "photo.jpg", 900)!;
    const [params, detail] = textBoxes(normal, defaults.frameParams.fontFamily).slice(-2);
    expect(params.y).toBe(548.5);
    expect(detail.y).toBe(559.5);
  });
  test.each(["fujifilm-classic", "xiaomi-leica", "hasselblad", "film-strip"] as const)("%s explicitly separates Latin and Chinese fonts in mixed metadata", (kind) => {
    const defaults = getTemplateDefaults(kind);
    const svg = buildWatermarkSvgTemplate({ ...photo, exif: { ...photo.exif, camera: { make: "NIKON CORPORATION", model: "WM中文WM" }, lens: "" } }, kind, { ...defaults.frameParams, fontFamily: "inter" }, { ...defaults.config, showCamera: true }, "photo.jpg", 900)!;
    expect(svg).toMatch(/<tspan[^>]+font-family="Inter"[^>]*>[^<]*WM/);
    expect(svg).toMatch(/<tspan[^>]+font-family="Noto Sans SC Thin"[^>]*>中文<\/tspan>/);
    expect(svg).not.toContain(">WM中文WM<");
  });
  test.each(["fujifilm-classic", "xiaomi-leica", "hasselblad", "film-strip"] as const)("%s keeps long metadata inside the canvas and its row", (kind) => {
    const { svg, frameParams } = render(kind);
    const boxes = textBoxes(svg, frameParams.fontFamily);
    expect(boxes.length).toBeGreaterThan(1);
    for (const box of boxes) {
      expect(box.x, `${kind}: ${box.value}`).toBeGreaterThanOrEqual(0);
      expect(box.right, `${kind}: ${box.value}`).toBeLessThanOrEqual(900.001);
    }
    for (let i = 0; i < boxes.length; i += 1) for (let j = i + 1; j < boxes.length; j += 1) {
      if (Math.abs(boxes[i].y - boxes[j].y) < 1) {
        const [left, right] = [boxes[i], boxes[j]].sort((a, b) => a.x - b.x);
        expect(left.right, `${kind}: same-row overlap`).toBeLessThanOrEqual(right.x - 8);
      }
    }
  });

  test("Fuji's Chinese simulation label fits its green pill", () => {
    const { svg, frameParams } = render("fujifilm-classic");
    const rect = svg.match(/<rect\b[^>]*fill="#00643f"[^>]*>/)?.[0];
    expect(rect).toBeDefined();
    const pill = textBoxes(svg, frameParams.fontFamily)[1];
    expect(pill.width).toBeLessThanOrEqual(number(rect!, "width") - 10);
    expect(pill.x).toBeGreaterThan(number(rect!, "x"));
  });

  test("Leica leaves space on both sides of its central divider", () => {
    const { svg, frameParams } = render("xiaomi-leica");
    const boxes = textBoxes(svg, frameParams.fontFamily);
    expect(boxes[0].right).toBeLessThanOrEqual(436);
    expect(boxes[1].right).toBeLessThanOrEqual(436);
    expect(boxes[2].x).toBeGreaterThanOrEqual(464);
  });

  test("fitting remains proportional for export dimensions", () => {
    const small = render("fujifilm-classic");
    const large = render("fujifilm-classic", 9000);
    const a = textBoxes(small.svg, small.frameParams.fontFamily);
    const b = textBoxes(large.svg, large.frameParams.fontFamily);
    expect(b.map((box) => box.value)).toEqual(a.map((box) => box.value));
    for (let i = 0; i < a.length; i += 1) {
      expect(b[i].fontSize).toBeCloseTo(a[i].fontSize * 10);
      expect(b[i].width).toBeCloseTo(a[i].width * 10);
    }
  });
});
