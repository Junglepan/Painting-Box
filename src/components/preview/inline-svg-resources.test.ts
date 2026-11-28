import { describe, expect, test } from "bun:test";
import { svgFontFamily } from "@/lib/watermark/svg/shared";
import { scopeSvgIds } from "./inline-svg-resources";

describe("inline SVG resources", () => {
  test("isolates clip, filter and local href references between simultaneous frames", () => {
    const svg = '<svg><defs><clipPath id="clip"><rect/></clipPath><filter id="shadow"/></defs><g clip-path="url(#clip)" style="filter:url(#shadow)"><use href="#clip" xlink:href="#clip"/></g></svg>';
    const first = scopeSvgIds(svg, "frame-1");
    const next = scopeSvgIds(svg, "frame-2");
    expect(first).toContain('id="frame-1-clip"');
    expect(first).toContain('clip-path="url(#frame-1-clip)"');
    expect(first).toContain('style="filter:url(#frame-1-shadow)"');
    expect(first).toContain('href="#frame-1-clip" xlink:href="#frame-1-clip"');
    expect(next).toContain('id="frame-2-clip"');
    expect(next).not.toContain("frame-1");
    expect(first).not.toContain('url(#clip)');
  });

  test("preserves colors, text and embedded image documents when scoping local IDs", () => {
    const svg = '<svg><defs><filter id="filter"/></defs><text fill="#filter">#filter url(#filter)</text><image href="data:image/svg+xml,%3Cfilter%20id%3D%22filter%22%2F%3E"/><rect fill="url(#unknown)"/></svg>';
    const scoped = scopeSvgIds(svg, "frame");
    expect(scoped).toContain('<filter id="frame-filter"/>');
    expect(scoped).toContain('<text fill="#filter">#filter url(#filter)</text>');
    expect(scoped).toContain('href="data:image/svg+xml,%3Cfilter%20id%3D%22filter%22%2F%3E"');
    expect(scoped).toContain('fill="url(#unknown)"');
  });

  test("every Latin font stack supplies the bundled Chinese fallback", () => {
    expect(svgFontFamily("inter")).toBe("Inter, Noto Sans SC Thin, sans-serif");
    expect(svgFontFamily("playfair-display")).toBe("Playfair Display, Inter, Noto Sans SC Thin, serif");
    expect(svgFontFamily("bebas-neue")).toBe("Bebas Neue, Inter, Noto Sans SC Thin, sans-serif");
  });

  test("keeps the existing compatible aliases and Chinese first choice", () => {
    expect(svgFontFamily("arial")).toBe(svgFontFamily("inter"));
    expect(svgFontFamily("pingfang-sc")).toBe(svgFontFamily("noto-sans-sc"));
    expect(svgFontFamily("noto-sans-sc")).toBe("Noto Sans SC Thin, Inter, sans-serif");
  });
});
