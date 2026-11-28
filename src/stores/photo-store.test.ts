import { beforeEach, describe, expect, test } from "bun:test";
import { usePhotoStore } from "./photo-store";
import { EMPTY_EXIF } from "./types";

beforeEach(() => {
  usePhotoStore.setState({ photos: [], selectedId: null, checkedIds: [], parseQueue: [], importErrors: [] });
});

describe("photo import and parse queue", () => {
  test("keeps the first photo for duplicate paths within one import", () => {
    usePhotoStore.getState().addPhotos([
      { id: "a", path: "/a.jpg" },
      { id: "duplicate-a", path: "/a.jpg" },
      { id: "b", path: "/b.jpg" },
    ]);
    expect(usePhotoStore.getState().photos.map((photo) => photo.id)).toEqual(["a", "b"]);
  });

  test("reimporting a path preserves its existing metadata and selection", () => {
    const store = usePhotoStore.getState();
    store.addPhotos([{ id: "a", path: "/a.jpg" }]);
    store.setPreviewData("a", { width: 3000, height: 2000, thumbnailDataUrl: "data:image/jpeg;base64,AA==" });
    store.select("a");
    const original = usePhotoStore.getState().photos[0];
    store.addPhotos([{ id: "duplicate-a", path: "/a.jpg" }, { id: "b", path: "/b.jpg" }]);
    expect(usePhotoStore.getState().photos[0]).toBe(original);
    expect(usePhotoStore.getState().selectedId).toBe("a");
    expect(usePhotoStore.getState().photos.map((photo) => photo.id)).toEqual(["a", "b"]);
  });

  test("auto-preview import IDs cannot leave phantom queue entries after deduplication", () => {
    const store = usePhotoStore.getState();
    store.addPhotos([{ id: "a", path: "/a.jpg" }]);
    const imported = [{ id: "duplicate-a", path: "/a.jpg" }, { id: "b", path: "/b.jpg" }];
    store.addPhotos(imported);
    store.enqueueParse(imported.map((photo) => photo.id));
    expect(usePhotoStore.getState().parseQueue).toEqual(["b"]);
  });

  test("promotes already queued selected photos while preserving the rest of the queue", () => {
    const store = usePhotoStore.getState();
    store.addPhotos(["a", "b", "c", "d"].map((id) => ({ id, path: `/${id}.jpg` })));
    store.enqueueParse(["a", "b", "c"]);
    store.enqueueParse(["c", "d", "c"], true);
    expect(usePhotoStore.getState().parseQueue).toEqual(["c", "d", "a", "b"]);
  });

  test("normal enqueue keeps FIFO order and deduplicates both existing and new entries", () => {
    const store = usePhotoStore.getState();
    store.addPhotos(["a", "b", "c"].map((id) => ({ id, path: `/${id}.jpg` })));
    store.enqueueParse(["a", "b"]);
    store.enqueueParse(["b", "a", "c", "c"]);
    expect(usePhotoStore.getState().parseQueue).toEqual(["a", "b", "c"]);
  });

  test("removed and unknown IDs cannot be requeued by delayed callers", () => {
    const store = usePhotoStore.getState();
    store.addPhotos(["a", "b"].map((id) => ({ id, path: `/${id}.jpg` })));
    store.enqueueParse(["a", "b"]);
    store.select("a");
    store.removePhoto("a");
    store.enqueueParse(["a", "unknown"], true);
    expect(usePhotoStore.getState().parseQueue).toEqual(["b"]);
    expect(usePhotoStore.getState().selectedId).toBeNull();
  });
});


