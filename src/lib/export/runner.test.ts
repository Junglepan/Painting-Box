import { describe, expect, test } from "bun:test";
import { runExportBatch, type ExportTask } from "./runner";
import type { ExportJob, ExportSinglePhotoRequest } from "@/stores/types";
import type { ExportProgressEvent } from "@/lib/tauri/photos";
import { getTemplateDefaults } from "@/stores/template-store";

const defaults = getTemplateDefaults("classic-bottom");
const request: ExportSinglePhotoRequest = {
  photoPath: "/a.jpg", outputPath: "/out/a.jpg", templateKind: "classic-bottom",
  ...defaults, exportQuality: 92,
};
const tasks: ExportTask[] = ["a", "b"].map((jobId) => ({ jobId, prepare: async () => request }));

function recorder() {
  const jobs = new Map<string, Partial<ExportJob>>();
  return { jobs, updateJob: (id: string, patch: Partial<ExportJob>) => jobs.set(id, { ...jobs.get(id), ...patch }) };
}

describe("export batch lifecycle", () => {
  test("records skipped results separately from successful exports even without an output path", async () => {
    const state = recorder();
    await runExportBatch(tasks, {
      ...state, listen: async () => () => {},
      exportBatch: async () => [
        { jobId: "a", skipped: true },
        { jobId: "b", outputPath: "/out/a_2.jpg", skipped: false },
      ],
    });
    expect(state.jobs.get("a")).toMatchObject({ status: "skipped", progress: 100, error: undefined });
    expect(state.jobs.get("b")).toMatchObject({ status: "done", outputPath: "/out/a_2.jpg" });
  });

  test("recognizes skipped progress events and does not turn them into failures after IPC interruption", async () => {
    const state = recorder();
    let emit: ((event: ExportProgressEvent) => void) | undefined;
    await runExportBatch(tasks, {
      ...state,
      listen: async (cb) => { emit = cb; return () => {}; },
      exportBatch: async () => {
        emit?.({ jobId: "a", total: 2, completed: 1, skipped: true });
        throw new Error("连接中断");
      },
    });
    expect(state.jobs.get("a")?.status).toBe("skipped");
    expect(state.jobs.get("b")).toMatchObject({ status: "error", error: "连接中断" });
  });

  test("uses command results when completion events are absent and releases the listener", async () => {
    const state = recorder();
    let cleaned = false;
    await runExportBatch(tasks, {
      ...state,
      listen: async () => () => { cleaned = true; },
      exportBatch: async () => [{ jobId: "a", outputPath: "/out/a.jpg" }, { jobId: "b", error: "磁盘已满" }],
    });
    expect(state.jobs.get("a")).toMatchObject({ status: "done", progress: 100, outputPath: "/out/a.jpg" });
    expect(state.jobs.get("b")).toMatchObject({ status: "error", error: "磁盘已满" });
    expect(cleaned).toBe(true);
  });

  test("makes IPC failures terminal without changing jobs already completed by events", async () => {
    const state = recorder();
    let emit: ((event: ExportProgressEvent) => void) | undefined;
    let cleaned = false;
    await runExportBatch(tasks, {
      ...state,
      listen: async (cb) => { emit = cb; return () => { cleaned = true; }; },
      exportBatch: async () => {
        emit?.({ jobId: "a", total: 2, completed: 1, outputPath: "/out/a.jpg" });
        emit?.({ jobId: "unrelated", total: 1, completed: 1, outputPath: "/other.jpg" });
        throw new Error("连接中断");
      },
    });
    expect(state.jobs.get("a")?.status).toBe("done");
    expect(state.jobs.get("b")).toMatchObject({ status: "error", error: "连接中断" });
    expect(state.jobs.has("unrelated")).toBe(false);
    expect(cleaned).toBe(true);
  });

  test("isolates preparation failures so other photos can still export", async () => {
    const state = recorder();
    await runExportBatch([{ jobId: "bad", prepare: async () => { throw new Error("图片损坏"); } }, tasks[0]], {
      ...state,
      listen: async () => () => {},
      exportBatch: async (requests) => {
        expect(requests.map((item) => item.jobId)).toEqual(["a"]);
        return [{ jobId: "a", outputPath: "/out/a.jpg" }];
      },
    });
    expect(state.jobs.get("bad")).toMatchObject({ status: "error", error: "图片损坏" });
    expect(state.jobs.get("a")?.status).toBe("done");
  });

  test("falls back to command results if progress subscription fails", async () => {
    const state = recorder();
    await runExportBatch([tasks[0]], {
      ...state,
      listen: async () => { throw new Error("事件不可用"); },
      exportBatch: async () => [{ jobId: "a", outputPath: "/out/a.jpg" }],
    });
    expect(state.jobs.get("a")?.status).toBe("done");
  });

  test("marks omitted results as failures instead of leaving queued jobs forever", async () => {
    const state = recorder();
    await runExportBatch(tasks, { ...state, listen: async () => () => {}, exportBatch: async () => [] });
    expect([...state.jobs.values()].map((job) => job.status)).toEqual(["error", "error"]);
  });

  test("bounds concurrent preparation to avoid decoding an entire album at once", async () => {
    const state = recorder();
    let active = 0;
    let peak = 0;
    const many = Array.from({ length: 12 }, (_, i) => ({
      jobId: String(i),
      prepare: async () => {
        active += 1;
        peak = Math.max(peak, active);
        await new Promise((resolve) => setTimeout(resolve, 1));
        active -= 1;
        return request;
      },
    }));
    await runExportBatch(many, {
      ...state, listen: async () => () => {},
      exportBatch: async (requests) => requests.map(({ jobId }) => ({ jobId, outputPath: "/out.jpg" })),
    });
    expect(peak).toBeGreaterThan(1);
    expect(peak).toBeLessThanOrEqual(4);
    expect([...state.jobs.values()].every((job) => job.status === "done")).toBe(true);
  });
});
