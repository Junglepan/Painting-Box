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
  checkedIds: string[];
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
  parsePhotos: (ids: string[]) => void;
  dequeueParse: (id: string) => void;
  setImportErrors: (next: PhotoImportError[]) => void;
  removePhoto: (id: string) => void;
  removePhotos: (ids: string[]) => void;
  setChecked: (ids: string[]) => void;
  toggleChecked: (id: string) => void;
  clearAll: () => void;
  select: (id: string | null) => void;
};

export const usePhotoStore = create<PhotoState>()(
  persist(
    (set, get) => ({
      photos: [],
      selectedId: null,
      checkedIds: [],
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
      parsePhotos: (ids) =>
        set((s) => {
          const byId = new Map(s.photos.map((photo) => [photo.id, photo]));
          const queuedIds = new Set(s.parseQueue);
          const nextIds = [...new Set(ids)].filter((id) => {
            const photo = byId.get(id);
            return photo && !queuedIds.has(id) &&
              photo.previewStatus !== "loading" && photo.exifStatus !== "loading" &&
              (photo.previewStatus !== "ready" || photo.exifStatus !== "ready");
          });
          if (nextIds.length === 0) return s;
          const requested = new Set(nextIds);
          return {
            photos: s.photos.map((photo) => {
              if (!requested.has(photo.id)) return photo;
              if (photo.previewStatus !== "error" && photo.exifStatus !== "error") return photo;
              return {
                ...photo,
                ...(photo.previewStatus === "error" ? { previewStatus: "idle" as const, previewError: undefined } : {}),
                ...(photo.exifStatus === "error" ? { exifStatus: "idle" as const, exifError: undefined } : {}),
              };
            }),
            parseQueue: [...s.parseQueue, ...nextIds],
          };
        }),
      dequeueParse: (id) =>
        set((s) => ({
          parseQueue: s.parseQueue.filter((queuedId) => queuedId !== id),
        })),
      setImportErrors: (next) => set({ importErrors: next }),
      removePhoto: (id) => get().removePhotos([id]),
      removePhotos: (ids) =>
        set((s) => {
          const removed = new Set(ids);
          return {
            photos: s.photos.filter((photo) => !removed.has(photo.id)),
            parseQueue: s.parseQueue.filter((id) => !removed.has(id)),
            checkedIds: s.checkedIds.filter((id) => !removed.has(id)),
            selectedId: s.selectedId && removed.has(s.selectedId) ? null : s.selectedId,
          };
        }),
      setChecked: (ids) =>
        set((s) => {
          const existing = new Set(s.photos.map((photo) => photo.id));
          return { checkedIds: [...new Set(ids)].filter((id) => existing.has(id)) };
        }),
      toggleChecked: (id) =>
        set((s) => {
          if (!s.photos.some((photo) => photo.id === id)) return s;
          return {
            checkedIds: s.checkedIds.includes(id)
              ? s.checkedIds.filter((checkedId) => checkedId !== id)
              : [...s.checkedIds, id],
          };
        }),
      clearAll: () => set({ photos: [], parseQueue: [], selectedId: null, checkedIds: [], importErrors: [] }),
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