describe("batch photo selection", () => {
  beforeEach(() => {
    usePhotoStore.getState().addPhotos(["a", "b", "c"].map((id) => ({ id, path: `/${id}.jpg` })));
  });

  test("checking photos does not change preview selection or trigger parsing", () => {
    const store = usePhotoStore.getState();
    store.select("a");
    store.setChecked(["c", "b", "c", "missing"]);
    expect(usePhotoStore.getState().checkedIds).toEqual(["c", "b"]);
    expect(usePhotoStore.getState().selectedId).toBe("a");
    expect(usePhotoStore.getState().parseQueue).toEqual([]);
    expect(usePhotoStore.getState().photos.every((photo) => photo.previewStatus === "idle")).toBe(true);
  });

  test("toggle adds and removes existing photos without creating unknown selections", () => {
    const store = usePhotoStore.getState();
    store.toggleChecked("b");
    store.toggleChecked("missing");
    store.toggleChecked("a");
    expect(usePhotoStore.getState().checkedIds).toEqual(["b", "a"]);
    store.toggleChecked("b");
    expect(usePhotoStore.getState().checkedIds).toEqual(["a"]);
  });

  test("batch removal atomically cleans selected photos and pending parse IDs", () => {
    const store = usePhotoStore.getState();
    store.setChecked(["a", "b", "c"]);
    store.select("b");
    store.enqueueParse(["a", "b", "c"]);
    const observed: string[][] = [];
    const unsubscribe = usePhotoStore.subscribe((state) => {
      const existing = new Set(state.photos.map((photo) => photo.id));
      observed.push([...state.checkedIds, ...state.parseQueue, ...(state.selectedId ? [state.selectedId] : [])].filter((id) => !existing.has(id)));
    });
    store.removePhotos(["b", "c", "b", "missing"]);
    unsubscribe();
    expect(observed).toEqual([[]]);
    expect(usePhotoStore.getState().photos.map((photo) => photo.id)).toEqual(["a"]);
    expect(usePhotoStore.getState().checkedIds).toEqual(["a"]);
    expect(usePhotoStore.getState().parseQueue).toEqual(["a"]);
    expect(usePhotoStore.getState().selectedId).toBeNull();
  });

  test("removing unrelated photos retains the preview and successful metadata", () => {
    const store = usePhotoStore.getState();
    store.select("a");
    store.setExifData("a", EMPTY_EXIF);
    const original = usePhotoStore.getState().photos[0];
    store.removePhotos(["b", "c"]);
    expect(usePhotoStore.getState().selectedId).toBe("a");
    expect(usePhotoStore.getState().photos[0]).toBe(original);
  });

  test("single removal and clear all also clean checked IDs", () => {
    const store = usePhotoStore.getState();
    store.setChecked(["a", "b"]);
    store.removePhoto("a");
    expect(usePhotoStore.getState().checkedIds).toEqual(["b"]);
    store.clearAll();
    expect(usePhotoStore.getState().checkedIds).toEqual([]);
    expect(usePhotoStore.getState().photos).toEqual([]);
  });

  test("delayed parsing and checking cannot resurrect removed photos", () => {
    const store = usePhotoStore.getState();
    store.setChecked(["a"]);
    store.removePhotos(["a"]);
    store.setPreviewData("a", { width: 10, height: 20, thumbnailDataUrl: "data:image/png,old" });
    store.setExifData("a", EMPTY_EXIF);
    store.parsePhotos(["a"]);
    store.setChecked(["a", "b"]);
    expect(usePhotoStore.getState().photos.map((photo) => photo.id)).toEqual(["b", "c"]);
    expect(usePhotoStore.getState().checkedIds).toEqual(["b"]);
    expect(usePhotoStore.getState().parseQueue).toEqual([]);
  });
});

describe("batch parse and retry", () => {
  beforeEach(() => {
    usePhotoStore.getState().addPhotos(["a", "b", "c", "d"].map((id) => ({ id, path: `/${id}.jpg` })));
  });

  test("retries only failed stages and retains ready previews and EXIF", () => {
    const store = usePhotoStore.getState();
    store.setPreviewData("a", { width: 400, height: 300, thumbnailDataUrl: "data:image/png,preview" });
    store.setExifError("a", "metadata unreadable");
    store.setPreviewError("b", "preview failed");
    store.setExifData("b", EMPTY_EXIF);
    store.setPreviewError("c", "preview failed");
    store.setExifError("c", "metadata unreadable");
    const originalA = usePhotoStore.getState().photos[0];
    const originalB = usePhotoStore.getState().photos[1];
    store.parsePhotos(["b", "a", "c", "b", "missing"]);
    const state = usePhotoStore.getState();
    expect(state.parseQueue).toEqual(["b", "a", "c"]);
    expect(state.photos[0]).toMatchObject({ previewStatus: "ready", exifStatus: "idle", width: 400, height: 300, thumbnailDataUrl: originalA.thumbnailDataUrl });
    expect(state.photos[0].exifError).toBeUndefined();
    expect(state.photos[1]).toMatchObject({ previewStatus: "idle", exifStatus: "ready", exif: originalB.exif });
    expect(state.photos[1].previewError).toBeUndefined();
    expect(state.photos[2]).toMatchObject({ previewStatus: "idle", exifStatus: "idle" });
    expect(state.photos[2].previewError).toBeUndefined();
    expect(state.photos[2].exifError).toBeUndefined();
    expect(state.photos[3].previewStatus).toBe("idle");
  });

  test("does not reset failed stages while another stage is loading or already queued", () => {
    const store = usePhotoStore.getState();
    store.setPreviewLoading("a");
    store.setExifError("a", "failed");
    store.setExifLoading("b");
    store.setPreviewError("b", "failed");
    store.setPreviewError("c", "failed");
    store.enqueueParse(["c"]);
    const original = usePhotoStore.getState().photos;
    store.parsePhotos(["a", "b", "c", "d"]);
    const state = usePhotoStore.getState();
    expect(state.photos[0]).toBe(original[0]);
    expect(state.photos[1]).toBe(original[1]);
    expect(state.photos[2]).toBe(original[2]);
    expect(state.parseQueue).toEqual(["c", "d"]);
  });

  test("parses only requested pending photos and skips already complete photos", () => {
    const store = usePhotoStore.getState();
    store.setPreviewData("b", { width: 10, height: 20, thumbnailDataUrl: "data:image/png,preview" });
    store.setExifData("b", EMPTY_EXIF);
    store.parsePhotos(["a", "b", "missing", "a"]);
    store.parsePhotos(["a"]);
    expect(usePhotoStore.getState().parseQueue).toEqual(["a"]);
    expect(usePhotoStore.getState().photos[1].previewStatus).toBe("ready");
  });
});
