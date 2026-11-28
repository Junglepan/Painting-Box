import { normalizeModel } from "@/lib/exif/brand";
import type { ExifData, FrameParams, TemplateConfig, TemplateKind, WatermarkFontFamily } from "@/stores/types";
import {
  buildPreviewLines,
  buildPreviewRenderPlan,
  buildRenderableLines,
  cleanDisplayText,
  resolveReadableTextAndDivider,
} from "../classic-bottom";
import { WATERMARK_LAYOUT_SPEC } from "../layout-spec";
import { cropPhoto, fitPhoto, getCanvasRatio, paramsLine } from "../renderer-utils";
import { applySvgMainImageRatio, applySvgWidthRatio, isPortraitPhoto, shouldStackMetadata, SVG_PHOTO_PLACEHOLDER, svgContainedImage, svgCroppedImage, svgFontFamily, svgImage, xmlEscape, type SvgLogoAsset, type SvgRect } from "./shared";
import { fitSvgText, measureSvgText, svgTextContent } from "./text-layout";

type SvgArgs = {
  photoW: number;
  photoH: number;
  exif: ExifData;
  frameParams: FrameParams;
  config: TemplateConfig;
  photoHref?: string;
  canvasBaseWidth?: number;
  logo?: SvgLogoAsset | null;
};

export function buildClassicBottomSvg(args: SvgArgs) {
  const g = base(args, args.frameParams.bgColor || "#ffffff");
  const watermarkActive = args.config.showWatermark ?? true;
  const logo = watermarkActive && args.config.showLogo ? args.logo : null;
  const renderLines = watermarkActive
    ? buildRenderableLines(buildPreviewLines(args.exif, args.config), Boolean(logo))
    : [];
  const primaryFontSize = Math.max(
    WATERMARK_LAYOUT_SPEC.baseMinPrimaryFontSize * g.scale,
    args.frameParams.fontSize * WATERMARK_LAYOUT_SPEC.primaryFontScale * g.scale,
  );
  const secondaryFontSize = Math.max(
    WATERMARK_LAYOUT_SPEC.baseMinSecondaryFontSize * g.scale,
    args.frameParams.fontSize * WATERMARK_LAYOUT_SPEC.secondaryFontScale * g.scale,
  );
  const extraLineGap = WATERMARK_LAYOUT_SPEC.baseLineGapPx * g.scale;
  const logoH = logo ? inlineLogoHeight(args, g.scale, primaryFontSize) : 0;
  const firstRowHeight = Math.max(primaryFontSize, logoH);
  const totalTextHeight = renderLines.reduce(
    (sum, _line, index) =>
      sum + (index === 0 ? firstRowHeight : secondaryFontSize) + (index === 0 ? 0 : extraLineGap),
    0,
  );
  const plan = buildPreviewRenderPlan({
    photoWidth: g.effectiveW,
    photoHeight: g.effectiveH,
    frameParams: args.frameParams,
    templateKind: "classic-bottom",
    totalTextHeight,
    logoOnlyWatermark: false,
    showWatermark: watermarkActive,
    baseWidth: g.canvasW,
  });
  const lines = root(g);
  lines.push(backgroundElements(args, g));
  lines.push(photoElement(args, g, plan.imageX, plan.imageY, plan.photoW, plan.photoH));
  if (watermarkActive) {
    const readable = resolveReadableTextAndDivider({
      autoTextContrast: args.frameParams.autoTextContrast,
      averageLuminance: backgroundLuminance(args.frameParams),
      fallbackTextColor: args.frameParams.textColor,
      fallbackDividerColor: args.frameParams.dividerColor,
    });
    const centerX = g.canvasW / 2;
    let cursorY = plan.blockTop;
    renderLines.forEach((line, index) => {
      if (index > 0) cursorY += extraLineGap;
      const fontSize = index === 0 ? primaryFontSize : secondaryFontSize;
      const rowHeight = index === 0 ? firstRowHeight : fontSize;
      const baselineY = cursorY + rowHeight;
      if (index === 0 && logo) {
        const logoW = logoH * logo.aspectRatio;
        const logoGap = line ? args.frameParams.logoGap * g.scale : 0;
        const fitted = fitLine(args, g, line, fontSize, "700", g.canvasW - 48 * g.scale - logoW - logoGap);
        const groupW = logoW + logoGap + fitted.width;
        const startX = centerX - groupW / 2;
        lines.push(svgContainedImage(logo.href, startX, baselineY - logoH, logoW, logoH));
        if (line) lines.push(text(args.frameParams.fontFamily, startX + logoW + logoGap, baselineY, fitted.text, fitted.fontSize, "700", readable.textColor, "start", undefined, fitted.textLength));
      } else {
        lines.push(fittedText(args, g, centerX, baselineY, line, fontSize, "700", readable.textColor, g.canvasW - 48 * g.scale, "middle"));
      }
      cursorY += rowHeight;
    });
  }
  return closeTemplate(lines);
}

