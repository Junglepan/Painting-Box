import { describe, expect, test } from "bun:test";

import { toTauriExportRequest } from "./photos";
import { getTemplateDefaults, useTemplateStore } from "@/stores/template-store";
import { EMPTY_EXIF } from "@/stores/types";

describe("tauri photo commands", () => {
  test.each(["skip", "overwrite", "rename"] as const)("preserves the %s disk conflict policy at the IPC boundary", (conflictStrategy) => {
    const request = toTauriExportRequest({
      photoPath: "/input.jpg",
      outputPath: "/output.jpg",
      protectedSourcePaths: ["/input.jpg"],
      templateKind: "classic-bottom",
      ...getTemplateDefaults("classic-bottom"),
      exportQuality: 92,
      conflictStrategy,
    });
    expect(request.conflictStrategy).toBe(conflictStrategy);
    expect(request.protectedSourcePaths).toEqual(["/input.jpg"]);
  });

  test("nests export quality inside frame params for Rust deserialization", () => {
    const frameParams = useTemplateStore.getState().frameParams;

    const request = toTauriExportRequest({
      photoPath: "/tmp/input.jpg",
      outputPath: "/tmp/output.jpg",
      protectedSourcePaths: ["/tmp/input.jpg", "/tmp/another-photo.jpg"],
      templateKind: "classic-bottom",
      frameParams,
      exif: EMPTY_EXIF,
      config: {
        showLogo: true,
        showCamera: true,
        showLens: false,
        showParams: true,
      },
      exportQuality: 87,
    });

    expect(request.exportQuality).toBeUndefined();
    expect(request.frameParams.exportQuality).toBe(87);
    expect(request.protectedSourcePaths).toEqual(["/tmp/input.jpg", "/tmp/another-photo.jpg"]);
  });
});
