import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as photoStoreModule from "@/stores/photo-store";
import type { Photo } from "@/stores/types";
import { PreviewPane } from "./preview-pane";

const initialState = photoStoreModule.usePhotoStore.getState();
let restoreStore: (() => void) | undefined;
afterEach(() => { restoreStore?.(); });

function renderPhotoPreview(photo: Photo) {
  const state = { ...initialState, photos: [photo], selectedId: photo.id };
  const store = spyOn(photoStoreModule, "usePhotoStore").mockImplementation((selector) => selector ? selector(state) : state);
  restoreStore = () => store.mockRestore();
  return renderToStaticMarkup(createElement(PreviewPane));
}

describe("photo preview feedback", () => {
  test("shows the actual failure instead of an endless loading skeleton", () => {
    const html = renderPhotoPreview({
      id: "broken", path: "/broken.jpg", previewStatus: "error",
      previewError: "无法读取照片", exifStatus: "error",
    });
    expect(html).toContain("无法读取照片");
    expect(html).toContain('role="alert"');
    expect(html).not.toContain("animate-pulse");
  });

  test("provides a fallback for a failure without a message", () => {
    expect(renderPhotoPreview({
      id: "broken", path: "/broken.jpg", previewStatus: "error", exifStatus: "ready",
    })).toContain("预览生成失败");
  });

  test.each(["idle", "loading"] as const)("announces %s preview loading in Chinese", (previewStatus) => {
    const html = renderPhotoPreview({ id: "pending", path: "/photo.jpg", previewStatus, exifStatus: "idle" });
    expect(html).toContain("正在生成预览");
    expect(html).toContain('role="status"');
    expect(html).not.toContain('role="alert"');
  });
});