export function buildMinimalCornerSvg(args: SvgArgs) {
  const g = base(args, "#ffffff");
  const margin = Math.max(g.canvasW * 0.04, g.canvasW * (args.frameParams.minTopBottomMargin / 100));
  const label = brandLine(args.exif, args.config) || (args.config.showParams ? paramsLine(args.exif, "  /  ") : "");
  const size = Math.max(9 * g.scale, args.frameParams.fontSize * g.scale);
  const logoH = args.logo && args.config.showLogo ? minimalCornerLogoHeight(args, g.scale) : 0;
  const watermarkContentH = Math.max(logoH, label ? size : 0);
  const watermarkH = g.watermarkActive && watermarkContentH > 0
    ? Math.max(36 * g.scale, watermarkContentH + 24 * g.scale)
    : 0;
  const area = {
    x: margin,
    y: margin,
    w: g.canvasW - margin * 2,
    h: Math.max(1, g.canvasH - margin * 2 - watermarkH),
  };
  const placed = fitPhoto(tunablePhotoArea(args, area), g.effectiveW, g.effectiveH);
  const lines = root(g);
  lines.push(`<rect width="${g.canvasW}" height="${g.canvasH}" fill="#ffffff"/>`, photoElement(args, g, placed.x, placed.y, placed.w, placed.h));
  if (g.watermarkActive && watermarkContentH > 0) {
    const rightInset = Math.min(16 * g.scale, placed.w * 0.04);
    const right = placed.x + placed.w - rightInset;
    const watermarkTop = Math.min(
      g.canvasH - margin - watermarkContentH,
      Math.max(placed.y + placed.h, placed.y + placed.h + Math.max(14 * g.scale, watermarkH * 0.32)),
    );
    if (args.logo && args.config.showLogo) {
      const logoW = logoH * args.logo.aspectRatio;
      lines.push(svgContainedImage(args.logo.href, right - logoW, watermarkTop, logoW, logoH));
    } else if (label) {
      const readable = resolveReadableTextAndDivider({
        autoTextContrast: args.frameParams.autoTextContrast,
        averageLuminance: 255,
        fallbackTextColor: args.frameParams.textColor,
        fallbackDividerColor: args.frameParams.dividerColor,
      });
      lines.push(fittedText(args, g, right, watermarkTop + size, label, size, "600", readable.textColor, Math.max(0, right - placed.x), "end"));
    }
  }
  return closeTemplate(lines);
}

export function buildCinematicSvg(args: SvgArgs) {
  const g = base(args, "#000000");
  const topBarH = g.canvasH * 0.09;
  const bottomBarH = g.watermarkActive ? scaledBarH(args, g, g.canvasH * 0.14) : topBarH;
  const placed = fitPhoto(tunablePhotoArea(args, { x: 0, y: topBarH, w: g.canvasW, h: g.canvasH - topBarH - bottomBarH }), g.effectiveW, g.effectiveH);
  const lines = root(g);
  lines.push(`<rect width="${g.canvasW}" height="${g.canvasH}" fill="#000000"/>`, photoElement(args, g, placed.x, placed.y, placed.w, placed.h));
  if (g.watermarkActive) {
    const size = Math.max(11 * g.scale, args.frameParams.fontSize * g.scale);
    const y = g.canvasH - bottomBarH / 2;
    cinemaMetadata(lines, args, g, y, size);
  }
  return closeTemplate(lines);
}

