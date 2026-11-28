import { writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { svgTextContent } from "../src/lib/watermark/svg/text-layout";
import { svgFontFamily, xmlEscape } from "../src/lib/watermark/svg/shared";

export function buildTypographyFontFixture() {
  const rows: string[] = [];
  for (const family of ["inter", "playfair-display", "bebas-neue", "noto-sans-sc"] as const) {
    for (const weight of [400, 700]) {
      for (const anchor of ["start", "middle", "end"] as const) {
        for (const mode of ["normal", "fit"] as const) {
          const id = `${family}-${weight}-${anchor}-${mode}`;
          const y = 40 + rows.length * 60;
          const textLength = mode === "fit" ? 180 : undefined;
          const face = svgFontFamily(family).split(",")[0];
          const content = svgTextContent("WMWM 中文 WMWM", { family, weight, fontSize: 24 }, { x: 450, anchor, textLength });
          rows.push(`<g id="${id}" data-family="${xmlEscape(face)}" data-weight="${weight}" data-anchor="${anchor}" data-mode="${mode}"><text x="450" y="${y}" text-anchor="${anchor}" font-family="${xmlEscape(svgFontFamily(family))}" font-weight="${weight}" font-size="24"${textLength === undefined ? "" : ` textLength="${textLength}" lengthAdjust="spacingAndGlyphs"`}>${content}</text></g>`);
        }
      }
    }
  }
  const height = rows.length * 60 + 20;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="${height}" viewBox="0 0 900 ${height}">\n<rect width="900" height="${height}" fill="white"/>\n${rows.join("\n")}\n</svg>\n`;
}

if (import.meta.main) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const output = resolve(root, "src-tauri/tests/fixtures/svg/typography-font-runs.svg");
  writeFileSync(output, buildTypographyFontFixture());
  console.log(`Baked typography font fixture into ${output}`);
}
