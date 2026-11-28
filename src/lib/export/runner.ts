import type { ExportJob, ExportSinglePhotoRequest } from "@/stores/types";
import type { ExportBatchRequest, ExportBatchResult, ExportProgressEvent } from "@/lib/tauri/photos";

export type ExportTask = {
  jobId: string;
  prepare: () => Promise<ExportSinglePhotoRequest>;
};

type ExportRunner = {
  listen: (cb: (event: ExportProgressEvent) => void) => Promise<() => void>;
  exportBatch: (requests: ExportBatchRequest[]) => Promise<ExportBatchResult[]>;
  updateJob: (id: string, patch: Partial<ExportJob>) => void;
};

export async function runExportBatch(tasks: ExportTask[], runner: ExportRunner): Promise<void> {
  if (tasks.length === 0) return;
  const pending = new Set(tasks.map((task) => task.jobId));
  let unlisten: (() => void) | undefined;
  const finish = (result: ExportBatchResult) => {
    if (!pending.delete(result.jobId)) return;
    const error = result.error || (!result.skipped && !result.outputPath ? "导出任务未返回结果，请重试" : undefined);
    runner.updateJob(result.jobId, error
      ? { status: "error", progress: 0, error }
      : result.skipped
        ? { status: "skipped", progress: 100, error: undefined }
        : { status: "done", progress: 100, outputPath: result.outputPath, error: undefined });
  };

  try {
    const requests: ExportBatchRequest[] = [];
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(4, tasks.length) }, async () => {
      while (next < tasks.length) {
        const task = tasks[next++];
        runner.updateJob(task.jobId, { status: "running", error: undefined });
        try {
          requests.push({ jobId: task.jobId, request: await task.prepare() });
        } catch (error) {
          finish({ jobId: task.jobId, error: exportErrorMessage(error) });
        }
      }
    }));
    if (requests.length === 0) return;

    // Command results remain authoritative when the optional progress channel is unavailable.
    try {
      unlisten = await runner.listen(finish);
    } catch {
      unlisten = undefined;
    }
    const results = await runner.exportBatch(requests);
    results.forEach(finish);
    for (const jobId of pending) finish({ jobId, error: "导出任务未返回结果，请重试" });
  } catch (error) {
    for (const jobId of pending) finish({ jobId, error: exportErrorMessage(error) });
  } finally {
    unlisten?.();
  }
}

export function exportErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error || "导出失败");
}
