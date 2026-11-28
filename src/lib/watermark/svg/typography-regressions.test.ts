import { describe, expect, test } from "bun:test";
import { getTemplateDefaults } from "@/stores/template-store";
import type { ExifData, FrameParams, TemplateConfig, TemplateKind, WatermarkFontFamily } from "@/stores/types";
import { buildWatermarkSvgTemplate } from "./templates";
import { measureSvgText } from "./text-layout";

const exif: ExifData = {
  camera: { make: "NIKON CORPORATION", model: "NIKON Z 8" },
  lens: "NIKKOR Z 70-200mm f/2.8 VR S",
  focalLength: 600,
  aperture: 11,
  shutterSpeed: "1/8000 s",
  iso: 12800,
  takenAt: "2026-11-28T10:20:30",
};
const logo = { href: "logo.svg", aspectRatio: 3 };
const longChinese = "山川湖海日月星辰春夏秋冬远近高低晨昏风雨城市乡村旅行记录四季风光".repeat(3);

function number(tag: string, key: string, fallback = 0) {
  return Number(tag.match(new RegExp(`\\b${key}="([^"]*)"`))?.[1] ?? fallback);
}

function imageBox(svg: string, href: string) {
  const tag = [...svg.matchAll(/<image\b[^>]*>/g)].find(([value]) => value.includes(`href="${href}"`))?.[0];
  if (!tag) throw new Error(`Missing image ${href}`);
  const x = number(tag, "x"), y = number(tag, "y"), width = number(tag, "width"), height = number(tag, "height");
  return { x, y, width, height, right: x + width, bottom: y + height };
}

function textBoxes(svg: string, family: WatermarkFontFamily) {
  return [...svg.matchAll(/<text\b([^>]*)>([\s\S]*?)<\/text>/g)].map(([, tag, content]) => {
    const value = content.replace(/<\/?tspan\b[^>]*>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'");
    const fontSize = number(tag, "font-size");
    const width = tag.includes("textLength=") ? number(tag, "textLength") : measureSvgText(value, { family, fontSize, weight: number(tag, "font-weight", 400) }).width;
    const anchor = tag.match(/text-anchor="([^"]+)"/)?.[1];
    const x = number(tag, "x") - (anchor === "end" ? width : anchor === "middle" ? width / 2 : 0);
    return { value, x, right: x + width, y: number(tag, "y"), width, fontSize, tag, content };
  });
}

function render(kind: TemplateKind, options: {
  width?: number; portrait?: boolean; noLogo?: boolean; exif?: ExifData;
  frameParams?: Partial<FrameParams>; config?: Partial<TemplateConfig>;
} = {}) {
  const defaults = getTemplateDefaults(kind);
  const frameParams: FrameParams = { ...defaults.frameParams, canvasOrientation: "landscape", cropRatio: "original", ...options.frameParams };
  const config = { ...defaults.config, ...options.config };
  const photo = { width: options.portrait ? 4000 : 6000, height: options.portrait ? 6000 : 4000, exif: options.exif ?? exif };
  const svg = buildWatermarkSvgTemplate(photo, kind, frameParams, config, "photo.jpg", options.width ?? 900, options.noLogo ? undefined : logo)!;
  return { svg, frameParams, boxes: textBoxes(svg, frameParams.fontFamily) };
}

