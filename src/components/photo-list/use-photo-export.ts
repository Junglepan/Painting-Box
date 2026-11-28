import { useEffect, useMemo, useRef, useState } from "react";
import { open, save } from "@tauri-apps/plugin-dialog";
import { usePhotoStore } from "@/stores/photo-store";
import { useExportStore } from "@/stores/export-store";
import { useTemplateStore } from "@/stores/template-store";
import { EMPTY_EXIF, effectiveShowWatermark, type Photo } from "@/stores/types";
import { exportBatchPhotos, onExportProgress } from "@/lib/tauri/photos";
import { getLogoSvg } from "@/lib/tauri/logo";
import {
  availableExportPath, buildBatchExportPath, defaultSingleExportPath,
  type ExportConflictStrategy, type ExportFormat,
} from "@/lib/export/paths";
import { preparePhotoForExport } from "@/lib/export/prepare";
import { exportErrorMessage, runExportBatch } from "@/lib/export/runner";
import { resolvePreviewLogoSelection } from "@/lib/watermark/classic-bottom";
import { svgAspectRatio, svgDataUrl } from "@/lib/watermark/svg/shared";
import { buildWatermarkSvgTemplate } from "@/lib/watermark/svg/templates";
import { prepareBatchPhotoExport, snapshotExportSettings, type PlannedPhotoExport } from "./photo-export-plan";

type PendingItem = PlannedPhotoExport & { jobId: string };
const jobIsActive = (job: { status: string }) => job.status === "queued" || job.status === "running";

