import { buildBatchExportPlan, type ExportConflictStrategy, type ExportFormat } from "@/lib/export/paths";
import type { ExportJob, FrameParams, Photo, TemplateConfig, TemplateKind } from "@/stores/types";

export type PhotoExportSettings = {
  config: TemplateConfig;
  frameParams: FrameParams;
  kind: TemplateKind;
  quality: number;
  format: ExportFormat;
  conflictStrategy: ExportConflictStrategy;
};
export type PhotoExportOptions = PhotoExportSettings & { outputDir: string | null };
export type PlannedPhotoExport = {
  photo: Photo;
  outputPath: string;
  settings: PhotoExportSettings;
  protectedSourcePaths: string[];
};
type BatchPlanningDependencies = {
  getPhotos: () => Photo[];
  getJobs: () => ExportJob[];
  chooseDirectory: () => Promise<string | null>;
};

export function snapshotExportSettings(settings: PhotoExportSettings): PhotoExportSettings {
  return {
    ...settings,
    config: {
      ...settings.config,
      customLines: [...settings.config.customLines],
      watermarkTemplate: settings.config.watermarkTemplate ? [...settings.config.watermarkTemplate] : undefined,
    },
    frameParams: { ...settings.frameParams },
  };
}

export async function prepareBatchPhotoExport(
  targets: Photo[],
  options: PhotoExportOptions,
  deps: BatchPlanningDependencies,
): Promise<{ outputDir: string; items: PlannedPhotoExport[] } | null> {
  const initialPhotos = deps.getPhotos();
  const initialById = new Map(initialPhotos.map((photo) => [photo.id, photo]));
  const targetPaths = new Map(targets.flatMap((photo) =>
    initialById.get(photo.id)?.path === photo.path ? [[photo.id, photo.path] as const] : [],
  ));
  if (targetPaths.size === 0) return null;
  const settings = snapshotExportSettings(options);
  const initialSourcePaths = initialPhotos.map((photo) => photo.path);
  const outputDir = options.outputDir ?? await deps.chooseDirectory();
  if (!outputDir) return null;
  const currentPhotos = deps.getPhotos();
  const currentById = new Map(currentPhotos.map((photo) => [photo.id, photo]));
  const photos = [...targetPaths].flatMap(([id, path]) => {
    const photo = currentById.get(id);
    return photo?.path === path ? [photo] : [];
  });
  if (photos.length === 0) return null;
  const protectedSourcePaths = [...new Set([...initialSourcePaths, ...currentPhotos.map((photo) => photo.path)])];
  const plan = buildBatchExportPlan({
    photos,
    protectedSourcePaths,
    exported: deps.getJobs().filter((job) => job.status === "done")
      .map((job) => ({ photoId: job.photoId, outputPath: job.outputPath })),
    outputDir,
    format: settings.format,
    conflictStrategy: settings.conflictStrategy,
  });
  return { outputDir, items: plan.map((item) => ({ ...item, settings, protectedSourcePaths })) };
}
