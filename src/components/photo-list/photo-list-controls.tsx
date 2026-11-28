import { useEffect, useRef } from "react";
import { AlertCircle, CheckCircle2, CircleSlash, Download, Eye, Folder, LoaderCircle, Plus, Settings2 } from "lucide-react";
import { revealExportDirectory } from "@/lib/tauri/open";
import { cn } from "@/lib/utils";
import type { ExifData, ExportJob, Photo } from "@/stores/types";
import type { ExportConflictStrategy, ExportFormat } from "@/lib/export/paths";
export type ExportScope = "selected" | "visible" | "all";

export function ExportDirBar({
  defaultOutputDir,
  onBrowse,
}: {
  defaultOutputDir: string | null;
  onBrowse: () => void;
}) {
  const dirName = defaultOutputDir?.split(/[\\/]/).pop() ?? null;
  return (
    <div className="mx-2 mb-1.5 flex items-center gap-1.5 rounded-md border border-border/40 bg-card px-2 py-1">
      <Folder className="h-3 w-3 shrink-0 text-muted-foreground/60" />
      <button
        type="button"
        disabled={!defaultOutputDir}
        onClick={() => defaultOutputDir && void revealExportDirectory(defaultOutputDir)}
        className={cn(
          "min-w-0 flex-1 truncate text-left text-[10px]",
          dirName
            ? "cursor-pointer text-foreground/70 hover:text-primary"
            : "cursor-default text-muted-foreground/50",
        )}
        title={defaultOutputDir ? `在访达中显示：${defaultOutputDir}` : undefined}
      >
        {dirName ?? "导出目录未设置"}
      </button>
      <button
        type="button"
        onClick={() => void onBrowse()}
        className="btn-neu h-5 w-5 shrink-0 px-0"
        aria-label="更改导出目录"
        title={defaultOutputDir ? "更改导出目录" : "选择导出目录"}
      >
        <Settings2 className="h-2.5 w-2.5 text-muted-foreground" />
      </button>
    </div>
  );
}

export function formatExifForCopy(path: string, exif: ExifData) {
  const params = [
    exif.focalLength ? `${exif.focalLength}mm` : "",
    exif.aperture ? `f/${exif.aperture}` : "",
    exif.shutterSpeed,
    exif.iso ? `ISO${exif.iso}` : "",
  ]
    .filter(Boolean)
    .join("  ");
  const gps = exif.gps ? `${exif.gps.lat}, ${exif.gps.lng}` : "";
  return [
    `文件: ${path}`,
    `机身: ${[exif.camera.make, exif.camera.model].filter(Boolean).join(" ").trim()}`,
    `镜头: ${exif.lens || "-"}`,
    `参数: ${params || "-"}`,
    `时间: ${exif.takenAt || "-"}`,
    `GPS: ${gps || "-"}`,
  ].join("\n");
}


type StatusTone = "neutral" | "info" | "success" | "error";
type StatusKind = "preview" | "export";

export function StatusIcon({
  label,
  tone,
  kind,
}: {
  label: string;
  tone: StatusTone;
  kind: StatusKind;
}) {
  const Icon = getStatusIcon(kind, tone);
  return (
    <span
      title={label}
      aria-label={label}
      className={cn(
        "inline-flex h-4.5 w-4.5 items-center justify-center rounded-full border",
        tone === "neutral" && "border-border/50 bg-background/70 text-muted-foreground/75",
        tone === "info" && "border-primary/20 bg-primary/8 text-primary/80",
        tone === "success" && "border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
        tone === "error" && "border-destructive/20 bg-destructive/10 text-destructive/80",
      )}
    >
      <Icon className={cn("h-2.75 w-2.75", tone === "info" && "animate-spin")} />
    </span>
  );
}

function getStatusIcon(kind: StatusKind, tone: StatusTone) {
  if (tone === "error") return AlertCircle;
  if (tone === "success") return CheckCircle2;
  if (tone === "info") return LoaderCircle;
  return kind === "preview" ? Eye : CircleSlash;
}

export function getPreviewState(photo: Photo, queued: boolean) {
  if (photo.previewStatus === "loading" || photo.exifStatus === "loading") {
    return { label: "生成中", tone: "info" as const };
  }
  if (photo.previewStatus === "error" || photo.exifStatus === "error") {
    return { label: "失败", tone: "error" as const };
  }
  if (queued) {
    return { label: "排队中", tone: "info" as const };
  }
  if (photo.previewStatus === "ready" && photo.exifStatus === "ready") {
    return { label: "可用", tone: "success" as const };
  }
  return { label: "未生成", tone: "neutral" as const };
}

export function getExportState(latest: ExportJob | undefined) {
  if (!latest) {
    return { label: "未导出", tone: "neutral" as const };
  }
  if (latest.status === "done") {
    return { label: "已导出", tone: "success" as const };
  }
  if (latest.status === "skipped") {
    return { label: "已跳过（同名文件已存在）", tone: "neutral" as const };
  }
  if (latest.status === "error") {
    return { label: latest.error ? `失败：${latest.error}` : "失败", tone: "error" as const };
  }
  if (latest.status === "running") {
    return { label: "导出中", tone: "info" as const };
  }
  return { label: "排队中", tone: "info" as const };
}

