import { describe, expect, test } from "bun:test";

import {
  buildBatchExportPath,
  buildBatchExportPlan,
  defaultSingleExportPath,
  renamedExportPath,
} from "./paths";

describe("export paths", () => {
  test("uses _painting_box as the default single export suffix", () => {
    expect(defaultSingleExportPath("/photos/PBK_001.NEF", "jpg")).toBe(
      "/photos/PBK_001_painting_box.jpg",
    );
  });

  test("builds batch export paths under the selected output directory", () => {
    expect(buildBatchExportPath("/exports/", "/photos/PBK_001.NEF", "png")).toBe(
      "/exports/PBK_001_painting_box.png",
    );
  });

  test("adds numeric suffix after the default export suffix when renaming", () => {
    expect(renamedExportPath("/exports/PBK_001_painting_box.jpg", 2)).toBe(
      "/exports/PBK_001_painting_box_2.jpg",
    );
  });

  test("submits previously exported photos so skip checks the actual destination on disk", () => {
    const plan = buildBatchExportPlan({
      photos: [
        { id: "a", path: "/photos/a.jpg" },
        { id: "b", path: "/photos/b.jpg" },
      ],
      exported: [{ photoId: "a", outputPath: "/exports/a_painting_box.jpg" }],
      outputDir: "/exports",
      format: "jpg",
      conflictStrategy: "skip",
    });

    expect(plan.map((item) => ({ id: item.photo.id, path: item.outputPath }))).toEqual([
      { id: "a", path: "/exports/a_painting_box.jpg" },
      { id: "b", path: "/exports/b_painting_box.jpg" },
    ]);
  });

  test.each([
    ["/another", "jpg", "/another/a_painting_box.jpg"],
    ["/exports", "png", "/exports/a_painting_box.png"],
  ] as const)("skip still exports to a new destination or format: %s %s", (outputDir, format, expectedPath) => {
    const plan = buildBatchExportPlan({
      photos: [{ id: "a", path: "/photos/a.jpg" }],
      exported: [{ photoId: "a", outputPath: "/exports/a_painting_box.jpg" }],
      outputDir, format, conflictStrategy: "skip",
    });
    expect(plan.map((item) => item.outputPath)).toEqual([expectedPath]);
  });

  test("renames already exported photos in batch plan", () => {
    const plan = buildBatchExportPlan({
      photos: [{ id: "a", path: "/photos/a.jpg" }],
      exported: [{ photoId: "a" }],
      outputDir: "/exports",
      format: "jpg",
      conflictStrategy: "rename",
    });

    expect(plan[0].outputPath).toBe("/exports/a_painting_box_1.jpg");
  });

  test.each(["skip", "overwrite", "rename"] as const)("%s never assigns two photos the same output", (conflictStrategy) => {
    const plan = buildBatchExportPlan({
      photos: [{ id: "a", path: "/trip/IMG.jpg" }, { id: "b", path: "/other/img.png" }],
      exported: [], outputDir: "/exports", format: "jpg", conflictStrategy,
    });
    expect(plan.map((item) => item.outputPath)).toEqual([
      "/exports/IMG_painting_box.jpg", "/exports/img_painting_box_1.jpg",
    ]);
  });

  test("rename avoids all previously exported suffixes", () => {
    const plan = buildBatchExportPlan({
      photos: [{ id: "a", path: "/photos/a.jpg" }],
      exported: [
        { photoId: "a", outputPath: "/exports/a_painting_box.jpg" },
        { photoId: "a", outputPath: "/exports/a_painting_box_1.jpg" },
      ],
      outputDir: "/exports", format: "jpg", conflictStrategy: "rename",
    });
    expect(plan[0].outputPath).toBe("/exports/a_painting_box_2.jpg");
  });

  test("overwrite reuses its own output but preserves another photo's output", () => {
    const plan = buildBatchExportPlan({
      photos: [{ id: "a", path: "/trip/a.jpg" }, { id: "b", path: "/other/a.jpg" }],
      exported: [{ photoId: "a", outputPath: "/exports/a_painting_box.jpg" }],
      outputDir: "/exports", format: "jpg", conflictStrategy: "overwrite",
    });
    expect(plan.map((item) => item.outputPath)).toEqual([
      "/exports/a_painting_box.jpg", "/exports/a_painting_box_1.jpg",
    ]);
  });

  test("never assigns an imported source path as an output", () => {
    const plan = buildBatchExportPlan({
      photos: [{ id: "a", path: "/photos/a.jpg" }, { id: "b", path: "/photos/a_painting_box.jpg" }],
      exported: [], outputDir: "/photos", format: "jpg", conflictStrategy: "overwrite",
    });
    expect(plan[0].outputPath).toBe("/photos/a_painting_box_1.jpg");
  });

  test.each(["skip", "overwrite", "rename"] as const)("%s protects unselected sources when exporting a subset", (conflictStrategy) => {
    const plan = buildBatchExportPlan({
      photos: [{ id: "a", path: "/photos/a.jpg" }],
      protectedSourcePaths: ["/photos/a.jpg", "/exports/a_painting_box.jpg"],
      exported: [], outputDir: "/exports", format: "jpg", conflictStrategy,
    });
    expect(plan.map((item) => [item.photo.id, item.outputPath])).toEqual([
      ["a", "/exports/a_painting_box_1.jpg"],
    ]);
  });

  test("protects unselected Windows sources case-insensitively", () => {
    const plan = buildBatchExportPlan({
      photos: [{ id: "a", path: "C:\\photos\\IMG.jpg" }],
      protectedSourcePaths: ["c:\\EXPORTS\\img_painting_box.jpg"],
      exported: [], outputDir: "C:/exports", format: "jpg", conflictStrategy: "overwrite",
    });
    expect(plan[0].outputPath).toBe("C:/exports/IMG_painting_box_1.jpg");
  });

  test("compares Windows history paths regardless of separator and case", () => {
    const plan = buildBatchExportPlan({
      photos: [{ id: "a", path: "C:\\photos\\IMG.jpg" }],
      exported: [{ photoId: "b", outputPath: "C:\\exports\\img_painting_box.jpg" }],
      outputDir: "C:/exports", format: "jpg", conflictStrategy: "skip",
    });
    expect(plan[0].outputPath).toBe("C:/exports/IMG_painting_box_1.jpg");
  });

  test("protects other imported sources when exporting to a Windows drive root", () => {
    const plan = buildBatchExportPlan({
      photos: [{ id: "a", path: "C:\\a.jpg" }, { id: "b", path: "C:\\a_painting_box.jpg" }],
      exported: [], outputDir: "C:\\", format: "jpg", conflictStrategy: "overwrite",
    });
    expect(plan[0].outputPath).toBe("C:/a_painting_box_1.jpg");
  });
});
