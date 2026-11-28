import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { fitSvgText, fontCoverageRuns, measureSvgText, svgTextContent, type TextStyle } from "./text-layout";
import { xmlEscape } from "./shared";
import { buildFontMetrics } from "../../../../scripts/bake-font-metrics";
import { buildTypographyFontFixture } from "../../../../scripts/bake-typography-font-fixture";
import metrics from "@/shared/font-metrics.json";

const style: TextStyle = { family: "noto-sans-sc", weight: 700, fontSize: 20 };

describe("deterministic SVG text layout", () => {
  test("measures full-width Chinese from the bundled font", () => {
    expect(measureSvgText("山川湖海", style)).toEqual({ width: 80, approximate: false });
  });
  test("distinguishes wide and narrow Latin glyphs", () => {
    const latin = { ...style, family: "inter" as const };
    expect(measureSvgText("WWWW", latin).width).toBeGreaterThan(75);
    expect(measureSvgText("iiii", latin).width).toBeLessThan(25);
  });
  test("uses the same fallback metrics for mixed text and font aliases", () => {
    const mixed = measureSvgText("A山", style).width;
    expect(mixed).toBeCloseTo(measureSvgText("A", style).width + 20);
    expect(measureSvgText("A山", { ...style, family: "pingfang-sc" })).toEqual(measureSvgText("A山", style));
    expect(measureSvgText("山", { ...style, family: "inter" }).width).toBe(20);
  });
  test("matches SVG whitespace collapse and accounts for tracking", () => {
    expect(measureSvgText("  A  B\n", style)).toEqual(measureSvgText("A B", style));
    expect(measureSvgText("山川", { ...style, letterSpacing: 3 }).width).toBe(43);
    expect(measureSvgText("   ", style).width).toBe(0);
  });
  test("retains non-breaking spaces as visible advances", () => {
    expect(measureSvgText("\u00a0", style).width).toBeGreaterThan(0);
  });
  test("keeps short text and its original size unchanged", () => {
    expect(fitSvgText("山川", style, 100, 12)).toEqual({ text: "山川", fontSize: 20, width: 40, truncated: false });
  });
  test("shrinks before removing any content", () => {
    const fit = fitSvgText("山".repeat(20), style, 300, 12);
    expect(fit.text).toBe("山".repeat(20));
    expect(fit.fontSize).toBeCloseTo(15);
    expect(fit.width).toBeLessThanOrEqual(300);
    expect(fit.textLength).toBe(fit.width);
    expect(fit.truncated).toBe(false);
  });
  test("ellipsizes at the readable minimum and enforces the final width", () => {
    const fit = fitSvgText("山".repeat(32), style, 100, 12);
    expect(fit.fontSize).toBe(12);
    expect(fit.text.endsWith("…")).toBe(true);
    expect(fit.truncated).toBe(true);
    expect(fit.width).toBeLessThanOrEqual(100);
    expect(measureSvgText(fit.text, { ...style, fontSize: fit.fontSize }).width).toBeLessThanOrEqual(100);
    expect(fit.textLength).toBe(fit.width);
  });
  test("handles empty or unusably narrow space without malformed SVG sizes", () => {
    for (const width of [0, -10, 1]) {
      const fit = fitSvgText("山川", style, width, 12);
      expect(fit.text).toBe("");
      expect(fit.width).toBe(0);
      expect(fit.textLength).toBeUndefined();
    }
  });
  test("keeps export and preview proportional", () => {
    const fit = fitSvgText("山".repeat(32), style, 120, 12);
    const exported = fitSvgText("山".repeat(32), { ...style, fontSize: 200 }, 1200, 120);
    expect(exported.text).toBe(fit.text);
    expect(exported.fontSize).toBe(fit.fontSize * 10);
    expect(exported.width).toBeCloseTo(fit.width * 10);
  });
  test("reports unsupported characters with a conservative width", () => {
    const result = measureSvgText("\u{10FFFF}", style);
    expect(result.approximate).toBe(true);
    expect(result.width).toBeGreaterThanOrEqual(40);
  });
  test("never cuts a combining character sequence while ellipsizing", () => {
    const fit = fitSvgText("a\u0301".repeat(32), style, 50, 12);
    expect(fit.truncated).toBe(true);
    expect(fit.text.normalize("NFD")).toMatch(/^(a\u0301)*…$/u);
  });
  test("checked-in metrics reproduce the bundled font sources without a DOM", () => {
    expect(buildFontMetrics()).toEqual(metrics);
  });
  test("Rust typography fixture stays in sync with the current SVG helper", () => {
    const fixture = readFileSync(new URL("../../../../src-tauri/tests/fixtures/svg/typography-font-runs.svg", import.meta.url), "utf8");
    expect(buildTypographyFontFixture()).toBe(fixture);
  });
});