describe("simple template typography boundaries", () => {
  test.each(["classic-bottom", "magazine"] as const)("%s reserves actual logo height across font sizes and export scales", (kind) => {
    for (const width of [900, 6000]) for (let fontSize = 3; fontSize <= 18; fontSize += 1) for (const logoSize of [10, 20, 50]) {
      const { svg } = render(kind, { width, frameParams: { fontSize, logoSize, mainImageWidthRatio: 100 } });
      const photo = imageBox(svg, "photo.jpg"), mark = imageBox(svg, "logo.svg");
      const canvasHeight = number(svg.match(/<svg\b[^>]*>/)![0], "height");
      expect(mark.y, `${kind} ${width}px font ${fontSize} logo ${logoSize}`).toBeGreaterThanOrEqual(photo.bottom);
      expect(mark.bottom).toBeLessThanOrEqual(canvasHeight);
    }
  });

  test.each(["山川湖海日月星辰", "WWWWWWWWWWWWWWWW"])("classic centers the measured logo and %s text together", (label) => {
    const { svg, boxes } = render("classic-bottom", { exif: { ...exif, camera: { make: "", model: label } } });
    const mark = imageBox(svg, "logo.svg");
    expect(boxes[0].fontSize).toBe(16);
    expect((mark.x + boxes[0].right) / 2).toBeCloseTo(450, 4);
    expect(boxes[0].x).toBeGreaterThan(mark.right);
    expect(boxes[0].tag).not.toContain("textLength=");
  });

  test.each([longChinese, "W".repeat(120)])("classic bounds long first and subsequent lines", (label) => {
    const { svg, boxes } = render("classic-bottom", {
      exif: { ...exif, camera: { make: "", model: label } },
      frameParams: { fontSize: 18, logoSize: 50 }, config: { customLines: [label] },
    });
    const mark = imageBox(svg, "logo.svg");
    expect(mark.x).toBeGreaterThanOrEqual(24 - 0.001);
    for (const box of boxes) {
      expect(box.x).toBeGreaterThanOrEqual(24 - 0.001);
      expect(box.right).toBeLessThanOrEqual(876.001);
      expect(box.fontSize).toBeGreaterThanOrEqual(10);
      if (box.tag.includes("textLength=")) expect(box.tag).toContain('lengthAdjust="spacingAndGlyphs"');
    }
    expect(boxes[0].x).toBeGreaterThan(mark.right);
    expect((mark.x + boxes[0].right) / 2).toBeCloseTo(450, 4);
  });

  test.each(["crop-marks", "magazine", "cinematic", "cinema-scope"] as const)("%s keeps long metadata columns apart on narrow photos", (kind) => {
    for (const portrait of [false, true]) for (const width of [900, 6000]) for (const fontFamily of ["inter", "noto-sans-sc", "pingfang-sc", "arial", "playfair-display", "bebas-neue"] as const) {
      const { boxes } = render(kind, {
        portrait, width, exif: { ...exif, camera: { make: "", model: longChinese }, lens: "W".repeat(80) },
        frameParams: { fontSize: 18, logoSize: 50, fontFamily, mainImageWidthRatio: 80 },
        config: { showCamera: true, showLens: true, showParams: true },
      });
      const scale = width / 900;
      expect(boxes.length).toBe(2);
      for (const box of boxes) {
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.right).toBeLessThanOrEqual(width + 0.001);
        expect(box.fontSize).toBeGreaterThanOrEqual(9 * scale);
      }
      if (Math.abs(boxes[0].y - boxes[1].y) < scale) {
        expect(boxes[0].right).toBeLessThanOrEqual(boxes[1].x - 8 * scale + 0.001);
      } else {
        expect(boxes[1].y - boxes[0].y).toBeGreaterThanOrEqual(boxes[1].fontSize + 4 * scale);
      }
    }
  });

  test("crop marks preserve readable short camera and parameters beside a portrait photo", () => {
    const { boxes } = render("crop-marks", { portrait: true });
    expect(boxes).toHaveLength(2);
    expect(boxes[0].fontSize).toBe(10);
    expect(boxes[1].fontSize).toBe(10);
    expect(boxes[0].right).toBeLessThanOrEqual(boxes[1].x - 8);
  });

  test.each(["classic-bottom", "magazine", "crop-marks", "cinematic", "cinema-scope"] as const)("%s leaves ordinary short metadata at its original font size", (kind) => {
    const { frameParams, boxes } = render(kind);
    const size = kind === "classic-bottom" ? Math.max(16, frameParams.fontSize * 1.18)
      : kind === "magazine" ? Math.max(11, frameParams.fontSize) * 1.35
      : kind === "crop-marks" ? Math.max(10, frameParams.fontSize - 1)
      : Math.max(11, frameParams.fontSize);
    expect(boxes[0].fontSize).toBeCloseTo(size, 6);
    for (const box of boxes) expect(box.tag).not.toContain("textLength=");
  });

  test("classic centers a logo-only watermark without an invisible text gap", () => {
    const { svg, boxes } = render("classic-bottom", { config: { showCamera: false, showLens: false, showParams: false } });
    const mark = imageBox(svg, "logo.svg");
    expect((mark.x + mark.right) / 2).toBeCloseTo(450, 6);
    expect(boxes).toHaveLength(0);
  });

  test.each(["classic-bottom", "magazine", "crop-marks", "cinematic", "cinema-scope"] as const)("%s keeps fitting proportional between preview and export", (kind) => {
    const options = { exif: { ...exif, camera: { make: "", model: longChinese } }, frameParams: { fontSize: 18, logoSize: 50 } };
    const a = render(kind, options).boxes;
    const b = render(kind, { ...options, width: 6000 }).boxes;
    expect(b.map((box) => box.value)).toEqual(a.map((box) => box.value));
    for (let i = 0; i < a.length; i += 1) {
      expect(b[i].width).toBeCloseTo(a[i].width * 6000 / 900, 4);
      expect(b[i].fontSize).toBeCloseTo(a[i].fontSize * 6000 / 900, 4);
    }
  });

  test("minimal fallback uses automatic contrast on white while honoring a manual color", () => {
    const auto = render("minimal-corner", { noLogo: true, config: { showCamera: true } });
    expect(auto.boxes).toHaveLength(1);
    expect(auto.boxes[0].tag).toContain('fill="#111827"');
    const manual = render("minimal-corner", { noLogo: true, config: { showCamera: true }, frameParams: { autoTextContrast: false, textColor: "#336699" } });
    expect(manual.boxes[0].tag).toContain('fill="#336699"');
  });

  test("minimal fallback only displays enabled metadata", () => {
    expect(render("minimal-corner", { noLogo: true }).boxes).toHaveLength(0);
    const enabled = render("minimal-corner", { noLogo: true, config: { showParams: true } });
    expect(enabled.boxes).toHaveLength(1);
    expect(enabled.boxes[0].value).toContain("600mm");
  });

  test("minimal long fallback stays below the photo and within its width", () => {
    const { svg, boxes } = render("minimal-corner", { noLogo: true, portrait: true, exif: { ...exif, camera: { make: "", model: longChinese } }, frameParams: { fontSize: 18 }, config: { showCamera: true } });
    const photo = imageBox(svg, "photo.jpg");
    expect(boxes).toHaveLength(1);
    expect(boxes[0].x).toBeGreaterThanOrEqual(photo.x - 0.001);
    expect(boxes[0].right).toBeLessThanOrEqual(photo.right);
    expect(boxes[0].y - boxes[0].fontSize).toBeGreaterThan(photo.bottom);
  });

  test.each(["classic-bottom", "magazine", "crop-marks", "cinematic", "cinema-scope", "minimal-corner"] as const)("%s preserves the selected Latin font alongside Chinese fallback", (kind) => {
    const { boxes } = render(kind, {
      noLogo: true, exif: { ...exif, camera: { make: "NIKON CORPORATION", model: "AB山海CD" } },
      frameParams: { fontFamily: "playfair-display" }, config: { showCamera: true, showLens: false, showParams: false },
    });
    expect(boxes).toHaveLength(1);
    const runs = [...boxes[0].content.matchAll(/<tspan\b([^>]*)>([^<]*)<\/tspan>/g)];
    expect(runs.map((run) => run[2])).toEqual(["AB", "山海", "CD"]);
    expect(runs[0][1]).toContain('font-family="Playfair Display"');
    expect(runs[1][1]).toContain('font-family="Noto Sans SC Thin"');
    expect(runs[2][1]).toContain('font-family="Playfair Display"');
    const weight = kind === "crop-marks" ? 400 : 700;
    for (const [, attributes] of runs) {
      expect(attributes).toContain(`font-weight="${weight}"`);
      expect(attributes).toContain('text-anchor="start"');
      expect(attributes).toContain('lengthAdjust="spacingAndGlyphs"');
    }
    expect(number(runs[0][1], "x")).toBeCloseTo(boxes[0].x, 5);
    expect(number(runs[2][1], "x") + number(runs[2][1], "textLength")).toBeCloseTo(boxes[0].right, 5);
  });

  test.each(["classic-bottom", "magazine", "crop-marks", "cinematic", "cinema-scope", "minimal-corner"] as const)("%s keeps covered Latin text as escaped native content", (kind) => {
    const { boxes } = render(kind, {
      noLogo: true, exif: { ...exif, camera: { make: "NIKON CORPORATION", model: "AB & CD" } },
      frameParams: { fontFamily: "playfair-display" }, config: { showCamera: true, showLens: false, showParams: false },
    });
    expect(boxes).toHaveLength(1);
    expect(boxes[0].content).toBe("AB &amp; CD");
    expect(boxes[0].tag).not.toContain("textLength=");
  });

  test("crop marks never reveal a disabled lens as a camera fallback", () => {
    const hidden = render("crop-marks", { config: { showCamera: false, showLens: false, showParams: false } });
    expect(hidden.boxes).toHaveLength(0);
    const paramsOnly = render("crop-marks", { config: { showCamera: false, showLens: false, showParams: true } });
    expect(paramsOnly.boxes).toHaveLength(1);
    expect(paramsOnly.boxes[0].value).toContain("600mm");
    expect(paramsOnly.svg).not.toContain("NIKKOR");
  });
});
