import { describe, expect, test } from "bun:test";
import { preparePhotoForExport } from "./prepare";
import { EMPTY_EXIF, type Photo } from "@/stores/types";
import { buildWatermarkSvgTemplate } from "@/lib/watermark/svg/templates";
import { getTemplateDefaults } from "@/stores/template-store";

const photo: Photo = { id: "a", path: "/portrait.jpg", previewStatus: "idle", exifStatus: "idle" };
const preview = { width: 3000, height: 4000, thumbnailDataUrl: "data:image/jpeg;base64,AA==" };
const exif = { ...EMPTY_EXIF, camera: { make: "Canon", model: "EOS R5" } };

describe("export photo preparation", () => {
  test("loads original dimensions and EXIF before composing an unparsed portrait", async () => {
    const prepared = await preparePhotoForExport(photo, {
      loadPreview: async () => preview,
      loadExif: async () => exif,
    });
    const defaults = getTemplateDefaults("classic-bottom");
    const svg = buildWatermarkSvgTemplate(prepared, "classic-bottom", defaults.frameParams, defaults.config);
    expect(prepared.width).toBe(3000);
    expect(prepared.height).toBe(4000);
    expect(prepared.exif).toEqual(exif);
    expect(svg).toContain('width="3000" height="4500"');
    expect(svg?.toLowerCase()).toContain("eos r5");
  });

  test("reuses ready metadata, including a successfully parsed photo without EXIF", async () => {
    const ready = { ...photo, ...preview, exif: EMPTY_EXIF, previewStatus: "ready" as const, exifStatus: "ready" as const };
    const unexpected = async (): Promise<never> => { throw new Error("unexpected reload"); };
    expect(await preparePhotoForExport(ready, { loadPreview: unexpected, loadExif: unexpected })).toEqual(ready);
  });

  test("rejects failed image reads instead of exporting with placeholder geometry", async () => {
    await expect(preparePhotoForExport(photo, {
      loadPreview: async () => { throw new Error("无法读取照片"); },
      loadExif: async () => EMPTY_EXIF,
    })).rejects.toThrow("无法读取照片");
  });

  test("rejects failed metadata reads instead of silently removing the watermark", async () => {
    await expect(preparePhotoForExport(photo, {
      loadPreview: async () => preview,
      loadExif: async () => { throw new Error("EXIF 读取失败"); },
    })).rejects.toThrow("EXIF 读取失败");
  });
});