export function buildCinemaScopeSvg(args: SvgArgs) {
  const g = base(args, "#000000");
  const size = Math.max(11 * g.scale, args.frameParams.fontSize * g.scale);
  const logoH = args.logo && args.config.showLogo ? logoHeight(args, g.scale, size) : 0;
  const contentH = Math.max(size, logoH);
  const minimumBarH = Math.max(scaledBarH(args, g, g.canvasH * 0.10), contentH + 16 * g.scale);
  // Keep the existing watermark center while reserving room for its top edge.
  const reservedBarH = g.watermarkActive ? (minimumBarH + contentH) / 2 + 8 * g.scale : 0;
  const placed = fitPhoto(tunablePhotoArea(args, { x: 0, y: reservedBarH, w: g.canvasW, h: Math.max(1, g.canvasH - reservedBarH * 2) }), g.effectiveW, g.effectiveH);
  const bottomBarH = g.watermarkActive ? Math.max(minimumBarH, g.canvasH - placed.y - placed.h) : 0;
  const lines = root(g);
  lines.push(`<rect width="${g.canvasW}" height="${g.canvasH}" fill="#000000"/>`, photoElement(args, g, placed.x, placed.y, placed.w, placed.h));
  if (g.watermarkActive && bottomBarH > 0) {
    const y = g.canvasH - bottomBarH / 2;
    cinemaMetadata(lines, args, g, y, size);
  }
  return closeTemplate(lines);
}

export function buildCropMarksSvg(args: SvgArgs) {
  const g = base(args, "#ffffff");
  const margin = Math.max(g.canvasW * 0.06, g.canvasW * (args.frameParams.minTopBottomMargin / 100));
  const placed = fitPhoto(tunablePhotoArea(args, { x: margin, y: margin, w: g.canvasW - margin * 2, h: g.canvasH - margin * 2 }), g.effectiveW, g.effectiveH);
  const lines = root(g);
  lines.push(`<rect width="${g.canvasW}" height="${g.canvasH}" fill="#ffffff"/>`, photoElement(args, g, placed.x, placed.y, placed.w, placed.h));
  if (g.watermarkActive) {
    cropMarks(lines, placed.x, placed.y, placed.w, placed.h, g.scale);
    const stripY = placed.y + placed.h + 40 * g.scale;
    const label = cameraLabel(args.exif, args.config) || (args.config.showLens ? cleanDisplayText(args.exif.lens) : "");
    const params = args.config.showParams ? paramsLine(args.exif, "  ·  ") : "";
    const size = Math.max(10 * g.scale, (args.frameParams.fontSize - 1) * g.scale);
    const labelW = lineWidth(args, label, size, "400"), paramsW = lineWidth(args, params, size, "400");
    const stripW = Math.min(g.canvasW - margin * 2, Math.max(placed.w, 118 * g.scale + labelW + paramsW + 16 * g.scale));
    const stripX = placed.x - (stripW - placed.w) / 2;
    ["#00b0f0", "#e83e8c", "#ffe600", "#0a0a0a"].forEach((c, i) => lines.push(`<rect x="${stripX + i * 27 * g.scale}" y="${stripY}" width="${24 * g.scale}" height="${24 * g.scale}" fill="${c}"/>`));
    const widths = columnWidths(stripW - 118 * g.scale, labelW, paramsW, 16 * g.scale);
    if (label) lines.push(fittedText(args, g, stripX + 118 * g.scale, stripY + 12 * g.scale, label, size, "400", "#404040", widths.left, "start", "middle"));
    if (params) lines.push(fittedText(args, g, stripX + stripW, stripY + 12 * g.scale, params, size, "400", "#404040", widths.right, "end", "middle"));
  }
  return closeTemplate(lines);
}

export function buildContactSheetSvg(args: SvgArgs) {
  const g = base(args, "#0a0a0a");
  const perfH = Math.max(12 * g.scale, g.canvasH * 0.026);
  const side = g.canvasW * 0.04;
  const captionH = g.watermarkActive ? Math.max(args.frameParams.infoBarHeight * g.scale * 0.45, 34 * g.scale, g.canvasH * 0.045) : g.canvasH * 0.025;
  const placed = fitPhoto(widthTunablePhotoArea(args, { x: side, y: perfH + g.canvasH * 0.018, w: g.canvasW - side * 2, h: g.canvasH - perfH * 2 - captionH - g.canvasH * 0.025 }), g.effectiveW, g.effectiveH);
  const lines = root(g);
  lines.push(`<rect width="${g.canvasW}" height="${g.canvasH}" fill="#0a0a0a"/>`, sprocketRow(0, 0, g.canvasW, perfH, g.scale), sprocketRow(0, g.canvasH - perfH, g.canvasW, perfH, g.scale));
  lines.push(`<rect x="${placed.x - 4 * g.scale}" y="${placed.y - 4 * g.scale}" width="${placed.w + 8 * g.scale}" height="${placed.h + 8 * g.scale}" fill="#ffffff"/>`, photoElement(args, g, placed.x, placed.y, placed.w, placed.h));
  if (g.watermarkActive) {
    const captionTop = placed.y + placed.h + g.canvasH * 0.025;
    const size = Math.max(11 * g.scale, args.frameParams.fontSize * 1.05 * g.scale);
    lines.push(text(args.frameParams.fontFamily, placed.x, captionTop + size, "→ FRAME 24A", size, "700", "#f5f5f5"));
  }
  return closeTemplate(lines);
}

