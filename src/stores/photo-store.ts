import { create } from "zustand";
import { persist } from "zustand/middleware";
import type {
  ExifData,
  ImportedPhoto,
  Photo,
  PhotoImportError,
  PhotoPreviewData,
} from "./types";

type PhotoState = {
  photos: Photo[];
  selectedId: string | null;
  importErrors: PhotoImportError[];
  autoPreviewEnabled: boolean;
  parseQueue: string[];
  addPhotos: (next: ImportedPhoto[]) => void;
  setPreviewLoading: (id: string) => void;
  setPreviewData: (id: string, preview: PhotoPreviewData) => void;
  setPreviewError: (id: string, message: string) => void;
  setExifLoading: (id: string) => void;
  setExifData: (id: string, exif: ExifData) => void;
  setExifError: (id: string, message: string) => void;
  setAutoPreviewEnabled: (enabled: boolean) => void;
  enqueueParse: (ids: string[], front?: boolean) => void;
  dequeueParse: (id: string) => void;
  setImportErrors: (next: PhotoImportError[]) => void;
  removePhoto: (id: string) => void;
  clearAll: () => void;
  select: (id: string | null) => void;
};

export const usePhotoStore = create<PhotoState>()(
  persist(
    (set) => ({
      photos: [],
      selectedId: null,
      importErrors: [],
      autoPreviewEnabled: false,
      parseQueue: [],
      addPhotos: (next) =>
        set((s) => {
          const paths = new Set(s.photos.map((photo) => photo.path));
          const additions = next.filter((photo) => {
            if (paths.has(photo.path)) return false;
            paths.add(photo.path);
            return true;
          }).map((photo) => ({
            ...photo,
            previewStatus: "idle" as const,
            exifStatus: "idle" as const,
          }));
          return additions.length > 0 ? { photos: [...s.photos, ...additions] } : s;
        }),
      setPreviewLoading: (id) =>
        set((s) => ({
          photos: s.photos.map((p) =>
            p.id === id ? { ...p, previewStatus: "loading", previewError: undefined } : p,
          ),
        })),
      setPreviewData: (id, preview) =>
        set((s) => ({
          photos: s.photos.map((p) =>
            p.id === id
              ? {
                  ...p,
                  thumbnailDataUrl: preview.thumbnailDataUrl,
                  width: preview.width,
                  height: preview.height,
                  previewStatus: "ready",
                  previewError: undefined,
                }
              : p,
          ),
        })),
      setPreviewError: (id, message) =>
        set((s) => ({
          photos: s.photos.map((p) =>
            p.id === id ? { ...p, previewStatus: "error", previewError: message } : p,
          ),
        })),
      setExifLoading: (id) =>
        set((s) => ({
          photos: s.photos.map((p) =>
            p.id === id ? { ...p, exifStatus: "loading", exifError: undefined } : p,
          ),
        })),
      setExifData: (id, exif) =>
        set((s) => ({
          photos: s.photos.map((p) =>
            p.id === id ? { ...p, exif, exifStatus: "ready", exifError: undefined } : p,
          ),
        })),
      setExifError: (id, message) =>
        set((s) => ({
          photos: s.photos.map((p) =>
            p.id === id ? { ...p, exifStatus: "error", exifError: message } : p,
          ),
        })),
      setAutoPreviewEnabled: (enabled) => set({ autoPreviewEnabled: enabled }),
      enqueueParse: (ids, front = false) =>
        set((s) => {
          const photoIds = new Set(s.photos.map((photo) => photo.id));
          const ordered = front ? [...ids, ...s.parseQueue] : [...s.parseQueue, ...ids];
          const parseQueue = [...new Set(ordered)].filter((id) => photoIds.has(id));
          return parseQueue.length === s.parseQueue.length && parseQueue.every((id, index) => id === s.parseQueue[index])
            ? s
            : { parseQueue };
        }),
      dequeueParse: (id) =>
        set((s) => ({
          parseQueue: s.parseQueue.filter((queuedId) => queuedId !== id),
        })),
      setImportErrors: (next) => set({ importErrors: next }),
      removePhoto: (id) =>
        set((s) => ({
          photos: s.photos.filter((p) => p.id !== id),
          parseQueue: s.parseQueue.filter((queuedId) => queuedId !== id),
          selectedId: s.selectedId === id ? null : s.selectedId,
        })),
      clearAll: () => set({ photos: [], parseQueue: [], selectedId: null, importErrors: [] }),
      select: (id) => set({ selectedId: id }),
    }),
    {
      name: "painting-box-photo-config",
      partialize: (state) => ({
        autoPreviewEnabled: state.autoPreviewEnabled,
      }),
    },
  ),
);
