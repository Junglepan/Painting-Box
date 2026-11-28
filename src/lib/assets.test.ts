import { describe, expect, test } from "bun:test";
import { createSampleImageLoader, publicAssetUrl } from "./assets";

describe("public assets", () => {
  test("resolves sample and catalog paths under the deployment base", () => {
    expect(publicAssetUrl("/images/preview-default.jpg", "/Painting-Box/")).toBe("/Painting-Box/images/preview-default.jpg");
    expect(publicAssetUrl("/brand-logos/老蛙-white.svg", "/Painting-Box/")).toBe("/Painting-Box/brand-logos/老蛙-white.svg");
    expect(publicAssetUrl("/images/preview-default.jpg", "/")).toBe("/images/preview-default.jpg");
  });

  test("shares one in-flight read across thirteen cards and later template switches", async () => {
    let reads = 0;
    let complete: ((image: string) => void) | undefined;
    const load = createSampleImageLoader(() => {
      reads++;
      return new Promise<string>((resolve) => { complete = resolve; });
    });
    const pending = Array.from({ length: 13 }, () => load());
    expect(reads).toBe(1);
    complete?.("data:image/jpeg;base64,cGhvdG8=");
    expect(await Promise.all(pending)).toEqual(Array(13).fill("data:image/jpeg;base64,cGhvdG8="));
    expect(await load()).toBe("data:image/jpeg;base64,cGhvdG8=");
    expect(reads).toBe(1);
  });

  test.each(["empty", "rejection"] as const)("allows retry after a %s load failure", async (failure) => {
    let reads = 0;
    const load = createSampleImageLoader(async () => {
      if (++reads === 1) {
        if (failure === "rejection") throw new Error("network unavailable");
        return null;
      }
      return "data:image/jpeg;base64,cGhvdG8=";
    });
    expect(await load()).toBeNull();
    expect(await load()).toBe("data:image/jpeg;base64,cGhvdG8=");
    expect(reads).toBe(2);
  });
});