export function buildPhotoAlbumSvg(args: SvgArgs) {
  const g = base(args, "#ede2cc");
  const margin = Math.max(g.canvasW * 0.025, g.canvasW * (args.frameParams.minTopBottomMargin / 100));
  const topMargin = Math.max(g.canvasH * 0.035, margin);
  const bottomMargin = Math.max(g.canvasH * 0.04, margin);
  const placed = fitPhoto(tunablePhotoArea(args, { x: margin, y: topMargin, w: g.canvasW - margin * 2, h: g.canvasH - topMargin - bottomMargin }), g.effectiveW, g.effectiveH);
  const lines = root(g);
  lines.push(`<rect width="${g.canvasW}" height="${g.canvasH}" fill="#ede2cc"/>`, `<rect x="${placed.x - 6 * g.scale}" y="${placed.y - 6 * g.scale}" width="${placed.w + 12 * g.scale}" height="${placed.h + 12 * g.scale}" fill="#fdfaf2"/>`, photoElement(args, g, placed.x, placed.y, placed.w, placed.h));
  cornerTriangles(lines, placed.x, placed.y, placed.w, placed.h, Math.max(28 * g.scale, Math.min(placed.w, placed.h) * 0.075));
  return closeTemplate(lines);
}

export function buildDarkroomProofSvg(args: SvgArgs) {
  const g = base(args, "#0d0d0d");
  const paperX = Math.max(g.canvasW * 0.03, g.canvasW * (args.frameParams.minTopBottomMargin / 100));
  const paperY = Math.max(g.canvasH * 0.025, g.canvasW * (args.frameParams.minTopBottomMargin / 100));
  const paperW = g.canvasW - paperX * 2;
  const paperH = g.canvasH - paperY * 2;
  const insetX = g.canvasW * 0.04;
  const insetTop = g.canvasH * 0.045;
  const proofReserve = g.watermarkActive ? scaledBarH(args, g, g.canvasH * 0.12) : g.canvasH * 0.035;
  const placed = fitPhoto(widthTunablePhotoArea(args, { x: paperX + insetX, y: paperY + insetTop, w: paperW - insetX * 2, h: paperH - insetTop - proofReserve }), g.effectiveW, g.effectiveH);
  const lines = root(g);
  lines.push(`<rect width="${g.canvasW}" height="${g.canvasH}" fill="#0d0d0d"/>`, `<rect x="${paperX}" y="${paperY}" width="${paperW}" height="${paperH}" fill="#f5efe1"/>`, photoElement(args, g, placed.x, placed.y, placed.w, placed.h));
  if (g.watermarkActive) {
    const stampSize = Math.max(22 * g.scale, g.canvasW * 0.038);
    const sx = placed.x, sy = placed.y + placed.h + g.canvasH * 0.055;
    lines.push(`<g transform="translate(${sx} ${sy}) rotate(-8)">`);
    lines.push(`<rect x="${-6 * g.scale}" y="${-stampSize * 0.95}" width="${stampSize * 4.1}" height="${stampSize * 1.25}" fill="none" stroke="#b22222" stroke-width="${2 * g.scale}"/>`);
    lines.push(text(args.frameParams.fontFamily, 0, 0, "PROOF", stampSize, "900", "#b22222"));
    lines.push(`</g>`);
  }
  return closeTemplate(lines);
}

export function buildGenericSvgForKind(kind: TemplateKind, args: SvgArgs): string | undefined {
  switch (kind) {
    case "classic-bottom": return buildClassicBottomSvg(args);
    case "magazine": return buildMagazineSvg(args);
    case "minimal-corner": return buildMinimalCornerSvg(args);
    case "cinematic": return buildCinematicSvg(args);
    case "cinema-scope": return buildCinemaScopeSvg(args);
    case "photo-album": return buildPhotoAlbumSvg(args);
    case "crop-marks": return buildCropMarksSvg(args);
    case "darkroom-proof": return buildDarkroomProofSvg(args);
    case "contact-sheet": return buildContactSheetSvg(args);
    default: return undefined;
  }
}

