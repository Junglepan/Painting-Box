import type { ExportConflictStrategy } from "@/lib/export/paths";

export type ExifData = {
  camera: { make: string; model: string };
  lens: string;
  iso: number;
  aperture: number;
  shutterSpeed: string;
  focalLength: number;
  takenAt: string;
  gps?: { lat: number; lng: number };
};

export function exifHasContent(exif: ExifData | undefined): boolean {
  if (!exif) return false;
  const camera = [exif.camera.make, exif.camera.model].filter(Boolean).join(" ").trim();
  return Boolean(
    camera || exif.lens || exif.focalLength || exif.aperture ||
    exif.shutterSpeed || exif.iso || exif.takenAt || exif.gps,
  );
}

export const EMPTY_EXIF: ExifData = {
  camera: { make: "", model: "" },
  lens: "",
  iso: 0,
  aperture: 0,
  shutterSpeed: "",
  focalLength: 0,
  takenAt: "",
};

export type PhotoExifStatus = "idle" | "loading" | "ready" | "error";
export type PhotoPreviewStatus = "idle" | "loading" | "ready" | "error";

export type Photo = {
  id: string;
  path: string;
  thumbnailDataUrl?: string;
  width?: number;
  height?: number;
  previewStatus: PhotoPreviewStatus;
  previewError?: string;
  exif?: ExifData;
  exifStatus: PhotoExifStatus;
  exifError?: string;
};

/**
 * Effective watermark visibility: global switch AND photo has EXIF content.
 * No EXIF → no watermark bar regardless of the global toggle (nothing to show).
 */
export function effectiveShowWatermark(
  photo: Pick<Photo, "exif">,
  globalShowWatermark: boolean,
): boolean {
  return globalShowWatermark && exifHasContent(photo.exif);
}

export type ImportedPhoto = {
  id: string;
  path: string;
};

export type PhotoPreviewData = {
  thumbnailDataUrl: string;
  width: number;
  height: number;
};

export type PhotoImportError = {
  path: string;
  message: string;
};

export type LoadPhotosResponse = {
  photos: ImportedPhoto[];
  errors: PhotoImportError[];
};

export type TemplateKind =
  | "classic-bottom"
  | "minimal-corner"
  | "magazine"
  | "cinematic"
  | "cinema-scope"
  | "film-strip"
  | "xiaomi-leica"
  | "photo-album"
  | "crop-marks"
  | "fujifilm-classic"
  | "hasselblad"
  | "darkroom-proof"
  | "contact-sheet";

export type DateFormat =
  | "YYYY-MM-DD"
  | "YYYY/MM/DD"
  | "YYYY.MM.DD"
  | "DD MMM YYYY"
  | "MMM DD, YYYY";

export const DATE_FORMATS: DateFormat[] = [
  "YYYY-MM-DD",
  "YYYY/MM/DD",
  "YYYY.MM.DD",
  "DD MMM YYYY",
  "MMM DD, YYYY",
];

export const CUSTOM_LINES_MAX = 2;
export const CUSTOM_LINE_MAX_LENGTH = 32;

export type TemplateConfig = {
  showWatermark: boolean;
  showLogo: boolean;
  showCamera: boolean;
  showLens: boolean;
  showParams: boolean;
  showDate: boolean;
  dateFormat: DateFormat;
  customLines: string[];
  watermarkTemplate?: string[];
};

export type CropRatio =
  | "original"
  | "2.35:1"
  | "16:9"
  | "4:3"
  | "3:2"
  | "1:1";

// All ratios are in landscape-first (w:h, w >= h) form.
// canvasOrientation controls whether to flip to portrait.
export type CanvasRatio =
  | "1:1"
  | "4:3"
  | "3:2"
  | "5:4"
  | "16:10"
  | "16:9"
  | "21:9"
  | "2.35:1";
export type CanvasOrientation = "landscape" | "portrait" | "auto";
export type FrameBackground = "white" | "black" | "blur" | "custom";
export type PhotoBorderStyle = "none" | "solid" | "dashed";
export type LogoColor = "original" | "black" | "white";
export type LogoVariant = string;
export type WatermarkFontFamily =
  | "inter"
  | "noto-sans-sc"
  | "pingfang-sc"
  | "arial"
  | "playfair-display"
  | "bebas-neue";

export type FrameParams = {
  // Layout
  innerRadius: number;
  infoBarHeight: number;
  mainImageWidthRatio: number;
  minTopBottomMargin: number;

  // Background
  background: FrameBackground;
  bgColor: string;
  blurRadius: number;

  // Shadow
  shadow: boolean;
  shadowBlur: number;
  shadowOffsetY: number;
  shadowOpacity: number;

  // Photo
  photoScale: number;
  photoBorder: number;
  photoBorderStyle: PhotoBorderStyle;
  photoBorderColor: string;

  // Typography
  fontFamily: WatermarkFontFamily;
  fontSize: number;
  textColor: string;
  autoTextContrast: boolean;

  // Logo
  logoKey: string;
  logoVariant: LogoVariant;
  logoSize: number;
  logoColor: LogoColor;
  logoGap: number;

  // Divider
  dividerShow: boolean;
  dividerColor: string;

  // Canvas ratio & orientation
  canvasRatio: CanvasRatio;
  canvasOrientation: CanvasOrientation;

  // Photo crop (applied before canvas placement)
  cropRatio: CropRatio;
  cropPosition: number;

};

export type Preset = {
  id: string;
  name: string;
  kind: TemplateKind;
  frameParams: FrameParams;
  config: TemplateConfig;
  createdAt: string;
};

export const PRESET_NAME_MAX = 12;

export type ExportJob = {
  id: string;
  photoId: string;
  status: "queued" | "running" | "done" | "skipped" | "error";
  progress: number;
  outputPath?: string;
  error?: string;
};

export type ExportSinglePhotoRequest = {
  photoPath: string;
  outputPath: string;
  protectedSourcePaths?: string[];
  conflictStrategy?: ExportConflictStrategy;
  templateKind: TemplateKind;
  frameParams: FrameParams;
  exif?: ExifData;
  config: TemplateConfig;
  exportQuality: number;
  /** SVG template (with __FUJI_PHOTO__ placeholder) for SVG-path export. */
  svgTemplate?: string;
};

export type ExportSinglePhotoResult = {
  outputPath?: string;
  skipped?: boolean;
};
