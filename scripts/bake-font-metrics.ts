import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const fontFiles = ["inter-regular", "inter-bold", "noto-sans-sc-regular", "noto-sans-sc-bold", "playfair-display-regular", "playfair-display-bold", "bebas-neue-regular"];

export function readFontMetrics(bytes: Buffer) {
  const u16 = (offset: number) => bytes.readUInt16BE(offset);
  const u32 = (offset: number) => bytes.readUInt32BE(offset);
  const tables = new Map<string, number>();
  for (let p = 12; p < 12 + u16(4) * 16; p += 16) tables.set(bytes.toString("ascii", p, p + 4), u32(p + 8));
  const table = (name: string) => {
    const offset = tables.get(name);
    if (offset === undefined) throw new Error(`Font lacks ${name} table`);
    return offset;
  };
  const cmap = table("cmap");
  const subtables: number[] = [];
  for (let p = cmap + 4; p < cmap + 4 + u16(cmap + 2) * 8; p += 8) {
    if (u16(p) === 0 || (u16(p) === 3 && [1, 10].includes(u16(p + 2)))) subtables.push(cmap + u32(p + 4));
  }
  const glyphs = new Map<number, number>();
  const format12 = subtables.find((p) => u16(p) === 12);
  if (format12 !== undefined) {
    for (let p = format12 + 16; p < format12 + 16 + u32(format12 + 12) * 12; p += 12) {
      for (let cp = u32(p); cp <= u32(p + 4); cp += 1) glyphs.set(cp, u32(p + 8) + cp - u32(p));
    }
  } else {
    const format4 = subtables.find((p) => u16(p) === 4);
    if (format4 === undefined) throw new Error("Font lacks supported Unicode cmap");
    const count = u16(format4 + 6) / 2;
    const ends = format4 + 14;
    const starts = ends + count * 2 + 2;
    const deltas = starts + count * 2;
    const offsets = deltas + count * 2;
    for (let i = 0; i < count; i += 1) {
      for (let cp = u16(starts + i * 2); cp <= u16(ends + i * 2) && cp < 0xffff; cp += 1) {
        const offset = u16(offsets + i * 2);
        let glyph = offset ? u16(offsets + i * 2 + offset + (cp - u16(starts + i * 2)) * 2) : cp;
        if (!offset || glyph) glyph = (glyph + u16(deltas + i * 2)) & 0xffff;
        if (glyph) glyphs.set(cp, glyph);
      }
    }
  }
  const metricCount = u16(table("hhea") + 34);
  const ranges: [number, number, number][] = [];
  for (const [cp, glyph] of [...glyphs].sort(([a], [b]) => a - b)) {
    const width = u16(table("hmtx") + Math.min(glyph, metricCount - 1) * 4);
    const last = ranges.at(-1);
    if (last && last[1] + 1 === cp && last[2] === width) last[1] = cp;
    else ranges.push([cp, cp, width]);
  }
  return { sha256: createHash("sha256").update(bytes).digest("hex"), unitsPerEm: u16(table("head") + 18), ranges };
}

export function buildFontMetrics() {
  return Object.fromEntries(fontFiles.map((name) => [name, readFontMetrics(readFileSync(resolve(root, `public/fonts/${name}.ttf`)))]));
}

if (import.meta.main) {
  const output = resolve(root, "src/shared/font-metrics.json");
  writeFileSync(output, `${JSON.stringify(buildFontMetrics())}\n`);
  console.log(`Baked ${fontFiles.length} font metrics into ${output}`);
}
