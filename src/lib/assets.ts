export function publicAssetUrl(path: string, base = import.meta.env?.BASE_URL ?? "/"): string {
  return `${base.replace(/\/$/, "")}/${path.replace(/^\//, "")}`;
}

export function createSampleImageLoader(read: () => Promise<string | null>) {
  let pending: Promise<string | null> | undefined;
  return () => {
    pending ??= read().catch(() => null).then((image) => {
      if (!image) pending = undefined;
      return image;
    });
    return pending;
  };
}

export const loadSampleImage = createSampleImageLoader(async () => {
  const response = await fetch(publicAssetUrl("/images/preview-default.jpg"));
  if (!response.ok) return null;
  const blob = await response.blob();
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("默认预览图加载失败"));
    reader.readAsDataURL(blob);
  });
});
