import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as photoModule from "@/stores/photo-store";
import * as exportModule from "@/stores/export-store";
import { PhotoList } from "./photo-list";
import type { Photo, ExportJob } from "@/stores/types";

const initialPhoto = photoModule.usePhotoStore.getState();
const initialExport = exportModule.useExportStore.getState();
const restores: (() => void)[] = [];
afterEach(() => { for (const restore of restores.splice(0)) restore(); });

function renderList(photos: Photo[], checkedIds: string[] = [], jobs: ExportJob[] = []) {
  const photoState = { ...initialPhoto, photos, checkedIds, parseQueue: [], selectedId: null, importErrors: [], autoPreviewEnabled: false };
  const exportState = { ...initialExport, jobs };
  const photoSpy = spyOn(photoModule, "usePhotoStore").mockImplementation((selector) => selector ? selector(photoState) : photoState);
  const exportSpy = spyOn(exportModule, "useExportStore").mockImplementation((selector) => selector ? selector(exportState) : exportState);
  restores.push(() => photoSpy.mockRestore(), () => exportSpy.mockRestore());
  return renderToStaticMarkup(createElement(PhotoList));
}
const photos: Photo[] = [
  { id: "a", path: "C:\\photos\\旅行.jpg", previewStatus: "idle", exifStatus: "idle" },
  { id: "b", path: "/photos/b.jpg", previewStatus: "ready", exifStatus: "ready", width: 3000, height: 2000 },
];

describe("photo list batch interaction markup", () => {
  test("offers independent status groups and named selection controls", () => {
    const html = renderList(photos);
    expect(html).toContain('aria-label="按状态筛选照片"');
    expect(html).toContain('label="解析状态"');
    expect(html).toContain('label="导出状态"');
    expect(html).toContain('aria-label="选择 旅行.jpg"');
    expect(html).toContain('aria-label="全选当前结果"');
    expect(html).toContain('aria-label="预览 旅行.jpg"');
  });

  test("keeps the checked count visible without changing the preview", () => {
    const html = renderList(photos, ["a", "b"]);
    expect(html).toContain("已选 2 张");
    expect(html).toContain('aria-label="导出选中照片"');
    expect(html).toContain('aria-label="移除选中照片"');
    expect(html).toContain('aria-label="解析选中照片"');
    expect((html.match(/ checked=""/g) ?? []).length).toBeGreaterThanOrEqual(2);
  });

  test("protects queued exports from single-row removal and clear-all", () => {
    const html = renderList(photos, ["a"], [{ id: "job", photoId: "a", status: "queued", progress: 0 }]);
    expect(html).toMatch(/<button[^>]*aria-label="移除 旅行.jpg"[^>]*disabled=""/);
    expect(html).toMatch(/<button[^>]*aria-label="清空列表"[^>]*disabled=""/);
    expect(html).toContain("导出中的照片暂不能移除");
  });

  test("exposes parse failure details and a retry action", () => {
    const html = renderList([{ ...photos[0], previewStatus: "error", previewError: "文件读取失败" }]);
    expect(html).toContain("文件读取失败");
    expect(html).toContain('aria-label="重新解析 旅行.jpg"');
  });
});
