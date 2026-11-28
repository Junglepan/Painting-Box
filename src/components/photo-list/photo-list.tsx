import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { CheckCircle2, Copy, Download, Eye, EyeOff, Images, ListFilter, LoaderCircle, Plus, ScanSearch, Trash2, X } from "lucide-react";
import { usePhotoStore } from "@/stores/photo-store";
import { useExportStore } from "@/stores/export-store";
import { exifHasContent, type Photo } from "@/stores/types";
import { IMPORT_EXTENSIONS } from "@/lib/import/accept";
import { createImportedPhotos } from "@/lib/import/records";
import { cn } from "@/lib/utils";
import { buildPhotoListModel, filterPhotos, isParseable, PHOTO_FILTER_GROUPS, rangeSelection, updateVisibleSelection, type PhotoFilter } from "./photo-list-model";
import { usePhotoExport } from "./use-photo-export";
import { EmptyState, ExportDirBar, ExportPopover, formatExifForCopy, getExportState, getPreviewState, StatusIcon, type ExportScope } from "./photo-list-controls";

export function PhotoList() {
  const { photos, selectedId, checkedIds, select, setChecked, toggleChecked, removePhotos, clearAll,
    addPhotos, importErrors, setImportErrors, autoPreviewEnabled, setAutoPreviewEnabled,
    enqueueParse, parsePhotos, parseQueue } = usePhotoStore();
  const jobs = useExportStore((state) => state.jobs);
  const exports = usePhotoExport();
  const [filter, setFilter] = useState<PhotoFilter>("all");
  const [exportOpen, setExportOpen] = useState(false);
  const [scope, setScope] = useState<ExportScope>("visible");
  const [copyingId, setCopyingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const anchorRef = useRef<string | null>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const allRef = useRef<HTMLInputElement>(null);
  const model = useMemo(() => buildPhotoListModel(photos, jobs, parseQueue), [photos, jobs, parseQueue]);
  const visible = useMemo(() => filterPhotos(photos, model, filter), [photos, model, filter]);
  const checked = useMemo(() => new Set(checkedIds), [checkedIds]);
  const queued = useMemo(() => new Set(parseQueue), [parseQueue]);
  const visibleIds = visible.map((photo) => photo.id);
  const selected = photos.filter((photo) => checked.has(photo.id));
  const visibleChecked = visible.filter((photo) => checked.has(photo.id)).length;
  const hiddenChecked = selected.length - visibleChecked;
  const allChecked = visible.length > 0 && visibleChecked === visible.length;
  const someChecked = visibleChecked > 0 && !allChecked;
  const busy = exports.busyPhotoIds;
  const selectedRemovable = selected.filter((photo) => !busy.has(photo.id));
  const selectedParseable = selected.filter((photo) => isParseable(photo, queued.has(photo.id)) && !busy.has(photo.id));
  const parseableVisible = visible.filter((photo) => isParseable(photo, queued.has(photo.id)) && !busy.has(photo.id));
  const anyJobActive = jobs.some((job) => job.status === "queued" || job.status === "running");
  const exportTargets = scope === "selected" ? selected : scope === "visible" ? visible : photos;

  useEffect(() => {
    if (allRef.current) allRef.current.indeterminate = someChecked;
  }, [someChecked]);

  useEffect(() => {
    if (!exportOpen) return;
    const onDown = (event: MouseEvent) => {
      if (popRef.current && !popRef.current.contains(event.target as Node)) setExportOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [exportOpen]);

  const onPick = async () => {
    try {
      const picked = await open({ title: "选择照片", multiple: true, filters: [{ name: "Images", extensions: [...IMPORT_EXTENSIONS] }] });
      const paths = Array.isArray(picked) ? picked : picked ? [picked] : [];
      if (paths.length === 0) return;
      const imported = createImportedPhotos(paths);
      addPhotos(imported);
      if (autoPreviewEnabled) enqueueParse(imported.map((photo) => photo.id));
      setImportErrors([]);
      setFilter("all");
    } catch (error) {
      setImportErrors([{ path: "", message: `导入失败：${error instanceof Error ? error.message : "无法打开系统文件选择器"}` }]);
    }
  };

  const remove = (ids: string[]) => {
    const allowed = ids.filter((id) => !busy.has(id));
    removePhotos(allowed);
    const protectedCount = ids.length - allowed.length;
    setNotice(`已从列表移除 ${allowed.length} 张，原文件保留${protectedCount ? `；${protectedCount} 张正在导出，已保留` : ""}`);
  };

  const openExport = (nextScope: ExportScope) => {
    setScope(nextScope);
    setExportOpen(true);
  };

  const onListKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target;
    if (!(target instanceof HTMLElement) || target.closest('[role="dialog"]') || target.closest('[contenteditable="true"], textarea, select') ||
      (target instanceof HTMLInputElement && target.type !== "checkbox")) return;
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "a") {
      event.preventDefault();
      setChecked(updateVisibleSelection(checkedIds, visibleIds, "all"));
    } else if (event.key === "Escape") {
      event.preventDefault();
      setChecked([]);
      anchorRef.current = null;
    } else if ((event.key === "Delete" || event.key === "Backspace") && selected.length > 0) {
      event.preventDefault();
      remove(checkedIds);
    }
  };

  const copyExif = async (photo: Photo) => {
    if (copyingId === photo.id || !photo.exif || photo.exifStatus !== "ready") return;
    try {
      setCopyingId(photo.id);
      await navigator.clipboard.writeText(formatExifForCopy(photo.path, photo.exif));
      setCopiedId(photo.id);
      window.setTimeout(() => setCopiedId((current) => current === photo.id ? null : current), 1400);
    } catch {
      setNotice("复制 EXIF 失败，请检查剪贴板权限后重试");
    } finally {
      setCopyingId(null);
    }
  };

  return (
    <div className="flex h-full w-full min-w-0 flex-col" role="region" aria-label="照片列表" onKeyDown={onListKey}>
      <div className="relative flex min-h-10 shrink-0 flex-wrap items-center justify-between gap-1 px-2 py-1">
        <div className="flex items-center gap-1 text-muted-foreground">
          <Images className="h-3.5 w-3.5" />
          <span className="text-[10px] tabular-nums" title={`共 ${photos.length} 张照片`}>{photos.length}</span>
        </div>
        <div className="flex items-center gap-1" ref={popRef}>
          <button type="button" aria-label="自动预览" aria-pressed={autoPreviewEnabled} title={autoPreviewEnabled ? "关闭自动预览" : "开启自动预览"} onClick={() => setAutoPreviewEnabled(!autoPreviewEnabled)} className="btn-neu h-6 w-6 px-0">
            {autoPreviewEnabled ? <Eye className="h-3.5 w-3.5 text-primary" /> : <EyeOff className="h-3.5 w-3.5 text-muted-foreground" />}
          </button>
          <button type="button" aria-label="解析当前结果" title="解析当前结果（含失败重试）" disabled={parseableVisible.length === 0} onClick={() => parsePhotos(parseableVisible.map((photo) => photo.id))} className="btn-neu h-6 w-6 px-0"><ScanSearch className="h-3.5 w-3.5" /></button>
          <button type="button" aria-label="导入照片" title="导入照片" onClick={() => void onPick()} className="btn-neu h-6 w-6 px-0"><Plus className="h-3.5 w-3.5" /></button>
          <button type="button" aria-label="清空列表" title={busy.size > 0 ? "导出中的照片暂不能移除" : "清空列表，保留原文件"} disabled={photos.length === 0 || busy.size > 0} onClick={() => { clearAll(); setNotice(null); }} className="btn-neu h-6 w-6 px-0"><Trash2 className="h-3.5 w-3.5" /></button>
          <button type="button" aria-label="批量导出" title="批量导出" aria-expanded={exportOpen} disabled={photos.length === 0} onClick={() => exportOpen ? setExportOpen(false) : openExport(selected.length > 0 ? "selected" : "visible")} className="btn-primary h-6 w-6 px-0"><Download className="h-3.5 w-3.5" /></button>
          {exportOpen ? <ExportPopover
            scope={scope} scopeCounts={{ selected: selected.length, visible: visible.length, all: photos.length }} onScope={setScope} onClose={() => setExportOpen(false)}
            format={exports.format} quality={exports.quality} onFormat={exports.setFormat} onQuality={exports.setQuality}
            conflictStrategy={exports.conflictStrategy} onConflictStrategy={exports.setConflictStrategy}
            count={exportTargets.length} anyJobActive={anyJobActive || exports.isChoosingPath} canExport={exportTargets.length > 0}
            onExport={() => { void exports.exportPhotos(exportTargets).then((started) => { if (started) setExportOpen(false); }); }}
          /> : null}
        </div>
      </div>

      <ExportDirBar defaultOutputDir={exports.defaultOutputDir} onBrowse={exports.onBrowseDefaultDir} />
      <div className="mx-2 mb-1.5 flex min-w-0 items-center gap-1.5">
        <ListFilter className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        <select aria-label="按状态筛选照片" value={filter} onChange={(event) => { setFilter(event.target.value as PhotoFilter); anchorRef.current = null; }} className="h-7 min-w-0 flex-1 rounded-md border border-border/60 bg-card px-1 text-[11px] text-foreground">
          <option value="all">全部照片（{photos.length}）</option>
          {PHOTO_FILTER_GROUPS.map((group) => <optgroup key={group.label} label={group.label}>{group.options.map((option) => <option key={option.value} value={option.value}>{option.label}（{model.counts[option.value]}）</option>)}</optgroup>)}
        </select>
      </div>

      {photos.length > 0 ? <div className="mx-2 mb-1.5 space-y-1.5 text-[10px]">
        <div className="flex items-center justify-between gap-1">
          <label className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
            <input ref={allRef} type="checkbox" aria-label="全选当前结果" aria-checked={someChecked ? "mixed" : allChecked} checked={allChecked} disabled={visible.length === 0} onChange={(event) => setChecked(updateVisibleSelection(checkedIds, visibleIds, event.target.checked ? "all" : "none"))} className="h-3.5 w-3.5 shrink-0 accent-primary" />
            <span className="tabular-nums">当前 {visible.length} 张</span>
          </label>
          <button type="button" disabled={visible.length === 0} onClick={() => setChecked(updateVisibleSelection(checkedIds, visibleIds, "invert"))} className="rounded px-1 py-0.5 text-muted-foreground hover:text-primary disabled:opacity-40" aria-label="反选当前结果">反选</button>
        </div>
        {selected.length > 0 ? <div className="rounded-md border border-primary/20 bg-primary/5 px-2 py-1.5">
          <div className="flex items-center justify-between gap-1">
            <p className="min-w-0 text-primary" role="status">{`已选 ${selected.length} 张`}{hiddenChecked > 0 ? ` · 隐藏 ${hiddenChecked}` : ""}</p>
            <button type="button" aria-label="清除选择" title="清除选择（Esc）" onClick={() => setChecked([])} className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:text-foreground"><X className="h-3 w-3" /></button>
          </div>
          <div className="mt-1 flex items-center gap-1">
            <button type="button" aria-label="解析选中照片" title={`解析或重试 ${selectedParseable.length} 张`} disabled={selectedParseable.length === 0} onClick={() => parsePhotos(selectedParseable.map((photo) => photo.id))} className="btn-neu h-7 flex-1 gap-1 px-1 text-[10px]"><ScanSearch className="h-3 w-3 shrink-0" />解析</button>
            <button type="button" aria-label="移除选中照片" title={`从列表移除 ${selectedRemovable.length} 张，保留原文件${selectedRemovable.length < selected.length ? "；导出中的照片暂不能移除" : ""}`} disabled={selectedRemovable.length === 0} onClick={() => remove(checkedIds)} className="btn-neu h-7 flex-1 gap-1 px-1 text-[10px]"><Trash2 className="h-3 w-3 shrink-0" />移除</button>
            <button type="button" aria-label="导出选中照片" title={`导出选中的 ${selected.length} 张照片`} disabled={anyJobActive || exports.isChoosingPath} onClick={() => openExport("selected")} className="btn-primary h-7 flex-1 gap-1 px-1 text-[10px]"><Download className="h-3 w-3 shrink-0" />导出</button>
          </div>
        </div> : null}
      </div> : null}

      <div className="surface-inset mx-2 mb-2 min-h-0 flex-1 overflow-hidden">
        <div className="h-full overflow-y-auto p-1.5" tabIndex={0} aria-label="照片结果">
          {importErrors.length > 0 ? <p role="alert" className="mb-2 break-words text-[10px] text-destructive">{importErrors[0].message}</p> : null}
          {exports.exportError ? <p role="alert" className="mb-2 break-words text-[10px] text-destructive">导出失败：{exports.exportError}</p> : null}
          {notice ? <div className="mb-2 flex items-start gap-1 text-[10px] text-muted-foreground"><p role="status" className="min-w-0 flex-1 break-words">{notice}</p><button type="button" aria-label="关闭列表提示" onClick={() => setNotice(null)} className="shrink-0 p-0.5"><X className="h-3 w-3" /></button></div> : null}
          {photos.length === 0 ? <EmptyState onPick={onPick} /> : visible.length === 0 ? (
            <div className="flex h-full min-h-24 flex-col items-center justify-center gap-2 text-[11px] text-muted-foreground"><ListFilter className="h-5 w-5" /><p>暂无匹配照片</p><button type="button" onClick={() => setFilter("all")} className="rounded px-2 py-1 text-primary hover:bg-primary/5">显示全部照片</button></div>
          ) : <ul className="space-y-1.5">{visible.map((photo) => {
            const name = photo.path.split(/[\\/]/).pop() ?? photo.path;
            const state = model.byId.get(photo.id)!;
            const previewState = getPreviewState(photo, queued.has(photo.id));
            const exportState = state.active ? { label: "排队或导出中", tone: "info" as const } : getExportState(state.latestJob);
            const photoBusy = busy.has(photo.id);
            const hasExif = exifHasContent(photo.exif);
            const parseError = photo.previewError || photo.exifError;
            const error = state.latestJob?.status === "error" ? state.latestJob.error || "导出失败" : parseError;
            return <li key={photo.id} data-photo-id={photo.id} onClick={(event) => {
              const target = event.target;
              if (!(target instanceof Element) || target.closest("button, input, [data-photo-actions]")) return;
              select(selectedId === photo.id ? null : photo.id);
            }} className={cn("cursor-pointer rounded-md border bg-card px-2 py-1.5 transition-colors hover:border-primary/40", checked.has(photo.id) ? "border-primary/50 bg-primary/5" : "border-border/40", selectedId === photo.id && "shadow-[var(--shadow-apple-card)] ring-1 ring-primary/50")}>
              <div className="flex items-start gap-1.5">
                <input type="checkbox" aria-label={`选择 ${name}`} checked={checked.has(photo.id)} onChange={(event) => {
                  if ((event.nativeEvent as MouseEvent).shiftKey) setChecked(rangeSelection(checkedIds, visibleIds, anchorRef.current, photo.id, event.target.checked));
                  else toggleChecked(photo.id);
                  anchorRef.current = photo.id;
                }} className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-primary" />
                <button type="button" aria-label={`预览 ${name}`} aria-pressed={selectedId === photo.id} title={photo.path} onClick={() => select(selectedId === photo.id ? null : photo.id)} className="min-w-0 flex-1 text-left">
                  <p className="truncate text-[11px] font-medium text-foreground/90">{name}</p>
                  <p className="mt-0.5 text-[10px] tabular-nums text-muted-foreground">{photo.width && photo.height ? `${photo.width} × ${photo.height}` : "未加载预览"}</p>
                </button>
              </div>
              <div className="mt-1 flex flex-wrap items-center justify-between gap-1">
                <div className="flex shrink-0 items-center gap-1"><StatusIcon label={`解析：${previewState.label}`} tone={previewState.tone} kind="preview" /><StatusIcon label={`导出：${exportState.label}`} tone={exportState.tone} kind="export" />{photo.exifStatus === "ready" && !hasExif ? <span title="照片没有可用的 EXIF 信息" className="truncate text-[9px] text-muted-foreground">无信息</span> : null}</div>
                <div data-photo-actions role="group" aria-label={`${name} 的操作`} className="ml-auto flex shrink-0 cursor-default items-center gap-1 rounded-md border border-border/60 bg-muted/60 p-0.5">
                  {state.parseStatus === "error" ? <button type="button" aria-label={`重新解析 ${name}`} title="重试解析失败的部分" disabled={photoBusy || !isParseable(photo, queued.has(photo.id))} onClick={() => parsePhotos([photo.id])} className="btn-neu h-6 w-6 px-0"><ScanSearch className="h-3 w-3" /></button> : null}
                  <button type="button" aria-label={`导出 ${name}`} title={photoBusy ? "正在准备或导出…" : "导出当前照片"} disabled={photoBusy || exports.isChoosingPath} onClick={() => void exports.exportPhoto(photo)} className="btn-neu h-6 w-6 px-0">{photoBusy ? <LoaderCircle className="h-3 w-3 animate-spin text-primary" /> : <Download className="h-3 w-3" />}</button>
                  <button type="button" aria-label={`复制 ${name} 的 EXIF`} title={copiedId === photo.id ? "已复制 EXIF" : "复制 EXIF"} disabled={copyingId === photo.id || photo.exifStatus !== "ready" || !hasExif} onClick={() => void copyExif(photo)} className="btn-neu h-6 w-6 px-0">{copiedId === photo.id ? <CheckCircle2 className="h-3 w-3 text-emerald-600 dark:text-emerald-400" /> : <Copy className="h-3 w-3" />}</button>
                  <button type="button" aria-label={`移除 ${name}`} title={photoBusy ? "导出中的照片暂不能移除" : "从列表移除，保留原文件"} disabled={photoBusy} onClick={() => remove([photo.id])} className="btn-neu h-6 w-6 px-0"><Trash2 className="h-3 w-3" /></button>
                </div>
              </div>
              {error ? <p title={error} className="mt-1 truncate text-[10px] text-destructive">{error}</p> : null}
            </li>;
          })}</ul>}
        </div>
      </div>
    </div>
  );
}