function buildMagazineSvg(args: SvgArgs) {
  return buildBottomBarSvg(args, "magazine");
}

function buildBottomBarSvg(args: SvgArgs, mode: "classic-bottom" | "magazine") {
  const bg = args.frameParams.bgColor || "#ffffff";
  const g = base(args, bg);
  const compact = mode === "magazine";
  const margin = compact
    ? Math.max(g.canvasW * 0.015, g.canvasW * (args.frameParams.minTopBottomMargin / 100))
    : Math.max(g.canvasW * 0.06, g.canvasW * (args.frameParams.minTopBottomMargin / 100));
  const topMargin = compact ? Math.max(g.canvasH * 0.02, margin * 0.7) : g.canvasH * 0.06;
  const bottomSafety = compact ? g.canvasH * 0.01 : g.canvasH * 0.1;
  const label = cameraLabel(args.exif, args.config);
  const params = args.config.showParams ? paramsLine(args.exif, "  /  ") : "";
  const size = Math.max(11 * g.scale, args.frameParams.fontSize * g.scale);
  const labelSize = compact ? size * 1.35 : size;
  const logo = args.logo && args.config.showLogo ? args.logo : null;
  const logoH = logo ? inlineLogoHeight(args, g.scale, labelSize) : 0;
  const baselineRatio = compact ? 0.55 : 0.35;
  let barH = g.watermarkActive
    ? Math.max(scaledBarH(args, g, compact ? g.canvasH * 0.07 : g.canvasH * 0.14), (Math.max(label ? labelSize : 0, logoH) + 8 * g.scale) / baselineRatio)
    : g.canvasH * 0.04;
  const placePhoto = () => {
    const area = { x: margin, y: topMargin, w: g.canvasW - margin * 2, h: Math.max(1, g.canvasH - topMargin - bottomSafety - barH) };
    return fitPhoto(compact ? widthTunablePhotoArea(args, area) : tunablePhotoArea(args, area), g.effectiveW, g.effectiveH);
  };
  let placed = placePhoto();
  const portraitPhotoLayout = isPortraitPhoto(args.photoW, args.photoH);
  const stackMetadata = compact && !portraitPhotoLayout && shouldStackMetadata(placed.w, g.canvasW);
  const rowAdvance = Math.max(size * 1.5, 18 * g.scale);
  if (g.watermarkActive && stackMetadata && params) {
    barH = Math.max(barH, (rowAdvance + size * 0.3 + 8 * g.scale) / (1 - baselineRatio));
    placed = placePhoto();
  }
  const lines = root(g);
  lines.push(`<rect width="${g.canvasW}" height="${g.canvasH}" fill="${backgroundFill(args.frameParams)}"/>`);
  lines.push(photoElement(args, g, placed.x, placed.y, placed.w, placed.h));
  if (g.watermarkActive) {
    const y = placed.y + placed.h + barH * baselineRatio;
    const watermarkX = portraitPhotoLayout ? Math.max(24 * g.scale, g.canvasW * 0.03) : placed.x;
    const right = portraitPhotoLayout ? g.canvasW - watermarkX : placed.x + placed.w;
    const logoW = logoH * (logo?.aspectRatio ?? 0);
    const labelX = watermarkX + logoW + (logo && label ? args.frameParams.logoGap * g.scale : 0);
    const widths = stackMetadata
      ? { left: right - labelX, right: right - watermarkX }
      : columnWidths(right - labelX, lineWidth(args, label, labelSize, "700"), lineWidth(args, params, size, "500"), 16 * g.scale);
    const fill = args.frameParams.textColor || "#1f2937";
    if (logo) lines.push(svgContainedImage(logo.href, watermarkX, y - logoH, logoW, logoH));
    if (label) lines.push(fittedText(args, g, labelX, y, label, labelSize, "700", fill, widths.left));
    if (params) {
      const paramsY = stackMetadata ? y + rowAdvance : y;
      lines.push(fittedText(args, g, stackMetadata ? watermarkX : right, paramsY, params, size, "500", fill, widths.right, stackMetadata ? "start" : "end"));
    }
  }
  return closeTemplate(lines);
}

