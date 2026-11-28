import type { ExportJob, Photo } from "@/stores/types";

type ParseStatus = "idle" | "active" | "ready" | "error";
type ExportStatus = "idle" | "active" | "done" | "skipped" | "error";
export type PhotoFilter = "all" | `parse-${ParseStatus}` | `export-${ExportStatus}`;

export const PHOTO_FILTER_GROUPS: {
  label: string;
  options: { value: Exclude<PhotoFilter, "all">; label: string }[];
}[] = [
  {
    label: "解析状态",
    options: [
      { value: "parse-idle", label: "未解析" },
      { value: "parse-active", label: "解析中" },
      { value: "parse-ready", label: "已解析" },
      { value: "parse-error", label: "解析失败" },
    ],
  },
  {
    label: "导出状态",
    options: [
      { value: "export-idle", label: "未导出" },
      { value: "export-active", label: "导出中" },
      { value: "export-done", label: "已导出" },
      { value: "export-skipped", label: "已跳过" },
      { value: "export-error", label: "导出失败" },
    ],
  },
];

export type PhotoListStatus = {
  parseStatus: ParseStatus;
  exportStatus: ExportStatus;
  latestJob?: ExportJob;
  active: boolean;
};

export type PhotoListModel = {
  byId: Map<string, PhotoListStatus>;
  counts: Record<PhotoFilter, number>;
};

export function buildPhotoListModel(photos: Photo[], jobs: ExportJob[], parseQueue: string[]): PhotoListModel {
  const latestJobs = new Map<string, ExportJob>();
  const activeIds = new Set<string>();
  for (const job of jobs) {
    latestJobs.set(job.photoId, job);
    if (job.status === "queued" || job.status === "running") activeIds.add(job.photoId);
  }
  const queuedIds = new Set(parseQueue);
  const byId = new Map<string, PhotoListStatus>();
  const counts: Record<PhotoFilter, number> = {
    all: photos.length,
    "parse-idle": 0,
    "parse-active": 0,
    "parse-ready": 0,
    "parse-error": 0,
    "export-idle": 0,
    "export-active": 0,
    "export-done": 0,
    "export-skipped": 0,
    "export-error": 0,
  };
  for (const photo of photos) {
    const latestJob = latestJobs.get(photo.id);
    const active = activeIds.has(photo.id);
    const exportStatus: ExportStatus = active
      ? "active"
      : latestJob?.status === "done" || latestJob?.status === "skipped" || latestJob?.status === "error"
        ? latestJob.status
        : "idle";
    const parseStatus: ParseStatus = queuedIds.has(photo.id) || photo.previewStatus === "loading" || photo.exifStatus === "loading"
      ? "active"
      : photo.previewStatus === "error" || photo.exifStatus === "error"
        ? "error"
        : photo.previewStatus === "ready" && photo.exifStatus === "ready"
          ? "ready"
          : "idle";
    byId.set(photo.id, { parseStatus, exportStatus, latestJob, active });
    counts[`parse-${parseStatus}`] += 1;
    counts[`export-${exportStatus}`] += 1;
  }
  return { byId, counts };
}

export function filterPhotos(photos: Photo[], model: PhotoListModel, filter: PhotoFilter): Photo[] {
  if (filter === "all") return photos;
  return photos.filter((photo) => {
    const status = model.byId.get(photo.id);
    return status && (filter === `parse-${status.parseStatus}` || filter === `export-${status.exportStatus}`);
  });
}

export function isParseable(photo: Photo, queued: boolean): boolean {
  return !queued && photo.previewStatus !== "loading" && photo.exifStatus !== "loading" &&
    (photo.previewStatus !== "ready" || photo.exifStatus !== "ready");
}

export function updateVisibleSelection(
  checkedIds: string[],
  visibleIds: string[],
  mode: "all" | "none" | "invert",
): string[] {
  const checked = new Set(checkedIds);
  for (const id of new Set(visibleIds)) {
    if (mode === "none" || (mode === "invert" && checked.has(id))) checked.delete(id);
    else checked.add(id);
  }
  return [...checked];
}

export function rangeSelection(
  checkedIds: string[],
  visibleIds: string[],
  anchorId: string | null,
  targetId: string,
  checked: boolean,
): string[] {
  const targetIndex = visibleIds.indexOf(targetId);
  if (targetIndex < 0) return checkedIds;
  const anchorIndex = anchorId === null ? -1 : visibleIds.indexOf(anchorId);
  const range = anchorIndex < 0
    ? [targetId]
    : visibleIds.slice(Math.min(anchorIndex, targetIndex), Math.max(anchorIndex, targetIndex) + 1);
  return updateVisibleSelection(checkedIds, range, checked ? "all" : "none");
}