export function usePhotoExport() {
  const jobs = useExportStore((s) => s.jobs);
  const defaultOutputDir = useExportStore((s) => s.defaultOutputDir);
  const [format, setFormat] = useState<ExportFormat>("jpg");
  const [quality, setQuality] = useState(92);
  const [conflictStrategy, setConflictStrategy] = useState<ExportConflictStrategy>("skip");
  const [exportError, setExportError] = useState<string | null>(null);
  const [choosingIds, setChoosingIds] = useState<ReadonlySet<string>>(new Set());
  const [browsingDirectory, setBrowsingDirectory] = useState(false);
  const choosingPathRef = useRef(new Set<string>());
  const startingBatchRef = useRef(false);
  const browsingRef = useRef(false);
  const pendingRef = useRef<Map<string, PendingItem>>(new Map());
  const flushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flushRef = useRef<(() => Promise<void>) | undefined>(undefined);
  const runningCountRef = useRef(0);

  const busyPhotoIds = useMemo(() => new Set([
    ...choosingIds,
    ...jobs.filter(jobIsActive).map((job) => job.photoId),
  ]), [choosingIds, jobs]);

  const setChoosing = (ids: string[], choosing: boolean) => {
    for (const id of ids) {
      if (choosing) choosingPathRef.current.add(id);
      else choosingPathRef.current.delete(id);
    }
    setChoosingIds(new Set(choosingPathRef.current));
  };

  const currentSettings = (strategy = conflictStrategy) => {
    const { config, frameParams, currentKind } = useTemplateStore.getState();
    return snapshotExportSettings({ config, frameParams, kind: currentKind, quality, format, conflictStrategy: strategy });
  };

  const enqueueItems = (items: PendingItem[]) => useExportStore.getState().enqueue(items.map((item) => ({
    id: item.jobId, photoId: item.photo.id, status: "queued", progress: 0, outputPath: item.outputPath,
  })));

  const runQueuedExports = async (items: PendingItem[]) => {
    if (items.length === 0) return;
    runningCountRef.current++;
    useExportStore.getState().setRunning(true);
    try {
      await runExportBatch(items.map((item) => ({
        jobId: item.jobId,
        prepare: async () => {
          const currentPhoto = usePhotoStore.getState().photos.find((photo) => photo.id === item.photo.id);
          const photo = await preparePhotoForExport(currentPhoto ?? item.photo);
          const { config: snapshotConfig, frameParams, kind, quality: exportQuality } = item.settings;
          const config = { ...snapshotConfig, showWatermark: effectiveShowWatermark(photo, snapshotConfig.showWatermark) };
          const selection = resolvePreviewLogoSelection(photo.exif ?? EMPTY_EXIF, frameParams, config);
          const logoSvg = selection ? await getLogoSvg(selection.key, selection.variant) : null;
          const logo = logoSvg ? { href: svgDataUrl(logoSvg), aspectRatio: svgAspectRatio(logoSvg) } : null;
          return {
            photoPath: photo.path,
            outputPath: item.outputPath,
            conflictStrategy: item.settings.conflictStrategy,
            protectedSourcePaths: [...new Set([
              ...item.protectedSourcePaths, ...usePhotoStore.getState().photos.map((source) => source.path),
            ])],
            templateKind: kind,
            frameParams,
            exif: photo.exif,
            config,
            exportQuality,
            svgTemplate: buildWatermarkSvgTemplate(photo, kind, frameParams, config, undefined, undefined, logo),
          };
        },
      })), {
        listen: onExportProgress, exportBatch: exportBatchPhotos,
        updateJob: (id, patch) => useExportStore.getState().updateJob(id, patch),
      });
    } catch (error) {
      const message = exportErrorMessage(error);
      setExportError(message);
      const pendingIds = new Set(items.map((item) => item.jobId));
      const store = useExportStore.getState();
      for (const job of store.jobs) {
        if (pendingIds.has(job.id) && jobIsActive(job)) store.updateJob(job.id, { status: "error", error: message, progress: 0 });
      }
    } finally {
      runningCountRef.current = Math.max(0, runningCountRef.current - 1);
      if (runningCountRef.current === 0) useExportStore.getState().setRunning(false);
    }
  };

  const flushPendingExports = async () => {
    if (flushTimerRef.current) clearTimeout(flushTimerRef.current);
    flushTimerRef.current = null;
    const items = [...pendingRef.current.values()];
    pendingRef.current.clear();
    await runQueuedExports(items);
  };
  flushRef.current = flushPendingExports;

  useEffect(() => () => {
    if (pendingRef.current.size > 0) void flushRef.current?.();
  }, []);

  const exportPhoto = async (photo: Photo) => {
    const initialPhotos = usePhotoStore.getState().photos;
    if (!initialPhotos.some((source) => source.id === photo.id && source.path === photo.path) ||
      startingBatchRef.current || browsingRef.current || choosingPathRef.current.has(photo.id) ||
      useExportStore.getState().jobs.some((job) => job.photoId === photo.id && jobIsActive(job))) return;
    setChoosing([photo.id], true);
    setExportError(null);
    try {
      const outputDir = useExportStore.getState().defaultOutputDir;
      const item: PendingItem = {
        jobId: crypto.randomUUID(), photo, outputPath: "",
        settings: currentSettings(outputDir ? "rename" : "overwrite"),
        protectedSourcePaths: initialPhotos.map((source) => source.path),
      };
      if (outputDir) {
        const occupied = [
          ...useExportStore.getState().jobs.flatMap((job) => job.outputPath ? [job.outputPath] : []),
          ...item.protectedSourcePaths,
        ];
        item.outputPath = availableExportPath(buildBatchExportPath(outputDir, photo.path, item.settings.format), occupied);
        pendingRef.current.set(photo.id, item);
        enqueueItems([item]);
        if (flushTimerRef.current) clearTimeout(flushTimerRef.current);
        flushTimerRef.current = setTimeout(() => void flushRef.current?.(), 500);
        return;
      }
      const outputPath = await save({
        title: "导出照片", defaultPath: defaultSingleExportPath(photo.path, item.settings.format),
        filters: [{ name: item.settings.format.toUpperCase(), extensions: [item.settings.format] }],
      });
      if (!outputPath || !usePhotoStore.getState().photos.some((source) => source.id === photo.id && source.path === photo.path)) return;
      const activePaths = useExportStore.getState().jobs.flatMap((job) => jobIsActive(job) && job.outputPath ? [job.outputPath] : []);
      if (availableExportPath(outputPath, activePaths) !== outputPath) {
        throw new Error("该文件正在导出中，请选择其他文件名或等待当前导出完成");
      }
      item.outputPath = outputPath;
      enqueueItems([item]);
      void runQueuedExports([item]);
    } catch (error) {
      setExportError(exportErrorMessage(error));
    } finally {
      setChoosing([photo.id], false);
    }
  };

  const exportPhotos = async (targets: Photo[]): Promise<boolean> => {
    if (targets.length === 0 || startingBatchRef.current || browsingRef.current || choosingPathRef.current.size > 0 ||
      useExportStore.getState().jobs.some(jobIsActive)) return false;
    startingBatchRef.current = true;
    const targetIds = [...new Set(targets.map((photo) => photo.id))];
    setChoosing(targetIds, true);
    setExportError(null);
    try {
      const plan = await prepareBatchPhotoExport(targets, {
        ...currentSettings(), outputDir: useExportStore.getState().defaultOutputDir,
      }, {
        getPhotos: () => usePhotoStore.getState().photos,
        getJobs: () => useExportStore.getState().jobs,
        chooseDirectory: async () => {
          const picked = await open({ title: "选择导出目录", directory: true, multiple: false });
          return typeof picked === "string" ? picked : null;
        },
      });
      if (!plan) return false;
      useExportStore.getState().setDefaultOutputDir(plan.outputDir);
      const items = plan.items.map((item) => ({ ...item, jobId: crypto.randomUUID() }));
      enqueueItems(items);
      void runQueuedExports(items);
      return true;
    } catch (error) {
      setExportError(exportErrorMessage(error));
      return false;
    } finally {
      startingBatchRef.current = false;
      setChoosing(targetIds, false);
    }
  };

  const onBrowseDefaultDir = async () => {
    if (browsingRef.current || startingBatchRef.current || choosingPathRef.current.size > 0) return;
    browsingRef.current = true;
    setBrowsingDirectory(true);
    setExportError(null);
    try {
      const picked = await open({ title: "选择默认导出目录", directory: true, multiple: false });
      if (typeof picked === "string") useExportStore.getState().setDefaultOutputDir(picked);
    } catch (error) {
      setExportError(exportErrorMessage(error));
    } finally {
      browsingRef.current = false;
      setBrowsingDirectory(false);
    }
  };

  return {
    format, setFormat, quality, setQuality, conflictStrategy, setConflictStrategy,
    defaultOutputDir, onBrowseDefaultDir, exportError, exportPhotos, exportPhoto,
    busyPhotoIds, isChoosingPath: choosingIds.size > 0 || browsingDirectory,
  };
}