describe("explicit SVG fallback runs", () => {
  const latin: TextStyle = { family: "inter", weight: 700, fontSize: 20 };
  function spans(markup: string) {
    return [...markup.matchAll(/<tspan ([^>]*)>(.*?)<\/tspan>/g)].map((match) => {
      const attr = (key: string) => match[1].match(new RegExp(`\\b${key}="([^"]*)"`))?.[1];
      return { text: match[2], x: Number(attr("x")), width: Number(attr("textLength")), family: attr("font-family"), weight: Number(attr("font-weight")), anchor: attr("text-anchor"), adjust: attr("lengthAdjust") };
    });
  }
  test("preserves pure primary-font content and XML escaping byte for byte", () => {
    for (const family of ["inter", "bebas-neue", "playfair-display", "noto-sans-sc"] as const) {
      const value = '  WMWM & <"camera">  ';
      expect(svgTextContent(value, { ...latin, family }, { x: 100 })).toBe(xmlEscape(value));
    }
    expect(svgTextContent("山川", style, { x: 100 })).toBe("山川");
  });
  test.each([400, 700])("normalizes decomposed accents before measuring and splitting weight %s text", (weight) => {
    const accentStyle = { ...style, weight };
    const decomposed = "Cafe\u0301";
    const composed = "Café";
    expect(measureSvgText(decomposed, accentStyle)).toEqual(measureSvgText(composed, accentStyle));
    expect(fontCoverageRuns(decomposed, accentStyle)).toEqual(fontCoverageRuns(composed, accentStyle));
    const output = svgTextContent(decomposed, accentStyle, { x: 100 });
    expect(output).toBe(svgTextContent(composed, accentStyle, { x: 100 }));
    expect(output).toContain("é");
    expect(output).not.toContain('textLength="0"');
    expect(output).not.toContain("\u0301");
  });
  test("normalizes primary-font text even when no fallback span is needed", () => {
    expect(svgTextContent("Cafe\u0301", latin, { x: 100 })).toBe("Café");
  });
  test("resolves actual primary and fallback faces, including their weights", () => {
    expect(fontCoverageRuns("WMWM 中文 WMWM", latin)).toEqual([
      { text: "WMWM ", fontFamily: "Inter", fontWeight: 700, fallback: false, supported: true },
      { text: "中文", fontFamily: "Noto Sans SC Thin", fontWeight: 700, fallback: true, supported: true },
      { text: " WMWM", fontFamily: "Inter", fontWeight: 700, fallback: false, supported: true },
    ]);
    for (const weight of [400, 500, 600, 700, 900]) {
      const runs = fontCoverageRuns("WM中文", { ...latin, family: "bebas-neue", weight });
      expect(runs[0].fontWeight).toBe(400);
      expect(runs[1].fontWeight).toBe(weight >= 600 ? 700 : 400);
    }
  });
  test.each(["start", "middle", "end"] as const)("keeps %s anchoring, spaces, and tracking across explicit chunks", (anchor) => {
    const tracked = { ...latin, letterSpacing: 2 };
    const value = "WMWM 中文 WMWM";
    const width = measureSvgText(value, tracked).width;
    const runs = spans(svgTextContent(value, tracked, { x: 300, anchor }));
    expect(runs.length).toBe(3);
    expect(runs.map((run) => run.text).join("")).toBe(value);
    expect(runs[0].x).toBeCloseTo(300 - width * (anchor === "end" ? 1 : anchor === "middle" ? 0.5 : 0));
    expect(runs[0].width).toBeGreaterThan(measureSvgText("WMWM", tracked).width + 2);
    expect(runs[1].x).toBeCloseTo(runs[0].x + runs[0].width + 2);
    expect(runs[2].x).toBeCloseTo(runs[1].x + runs[1].width + 2);
    expect(runs[2].x + runs[2].width - runs[0].x).toBeCloseTo(width);
    for (const run of runs) {
      expect(run.anchor).toBe("start");
      expect(run.adjust).toBe("spacingAndGlyphs");
    }
  });
  test("constrains each chunk and scales positions for a high-resolution export", () => {
    const value = "WMWM 中文 WMWM";
    const tracked = { ...latin, letterSpacing: 2 };
    const small = spans(svgTextContent(value, tracked, { x: 300, anchor: "middle", textLength: 120 }));
    const ratio = 6000 / 900;
    const big = spans(svgTextContent(value, { ...tracked, fontSize: 20 * ratio, letterSpacing: 2 * ratio }, { x: 300 * ratio, anchor: "middle", textLength: 120 * ratio }));
    expect(small.length).toBe(3);
    expect(small[2].x + small[2].width - small[0].x).toBeCloseTo(120);
    for (let i = 0; i < small.length; i += 1) {
      expect(big[i].x).toBeCloseTo(small[i].x * ratio);
      expect(big[i].width).toBeCloseTo(small[i].width * ratio);
    }
  });
  test("escapes mixed text and isolates unsupported glyphs without altering Latin", () => {
    const markup = svgTextContent('WM<&中文\u{10FFFF}WM', latin, { x: 0 });
    expect(markup).toContain("WM&lt;&amp;");
    expect(markup).not.toContain("WM<&");
    const runs = fontCoverageRuns("WM\u{10FFFF}WM", latin);
    expect(runs[1]).toMatchObject({ fallback: true, supported: false, fontFamily: "Noto Sans SC Thin" });
    expect(runs[2]).toMatchObject({ text: "WM", fallback: false, fontFamily: "Inter" });
  });
});