function base(args: SvgArgs, bg: string) {
  const canvasW = Math.max(320, Math.round(args.canvasBaseWidth ?? 900));
  const crop = cropPhoto(args.photoW, args.photoH, args.frameParams.cropRatio ?? "original", args.frameParams.cropPosition ?? 50);
  const effectiveW = crop.sw;
  const effectiveH = crop.sh;
  return {
    bg,
    canvasW,
    canvasH: canvasW / getCanvasRatio(args.frameParams.canvasRatio, args.frameParams.canvasOrientation, effectiveW / effectiveH),
    scale: canvasW / 900,
    fontFamily: svgFontFamily(args.frameParams.fontFamily),
    photoHref: args.photoHref ?? SVG_PHOTO_PLACEHOLDER,
    watermarkActive: args.config.showWatermark ?? true,
    crop,
    effectiveW,
    effectiveH,
  };
}

function backgroundFill(frameParams: FrameParams) {
  if (frameParams.background === "black") return "#111827";
  if (frameParams.background === "custom") return frameParams.bgColor;
  return "#ffffff";
}

function backgroundLuminance(frameParams: FrameParams): number {
  if (frameParams.background === "blur") return 40;
  const hex = backgroundFill(frameParams).replace("#", "");
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function backgroundElements(args: SvgArgs, g: ReturnType<typeof base>): string {
  if (args.frameParams.background !== "blur") {
    return `<rect width="${g.canvasW}" height="${g.canvasH}" fill="${backgroundFill(args.frameParams)}"/>`;
  }
  const blur = Math.max(1, Math.round(args.frameParams.blurRadius * g.scale * 0.45));
  // Four sigma covers resvg's five-pass blur without allocating a 2×2 canvas.
  const padX = Math.min(g.canvasW / 2, blur * 4);
  const padY = Math.min(g.canvasH / 2, blur * 4);
  return [
    `<defs><filter id="pb-bg-blur" filterUnits="userSpaceOnUse" x="${-padX}" y="${-padY}" width="${g.canvasW + padX * 2}" height="${g.canvasH + padY * 2}"><feGaussianBlur stdDeviation="${blur}"/></filter></defs>`,
    `<image x="0" y="0" width="${g.canvasW}" height="${g.canvasH}" href="${xmlEscape(g.photoHref)}" xlink:href="${xmlEscape(g.photoHref)}" preserveAspectRatio="xMidYMid slice" filter="url(#pb-bg-blur)"/>`,
    `<rect width="${g.canvasW}" height="${g.canvasH}" fill="rgba(0,0,0,0.22)"/>`,
  ].join("\n");
}

function scaledBarH(args: SvgArgs, g: ReturnType<typeof base>, fallback: number) {
  return Math.max(args.frameParams.infoBarHeight * g.scale, fallback);
}

function tunablePhotoArea(args: SvgArgs, area: SvgRect) {
  return applySvgMainImageRatio(area, args.frameParams.mainImageWidthRatio);
}

function widthTunablePhotoArea(args: SvgArgs, area: SvgRect) {
  return applySvgWidthRatio(area, args.frameParams.mainImageWidthRatio);
}

function photoElement(args: SvgArgs, g: ReturnType<typeof base>, x: number, y: number, w: number, h: number) {
  const radius = Math.min(args.frameParams.innerRadius * g.scale, Math.min(w, h) / 8);
  const shadowDefs = photoShadowDefs(args, g, x, y, w, h);
  const isCropped = g.crop.sw !== args.photoW || g.crop.sh !== args.photoH;
  const imageTag = isCropped
    ? svgCroppedImage(g.photoHref, x, y, w, h, g.crop, args.photoW, args.photoH, "pb-crop-clip")
    : svgImage(g.photoHref, x, y, w, h);
  const clipped = radius > 0
    ? [
        `<defs><clipPath id="pb-photo-clip"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${radius}" ry="${radius}"/></clipPath></defs>`,
        `<g clip-path="url(#pb-photo-clip)">${imageTag}</g>`,
      ].join("\n")
    : imageTag;
  // Include shadow <defs> inline so photoElement is self-contained regardless
  // of which template calls it. Outer <g> wraps clip so shadow extends past clip boundary.
  const image = shadowDefs
    ? [shadowDefs, `<g filter="url(#pb-photo-shadow)">${clipped}</g>`].join("\n")
    : clipped;
  const border = args.frameParams.photoBorder;
  if (!border || args.frameParams.photoBorderStyle === "none") return image;
  const strokeWidth = Math.min(border * g.scale, Math.min(w, h) / 12);
  const dash = args.frameParams.photoBorderStyle === "dashed" ? ` stroke-dasharray="${strokeWidth * 3} ${strokeWidth * 2}"` : "";
  return [
    image,
    `<rect x="${x + strokeWidth / 2}" y="${y + strokeWidth / 2}" width="${Math.max(0, w - strokeWidth)}" height="${Math.max(0, h - strokeWidth)}" rx="${radius}" ry="${radius}" fill="none" stroke="${xmlEscape(args.frameParams.photoBorderColor || "#ffffff")}" stroke-width="${strokeWidth}"${dash}/>`,
  ].join("\n");
}

function photoShadowDefs(args: SvgArgs, g: ReturnType<typeof base>, x: number, y: number, w: number, h: number): string {
  if (!args.frameParams.shadow) return "";
  const blur = Math.max(0, args.frameParams.shadowBlur * g.scale);
  const offsetY = h * (args.frameParams.shadowOffsetY / 100);
  const opacity = Math.min(1, Math.max(0, args.frameParams.shadowOpacity / 100));
  if (blur <= 0 || opacity <= 0) return "";

  // Single feDropShadow — same approach yiyin uses (libvips/Sharp drop shadow).
  // Capped stdDeviation keeps resvg's Gaussian convolution bounded on 24MP+
  // canvases; visual effect is "lift photo off page" rather than precise depth.
  const std = Math.min(blur, 40);
  const dy = Math.min(offsetY, w * 0.05);
  const pad = std * 3 + Math.abs(dy);
  return [
    `<defs><filter id="pb-photo-shadow" x="${x - pad}" y="${y - pad}" width="${w + pad * 2}" height="${h + pad * 2}" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB">`,
    `<feDropShadow dx="0" dy="${dy}" stdDeviation="${std}" flood-color="#000000" flood-opacity="${opacity}"/>`,
    `</filter></defs>`,
  ].join("\n");
}

function logoHeight(args: SvgArgs, scale: number, fontSize: number) {
  return Math.max(12 * scale, Math.min(fontSize * 1.25, args.frameParams.logoSize * scale * 1.25));
}

function minimalCornerLogoHeight(args: SvgArgs, scale: number) {
  return Math.max(12 * scale, args.frameParams.logoSize * scale * 1.15);
}

function inlineLogoHeight(args: SvgArgs, scale: number, fontSize: number) {
  const logoFontScale = Math.max(0.5, fontSize / (WATERMARK_LAYOUT_SPEC.logoFontScaleBase * scale));
  return Math.max(12 * scale, args.frameParams.logoSize * WATERMARK_LAYOUT_SPEC.logoVisualScale * logoFontScale * scale);
}

function lineWidth(args: SvgArgs, value: string, size: number, weight: string) {
  return measureSvgText(value, { family: args.frameParams.fontFamily, fontSize: size, weight: Number(weight) }).width;
}

function fitLine(args: SvgArgs, g: ReturnType<typeof base>, value: string, size: number, weight: string, maxWidth: number) {
  return fitSvgText(value, { family: args.frameParams.fontFamily, fontSize: size, weight: Number(weight) }, Math.max(0, maxWidth), Math.min(size, 10 * g.scale));
}

function fittedText(args: SvgArgs, g: ReturnType<typeof base>, x: number, y: number, value: string, size: number, weight: string, fill: string, maxWidth: number, anchor: "start" | "middle" | "end" = "start", baseline?: "middle") {
  const fitted = fitLine(args, g, value, size, weight, maxWidth);
  return text(args.frameParams.fontFamily, x, y, fitted.text, fitted.fontSize, weight, fill, anchor, baseline, fitted.textLength);
}

function columnWidths(available: number, left: number, right: number, gap: number) {
  const contentW = Math.max(0, available - (left && right ? gap : 0));
  const rightW = Math.min(right, Math.max(contentW / 2, contentW - left));
  return { left: Math.max(0, contentW - rightW), right: rightW };
}

function cinemaMetadata(lines: string[], args: SvgArgs, g: ReturnType<typeof base>, y: number, size: number) {
  const left = brandLine(args.exif, args.config);
  const right = args.config.showParams ? paramsLine(args.exif, "  ·  ") : "";
  let leftX = 32 * g.scale;
  const rightX = g.canvasW - 32 * g.scale;
  if (args.logo && args.config.showLogo) {
    const logoH = logoHeight(args, g.scale, size);
    const logoW = logoH * args.logo.aspectRatio;
    lines.push(svgContainedImage(args.logo.href, leftX, y - logoH / 2, logoW, logoH));
    leftX += logoW + args.frameParams.logoGap * g.scale;
  }
  const widths = columnWidths(rightX - leftX, lineWidth(args, left, size, "600"), lineWidth(args, right, size, "400"), 16 * g.scale);
  const fill = args.frameParams.textColor || "#f5f5f5";
  if (left) lines.push(fittedText(args, g, leftX, y, left, size, "600", fill, widths.left, "start", "middle"));
  if (right) lines.push(fittedText(args, g, rightX, y, right, size, "400", fill, widths.right, "end", "middle"));
}

function root(g: ReturnType<typeof base>) {
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${g.canvasW}" height="${g.canvasH}" viewBox="0 0 ${g.canvasW} ${g.canvasH}">`,
    `<g font-family="${xmlEscape(g.fontFamily)}">`,
  ];
}

