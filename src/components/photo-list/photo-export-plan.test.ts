import { describe, expect, test } from "bun:test";
import { getTemplateDefaults } from "@/stores/template-store";
import type { ExportJob, Photo } from "@/stores/types";
import { prepareBatchPhotoExport, type PhotoExportOptions } from "./photo-export-plan";

const photo = (id: string, path = `/${id}.jpg`): Photo => ({ id, path, previewStatus: "idle", exifStatus: "idle" });
const options = (): PhotoExportOptions => ({
  ...getTemplateDefaults("classic-bottom"), kind: "classic-bottom", quality: 92,
  format: "jpg", conflictStrategy: "overwrite", outputDir: null,
});
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

describe("batch export selection snapshot", () => {
  test("keeps original targets and settings while the directory picker is open", async () => {
    const a = photo("a");
    const b = photo("b");
    const oldSource = photo("old", "/out/a_painting_box.jpg");
    let photos = [a, b, oldSource];
    const chosen = deferred<string | null>();
    const settings = options();
    settings.config.customLines = ["before"];
    const originalSize = settings.frameParams.fontSize;
    const request = prepareBatchPhotoExport([a, b, a], settings, {
      getPhotos: () => photos, getJobs: () => [], chooseDirectory: () => chosen.promise,
    });
    settings.config.customLines[0] = "after";
    settings.frameParams.fontSize = 999;
    settings.format = "png";
    settings.quality = 61;
    settings.conflictStrategy = "skip";
    photos = [{ ...a, width: 5000 }, photo("c"), photo("new", "/out/a_painting_box_1.jpg")];
    chosen.resolve("/out");
    const result = await request;
    expect(result?.items.map((item) => item.photo.id)).toEqual(["a"]);
    expect(result?.items[0].photo.width).toBe(5000);
    expect(result?.items[0].outputPath).toBe("/out/a_painting_box_2.jpg");
    expect(result?.items[0].settings).toMatchObject({
      config: { customLines: ["before"] }, frameParams: { fontSize: originalSize },
      format: "jpg", quality: 92, conflictStrategy: "overwrite", kind: "classic-bottom",
    });
    expect(result?.items[0].protectedSourcePaths).toEqual([
      "/a.jpg", "/b.jpg", "/out/a_painting_box.jpg", "/c.jpg", "/out/a_painting_box_1.jpg",
    ]);
  });

  test("empty or stale selections never fall back to all photos or open a picker", async () => {
    let calls = 0;
    const deps = {
      getPhotos: () => [photo("a")], getJobs: () => [],
      chooseDirectory: async () => { calls++; return "/out"; },
    };
    expect(await prepareBatchPhotoExport([], options(), deps)).toBeNull();
    expect(await prepareBatchPhotoExport([photo("missing")], options(), deps)).toBeNull();
    expect(calls).toBe(0);
  });

  test("cancelling the directory picker leaves no planned exports", async () => {
    const a = photo("a");
    expect(await prepareBatchPhotoExport([a], options(), {
      getPhotos: () => [a], getJobs: () => [], chooseDirectory: async () => null,
    })).toBeNull();
  });

  test("removing all original targets while choosing a directory produces no work", async () => {
    const a = photo("a");
    let photos = [a];
    const chosen = deferred<string | null>();
    const request = prepareBatchPhotoExport([a], options(), {
      getPhotos: () => photos, getJobs: () => [], chooseDirectory: () => chosen.promise,
    });
    photos = [photo("new")];
    chosen.resolve("/out");
    expect(await request).toBeNull();
  });

  test("uses the default directory and latest export history without opening a picker", async () => {
    const a = photo("a");
    const jobs: ExportJob[] = [{ id: "old", photoId: "other", status: "done", progress: 100, outputPath: "/out/a_painting_box.jpg" }];
    const result = await prepareBatchPhotoExport([a], { ...options(), outputDir: "/out" }, {
      getPhotos: () => [a], getJobs: () => jobs,
      chooseDirectory: async () => { throw new Error("unexpected picker"); },
    });
    expect(result?.items[0].outputPath).toBe("/out/a_painting_box_1.jpg");
    expect(result?.outputDir).toBe("/out");
  });

  test("propagates picker failure for the UI error feedback", async () => {
    const a = photo("a");
    await expect(prepareBatchPhotoExport([a], options(), {
      getPhotos: () => [a], getJobs: () => [],
      chooseDirectory: async () => { throw new Error("选择目录失败"); },
    })).rejects.toThrow("选择目录失败");
  });
});