export function EmptyState({ onPick }: { onPick: () => void }) {
  return (
    <button
      type="button"
      onClick={() => void onPick()}
      className="flex h-full w-full flex-col items-center justify-center gap-2 text-muted-foreground/60 transition-colors hover:text-muted-foreground"
    >
      <Plus className="h-5 w-5" />
      <p className="text-[11px]">拖入或点击添加照片</p>
    </button>
  );
}

export function ExportPopover({
  scope,
  scopeCounts,
  onScope,
  onClose,
  format,
  quality,
  onFormat,
  onQuality,
  conflictStrategy,
  onConflictStrategy,
  count,
  anyJobActive,
  canExport,
  onExport,
}: {
  scope: ExportScope;
  scopeCounts: Record<ExportScope, number>;
  onScope: (scope: ExportScope) => void;
  onClose: () => void;
  format: ExportFormat;
  quality: number;
  onFormat: (f: ExportFormat) => void;
  onQuality: (q: number) => void;
  conflictStrategy: ExportConflictStrategy;
  onConflictStrategy: (strategy: ExportConflictStrategy) => void;
  count: number;
  anyJobActive: boolean;
  canExport: boolean;
  onExport: () => void;
}) {
  const firstRef = useRef<HTMLSelectElement>(null);
  useEffect(() => {
    const previous = document.activeElement;
    firstRef.current?.focus();
    return () => { if (previous instanceof HTMLElement && previous.isConnected) previous.focus(); };
  }, []);
  return (
    <div
      role="dialog"
      aria-label="批量导出设置"
      onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onClose(); } }}
      className="absolute right-2 top-10 z-[9999] w-[calc(100%-16px)] max-w-60 rounded-lg border border-border/60 bg-card p-3 shadow-[var(--shadow-apple-popover)]"
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div className="mb-2.5 flex items-center justify-between">
        <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
          批量导出
        </span>
        <span className="text-[10px] tabular-nums text-muted-foreground/70">
          {count} 张
        </span>
      </div>

      <label className="mb-2.5 block text-[11px] text-muted-foreground">
        导出范围
        <select ref={firstRef} aria-label="导出范围" value={scope} onChange={(event) => onScope(event.target.value as ExportScope)} className="mt-1 h-8 w-full rounded-md border border-border bg-background px-2 text-foreground">
          <option value="selected">已选照片（{scopeCounts.selected} 张）</option>
          <option value="visible">当前筛选（{scopeCounts.visible} 张）</option>
          <option value="all">全部照片（{scopeCounts.all} 张）</option>
        </select>
      </label>
      <div className="mb-2.5">
        <span className="label-plain mb-1.5 block">格式</span>
        <div className="grid grid-cols-3 gap-1">
          {(["jpg", "png", "webp"] as const).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => onFormat(f)}
              className={cn("chip", format === f && "chip-active")}
              aria-pressed={format === f}
            >
              {f.toUpperCase()}
            </button>
          ))}
        </div>
      </div>

      {format !== "png" ? (
        <div className="mb-2.5 flex items-center gap-2">
          <span className="w-10 shrink-0 text-center text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground/75">
            质量
          </span>
          <input
            aria-label="导出质量"
            type="range"
            min={60}
            max={100}
            value={quality}
            onChange={(e) => onQuality(Number(e.target.value))}
            className="range-neu min-w-0 flex-1"
            style={{
              ["--range-fill" as string]: `${((quality - 60) / 40) * 100}%`,
            }}
          />
          <span className="w-8 text-right text-[10px] tabular-nums text-muted-foreground/70">
            {quality}
          </span>
        </div>
      ) : null}

      <div className="mb-2.5">
        <span className="label-plain mb-1.5 block">同名文件处理</span>
        <div className="grid grid-cols-3 gap-1">
          {[
            { value: "skip", label: "跳过" },
            { value: "overwrite", label: "覆盖" },
            { value: "rename", label: "重命名" },
          ].map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => onConflictStrategy(option.value as ExportConflictStrategy)}
              aria-pressed={conflictStrategy === option.value}
              className={cn(
                "chip text-[10px]",
                conflictStrategy === option.value && "chip-active",
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      {count === 0 ? <p role="status" className="mb-2 text-[11px] text-muted-foreground">此范围没有照片，请勾选照片或更改范围。</p> : null}
      <button
        type="button"
        onClick={() => void onExport()}
        disabled={!canExport || anyJobActive}
        className="btn-primary h-8 w-full gap-1.5 text-[11px]"
      >
        <Download className="h-3 w-3" />
        {anyJobActive ? "正在准备或导出…" : `开始导出 ${count} 张`}
      </button>
    </div>
  );
}