function closeTemplate(lines: string[]): string {
  lines.push("</g>");
  lines.push("</svg>");
  return lines.join("\n");
}

function text(family: WatermarkFontFamily, x: number, y: number, value: string, size: number, weight: string, fill: string, anchor: "start" | "middle" | "end" = "start", baseline?: "middle", textLength?: number) {
  const dominant = baseline ? ` dominant-baseline="${baseline}"` : "";
  const length = textLength === undefined ? "" : ` textLength="${textLength}" lengthAdjust="spacingAndGlyphs"`;
  const content = svgTextContent(value, { family, fontSize: size, weight: Number(weight) }, { x, anchor, textLength });
  return `<text x="${x}" y="${y}" text-anchor="${anchor}"${dominant} font-weight="${weight}" font-size="${size}" fill="${fill}"${length}>${content}</text>`;
}

function brandLine(exif: ExifData, config: TemplateConfig) {
  return [cameraLabel(exif, config), config.showLens ? cleanDisplayText(exif.lens) : ""].filter(Boolean).join("  ·  ");
}

function cameraLabel(exif: ExifData, config: TemplateConfig) {
  return config.showCamera ? normalizeModel(exif.camera.make, exif.camera.model) : "";
}

function cropMarks(lines: string[], x: number, y: number, w: number, h: number, scale: number) {
  const len = 24 * scale, gap = 8 * scale;
  const path = [
    `M ${x - gap - len} ${y - gap} H ${x - gap} V ${y - gap - len}`,
    `M ${x + w + gap + len} ${y - gap} H ${x + w + gap} V ${y - gap - len}`,
    `M ${x - gap - len} ${y + h + gap} H ${x - gap} V ${y + h + gap + len}`,
    `M ${x + w + gap + len} ${y + h + gap} H ${x + w + gap} V ${y + h + gap + len}`,
  ].join(" ");
  lines.push(`<path d="${path}" fill="none" stroke="#0a0a0a" stroke-width="${scale}"/>`);
}

