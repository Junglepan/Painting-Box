import { beforeEach, describe, expect, test } from "bun:test";
import { usePhotoStore } from "./photo-store";

beforeEach(() => {
  usePhotoStore.setState({ photos: [], selectedId: null, parseQueue: [], importErrors: [] });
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
