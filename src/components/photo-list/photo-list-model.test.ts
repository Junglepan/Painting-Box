import { describe, expect, test } from "bun:test";
import { EMPTY_EXIF, type ExportJob, type Photo } from "@/stores/types";
import {
  buildPhotoListModel,
  filterPhotos,
  isParseable,
  PHOTO_FILTER_GROUPS,
  rangeSelection,
  updateVisibleSelection,
} from "./photo-list-model";

function photo(id: string, patch: Partial<Photo> = {}): Photo {
  return { id, path: `/${id}.jpg`, previewStatus: "idle", exifStatus: "idle", ...patch };
}

function job(photoId: string, status: ExportJob["status"], id = `${photoId}-${status}`): ExportJob {
  return { id, photoId, status, progress: status === "done" ? 100 : 0 };
}

describe("photo list status model", () => {
  test("counts and filters parse and export states independently", () => {
    const photos = [
      photo("idle"),
      photo("queued"),
      photo("loading", { previewStatus: "loading", exifStatus: "error" }),
      photo("ready", { previewStatus: "ready", exifStatus: "ready", exif: EMPTY_EXIF }),
      photo("failed", { previewStatus: "error", exifStatus: "ready" }),
      photo("partial", { previewStatus: "ready" }),
    ];
    const jobs = [job("idle", "queued"), job("ready", "done"), job("failed", "done"), job("partial", "skipped"), job("loading", "error")];
    const model = buildPhotoListModel(photos, jobs, ["queued", "not-imported"]);
    expect(model.counts).toEqual({
      all: 6, "parse-idle": 2, "parse-active": 2, "parse-ready": 1, "parse-error": 1,
      "export-idle": 1, "export-active": 1, "export-done": 2, "export-skipped": 1, "export-error": 1,
    });
    expect(filterPhotos(photos, model, "parse-error").map((item) => item.id)).toEqual(["failed"]);
    expect(filterPhotos(photos, model, "export-done").map((item) => item.id)).toEqual(["ready", "failed"]);
    expect(filterPhotos(photos, model, "parse-ready").map((item) => item.id)).toEqual(["ready"]);
    expect(filterPhotos(photos, model, "all")).toEqual(photos);
    expect(model.byId.has("not-imported")).toBe(false);
  });

  test("uses the latest terminal export result instead of an older failure", () => {
    const photos = [photo("a"), photo("b"), photo("c")];
    const latestA = job("a", "done", "a-2");
    const latestB = job("b", "skipped", "b-2");
    const latestC = job("c", "error", "c-2");
    const model = buildPhotoListModel(photos, [job("a", "error"), job("b", "done"), latestA, latestB, job("c", "done"), latestC], []);
    expect(model.byId.get("a")).toMatchObject({ exportStatus: "done", latestJob: latestA, active: false });
    expect(model.byId.get("b")).toMatchObject({ exportStatus: "skipped", latestJob: latestB, active: false });
    expect(model.byId.get("c")).toMatchObject({ exportStatus: "error", latestJob: latestC, active: false });
  });

  test.each(["queued", "running"] as const)("keeps %s exports protected even if a later terminal job exists", (status) => {
    const latest = job("a", "done", "new-done");
    const model = buildPhotoListModel([photo("a")], [job("a", status), latest], []);
    expect(model.byId.get("a")).toMatchObject({ exportStatus: "active", active: true, latestJob: latest });
    expect(model.counts["export-active"]).toBe(1);
    expect(model.counts["export-done"]).toBe(0);
  });

  test("queued parsing takes priority over stale failures and ignores unrelated export history", () => {
    const model = buildPhotoListModel([photo("a", { previewStatus: "error" })], [job("removed", "running")], ["a"]);
    expect(model.byId.get("a")).toMatchObject({ parseStatus: "active", exportStatus: "idle", active: false });
    expect(model.counts.all).toBe(1);
    expect(model.counts["parse-active"]).toBe(1);
    expect(model.byId.has("removed")).toBe(false);
  });

  test("empty lists expose zero counts and all filter options exactly once", () => {
    const model = buildPhotoListModel([], [job("removed", "done")], []);
    expect(Object.values(model.counts).every((count) => count === 0)).toBe(true);
    const options = PHOTO_FILTER_GROUPS.flatMap((group) => group.options.map((option) => option.value));
    expect(options.length).toBe(9);
    expect(new Set(options).size).toBe(9);
    for (const filter of options) expect(filterPhotos([], model, filter)).toEqual([]);
  });
});

describe("parse eligibility", () => {
  test.each([
    { previewStatus: "idle", exifStatus: "idle", expected: true },
    { previewStatus: "ready", exifStatus: "error", expected: true },
    { previewStatus: "error", exifStatus: "ready", expected: true },
    { previewStatus: "error", exifStatus: "error", expected: true },
    { previewStatus: "ready", exifStatus: "ready", expected: false },
    { previewStatus: "loading", exifStatus: "error", expected: false },
    { previewStatus: "idle", exifStatus: "loading", expected: false },
  ] as const)("$previewStatus / $exifStatus is parseable: $expected", ({ expected, ...statuses }) => {
    expect(isParseable(photo("a", statuses), false)).toBe(expected);
    expect(isParseable(photo("a", statuses), true)).toBe(false);
  });
});

describe("visible photo selection", () => {
  test("select all adds visible photos once and retains hidden selections", () => {
    expect(updateVisibleSelection(["hidden", "b"], ["a", "b", "c", "a"], "all")).toEqual(["hidden", "b", "a", "c"]);
  });

  test("clear visible preserves hidden selections", () => {
    expect(updateVisibleSelection(["hidden", "a", "c"], ["a", "b", "c"], "none")).toEqual(["hidden"]);
  });

  test("invert toggles visible membership once without touching hidden photos", () => {
    expect(updateVisibleSelection(["hidden", "a", "c"], ["a", "b", "c", "b"], "invert")).toEqual(["hidden", "b"]);
  });

  test("empty results never select or deselect hidden photos", () => {
    for (const mode of ["all", "none", "invert"] as const) {
      expect(updateVisibleSelection(["hidden"], [], mode)).toEqual(["hidden"]);
    }
  });

  test("range selection follows the visible order and includes both endpoints", () => {
    expect(rangeSelection(["hidden", "e"], ["a", "b", "c", "d", "e"], "d", "b", true)).toEqual(["hidden", "e", "b", "c", "d"]);
  });

  test("range deselection retains hidden and out-of-range photos", () => {
    expect(rangeSelection(["hidden", "a", "b", "c", "d"], ["a", "b", "c", "d"], "b", "c", false)).toEqual(["hidden", "a", "d"]);
  });

  test("a filtered-out anchor falls back to only the current target", () => {
    expect(rangeSelection(["hidden"], ["b", "c"], "a", "c", true)).toEqual(["hidden", "c"]);
    expect(rangeSelection(["hidden", "c"], ["b", "c"], null, "c", false)).toEqual(["hidden"]);
  });

  test("a missing target cannot create a phantom selection", () => {
    expect(rangeSelection(["hidden"], ["a", "b"], "a", "removed", true)).toEqual(["hidden"]);
  });
});