function cornerTriangles(lines: string[], x: number, y: number, w: number, h: number, s: number) {
  lines.push(`<path d="M ${x} ${y} H ${x + s} V ${y} L ${x} ${y + s} Z" fill="#241c14"/>`);
  lines.push(`<path d="M ${x + w} ${y} H ${x + w - s} V ${y} L ${x + w} ${y + s} Z" fill="#241c14"/>`);
  lines.push(`<path d="M ${x} ${y + h} H ${x + s} V ${y + h} L ${x} ${y + h - s} Z" fill="#241c14"/>`);
  lines.push(`<path d="M ${x + w} ${y + h} H ${x + w - s} V ${y + h} L ${x + w} ${y + h - s} Z" fill="#241c14"/>`);
}

function sprocketRow(x: number, y: number, w: number, h: number, scale: number) {
  const holeH = h * 0.55, holeW = h * 0.85, gap = holeW * 1.1, total = holeW + gap, count = Math.floor(w / total);
  const offset = (w - count * total + gap) / 2;
  const rects: string[] = [];
  for (let i = 0; i < count; i += 1) rects.push(`<rect x="${x + offset + i * total}" y="${y + (h - holeH) / 2}" width="${holeW}" height="${holeH}" rx="${2 * scale}" ry="${2 * scale}" fill="#f5f5f5"/>`);
  return rects.join("\n");
}
