import type { WatermarkFontFamily } from "@/stores/types";
import metrics from "@/shared/font-metrics.json";
import { xmlEscape } from "./shared";

export type TextStyle = { family: WatermarkFontFamily; weight: number; fontSize: number; letterSpacing?: number };
export type FontCoverageRun = { text: string; fontFamily: string; fontWeight: 400 | 700; fallback: boolean; supported: boolean };
export type SvgTextPosition = { x: number; anchor?: "start" | "middle" | "end"; textLength?: number };

export function fontCoverageRuns(text: string, style: TextStyle): FontCoverageRun[] {
  const chain = fontChain(style);
  const runs: FontCoverageRun[] = [];
  for (const char of normalized(text)) {
    const cp = char.codePointAt(0)!;
    const index = chain.findIndex((font) => advance(font.metrics, cp) !== undefined);
    const face = chain[index < 0 ? chain.length - 1 : index];
    const run = { text: char, fontFamily: face.family, fontWeight: face.weight, fallback: index !== 0, supported: index >= 0 };
    const last = runs[runs.length - 1];
    if (last && last.fontFamily === run.fontFamily && last.fontWeight === run.fontWeight && last.fallback === run.fallback && last.supported === run.supported) last.text += char;
    else runs.push(run);
  }
  return runs;
}

export function svgTextContent(text: string, style: TextStyle, position: SvgTextPosition): string {
  const runs = fontCoverageRuns(text, style);
  if (runs.every((run) => !run.fallback)) return xmlEscape(text.normalize("NFC"));
  const width = measureSvgText(text, style).width;
  const targetWidth = Math.max(0, position.textLength ?? width);
  const scale = width > 0 ? targetWidth / width : 1;
  let x = position.x - targetWidth * (position.anchor === "end" ? 1 : position.anchor === "middle" ? 0.5 : 0);
  return runs.map((run) => {
    const runWidth = measureCharacters(run.text, style).width * scale;
    // usvg needs an explicit x for each run to prevent whole-chunk font fallback.
    const span = `<tspan x="${x}" text-anchor="start" font-family="${xmlEscape(run.fontFamily)}" font-weight="${run.fontWeight}" textLength="${runWidth}" lengthAdjust="spacingAndGlyphs">${xmlEscape(run.text)}</tspan>`;
    x += runWidth + (style.letterSpacing ?? 0) * scale;
    return span;
  }).join("");
}

type FontMetric = { unitsPerEm: number; ranges: number[][] };
const fonts: Record<string, FontMetric> = metrics;
const familyNames: Record<string, string> = { inter: "Inter", "noto-sans-sc": "Noto Sans SC Thin", "playfair-display": "Playfair Display", "bebas-neue": "Bebas Neue" };

function fontChain(style: TextStyle) {
  const family = style.family === "pingfang-sc" ? "noto-sans-sc" : style.family === "arial" ? "inter" : style.family;
  return [family, "inter", "noto-sans-sc"].map((key) => {
    const weight: 400 | 700 = key !== "bebas-neue" && style.weight >= 600 ? 700 : 400;
    return { metrics: fonts[`${key}-${weight === 700 ? "bold" : "regular"}`], family: familyNames[key], weight };
  });
}

function advance(font: FontMetric, cp: number): number | undefined {
  let low = 0;
  let high = font.ranges.length - 1;
  while (low <= high) {
    const mid = (low + high) >>> 1;
    const [start, end, width] = font.ranges[mid];
    if (cp < start) high = mid - 1;
    else if (cp > end) low = mid + 1;
    else return width / font.unitsPerEm;
  }
  return undefined;
}

function normalized(text: string) {
  return text.normalize("NFC").replace(/[\t\n\r ]+/g, " ").replace(/^ +| +$/g, "");
}

// Advance sums are deterministic layout metrics, not a full OpenType shaping engine.
export function measureSvgText(text: string, style: TextStyle) {
  return measureCharacters(normalized(text), style);
}

function measureCharacters(text: string, style: TextStyle) {
  const chars = Array.from(text);
  const chain = fontChain(style);
  let em = 0;
  let approximate = false;
  for (const char of chars) {
    const cp = char.codePointAt(0)!;
    const width = chain.map((font) => advance(font.metrics, cp)).find((value) => value !== undefined);
    if (width === undefined) {
      approximate = true;
      em += /\p{Mark}|[\u200d\ufe0e\ufe0f]/u.test(char) ? 0 : 2;
    } else em += width;
  }
  return { width: Math.max(0, em * style.fontSize + Math.max(0, chars.length - 1) * (style.letterSpacing ?? 0)), approximate };
}

type FitResult = { text: string; fontSize: number; width: number; textLength?: number; truncated: boolean };
type Segmenter = new (locale: string, options: { granularity: "grapheme" }) => { segment(value: string): Iterable<{ segment: string }> };
const Segmenter = Reflect.get(Intl, "Segmenter") as Segmenter | undefined;
const segmenter = Segmenter ? new Segmenter("zh", { granularity: "grapheme" }) : null;

export function fitSvgText(text: string, style: TextStyle, maxWidth: number, minFontSize: number): FitResult {
  const width = measureSvgText(text, style).width;
  const budget = Number.isFinite(maxWidth) ? Math.max(0, maxWidth) : 0;
  if (width <= budget) return { text, fontSize: style.fontSize, width, truncated: false };
  const minimum = Math.min(style.fontSize, Math.max(0, minFontSize));
  const tracking = Math.max(0, Array.from(normalized(text)).length - 1) * (style.letterSpacing ?? 0);
  const fontSize = Math.max(minimum, Math.min(style.fontSize, style.fontSize * Math.max(0, budget - tracking) / Math.max(Number.EPSILON, width - tracking)));
  const fittedStyle = { ...style, fontSize };
  const fittedWidth = measureSvgText(text, fittedStyle).width;
  if (fittedWidth <= budget + 1e-8) return { text, fontSize, width: Math.min(budget, fittedWidth), textLength: Math.min(budget, fittedWidth), truncated: false };
  const ellipsisWidth = measureSvgText("…", fittedStyle).width;
  if (ellipsisWidth > budget || !budget) return { text: "", fontSize, width: 0, truncated: true };
  const value = normalized(text);
  const chars = segmenter ? Array.from(segmenter.segment(value), ({ segment }) => segment) : value.match(/\P{Mark}\p{Mark}*|\p{Mark}+/gu) ?? [];
  let low = 0;
  let high = chars.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (measureSvgText(`${chars.slice(0, mid).join("")}…`, fittedStyle).width <= budget) low = mid;
    else high = mid - 1;
  }
  const result = `${chars.slice(0, low).join("")}…`;
  const resultWidth = measureSvgText(result, fittedStyle).width;
  return { text: result, fontSize, width: resultWidth, textLength: resultWidth, truncated: true };
}

export function fittedTextAttributes(fit: FitResult): string {
  return `font-size="${fit.fontSize}"${fit.textLength === undefined ? "" : ` textLength="${fit.textLength}" lengthAdjust="spacingAndGlyphs"`}`;
}
