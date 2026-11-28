export type ExportFormat = "jpg" | "png" | "webp";
export type ExportConflictStrategy = "skip" | "overwrite" | "rename";

export type ExportPhotoRecord = {
  id: string;
  path: string;
};

export type ExportedRecord = {
  photoId: string;
  outputPath?: string;
};

function exportExtension(format: ExportFormat) {
  return format === "jpg" ? "jpg" : format;
}

export function defaultSingleExportPath(path: string, format: ExportFormat) {
  return `${stripExtension(path)}_painting_box.${exportExtension(format)}`;
}

export function buildBatchExportPath(
  outputDir: string,
  photoPath: string,
  format: ExportFormat,
  suffix = "_painting_box",
) {
  const normalizedDir = outputDir.replace(/[\\/]+$/, "");
  const name = basename(stripExtension(photoPath));
  return `${normalizedDir}/${name}${suffix}.${exportExtension(format)}`;
}

export function renamedExportPath(outputPath: string, number: number) {
  const base = stripExtension(outputPath);
  const ext = extension(outputPath);
  return `${base}_${number}${ext ? `.${ext}` : ""}`;
}

export function buildBatchExportPlan<TPhoto extends ExportPhotoRecord>({
  photos,
  exported,
  outputDir,
  format,
  conflictStrategy,
  protectedSourcePaths = [],
}: {
  photos: TPhoto[];
  exported: ExportedRecord[];
  outputDir: string;
  format: ExportFormat;
  conflictStrategy: ExportConflictStrategy;
  protectedSourcePaths?: string[];
}) {
  const exportedIds = new Set(exported.map((record) => record.photoId));
  const reservedPaths = [...protectedSourcePaths, ...photos.map((photo) => photo.path)];

  return photos.map((photo) => {
    const alreadyExported = exportedIds.has(photo.id);
    const baseOutputPath = buildBatchExportPath(outputDir, photo.path, format);
    const occupiedPaths = [
      ...reservedPaths,
      ...exported.flatMap((record) =>
        record.outputPath && !(conflictStrategy !== "rename" && record.photoId === photo.id)
          ? [record.outputPath]
          : [],
      ),
    ];
    if (alreadyExported && conflictStrategy === "rename") occupiedPaths.push(baseOutputPath);
    const outputPath = availableExportPath(baseOutputPath, occupiedPaths);
    reservedPaths.push(outputPath);

    return { photo, outputPath };
  });
}

export function availableExportPath(basePath: string, occupiedPaths: Iterable<string>): string {
  // Reserve case-insensitively for the default macOS and Windows filesystems.
  const pathKey = (path: string) => path.replace(/\\/g, "/").toLowerCase();
  const occupied = new Set(Array.from(occupiedPaths, pathKey));
  let candidate = basePath;
  let suffix = 0;
  while (occupied.has(pathKey(candidate))) {
    candidate = renamedExportPath(basePath, ++suffix);
  }
  return candidate;
}

function stripExtension(path: string) {
  return path.replace(/\.[^/.]+$/, "");
}

function extension(path: string) {
  const match = path.match(/\.([^/.]+)$/);
  return match?.[1] ?? "";
}

function basename(path: string) {
  return path.split(/[\\/]/).pop() ?? path;
}
