import type { ExifData, Photo, PhotoPreviewData } from "@/stores/types";
import { loadPhotoExif, loadPhotoPreview } from "@/lib/tauri/photos";

type PhotoLoaders = {
  loadPreview: (path: string) => Promise<PhotoPreviewData>;
  loadExif: (path: string) => Promise<ExifData>;
};

export async function preparePhotoForExport(
  photo: Photo,
  loaders: PhotoLoaders = { loadPreview: loadPhotoPreview, loadExif: loadPhotoExif },
): Promise<Photo> {
  const [preview, exif] = await Promise.all([
    photo.previewStatus === "ready" && photo.width && photo.height
      ? Promise.resolve({ width: photo.width, height: photo.height, thumbnailDataUrl: photo.thumbnailDataUrl })
      : loaders.loadPreview(photo.path),
    photo.exifStatus === "ready" && photo.exif
      ? Promise.resolve(photo.exif)
      : loaders.loadExif(photo.path),
  ]);
  return { ...photo, ...preview, exif, previewStatus: "ready", exifStatus: "ready" };
}
