import { getDB } from "./db";
import { ImportError } from "./validate";
import type { VideoStorageKind } from "./types";

const DIR = "videos";

function opfsAvailable(): boolean {
  return typeof navigator !== "undefined" && typeof navigator.storage?.getDirectory === "function";
}

async function videosDir(create: boolean) {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle(DIR, { create });
}

function isQuotaError(e: unknown) {
  return e instanceof DOMException && (e.name === "QuotaExceededError" || e.code === 22);
}

/**
 * Copies the picked file into app-private storage so the project can be reopened later
 * (Android Chrome has no persistent file handles). Streams in chunks so a large video is
 * never fully loaded into RAM. Prefers OPFS, falls back to a Blob in IndexedDB.
 */
export async function saveVideo(
  projectId: string,
  file: Blob,
  onProgress?: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<VideoStorageKind> {
  if (opfsAvailable()) {
    let fh: FileSystemFileHandle | null = null;
    try {
      const dir = await videosDir(true);
      fh = await dir.getFileHandle(projectId, { create: true });
      if (typeof fh.createWritable !== "function") throw new Error("createWritable unsupported");
      const writable = await fh.createWritable();
      try {
        const reader = file.stream().getReader();
        let written = 0;
        for (;;) {
          if (signal?.aborted) throw new ImportError("cancelled", "Import cancelled.");
          const { done, value } = await reader.read();
          if (done) break;
          await writable.write(value);
          written += value.byteLength;
          onProgress?.(file.size ? written / file.size : 1);
        }
        await writable.close();
      } catch (e) {
        await writable.abort().catch(() => {});
        throw e;
      }
      // Verify the copy: a short write would silently corrupt the project.
      const stored = await fh.getFile();
      if (stored.size !== file.size) {
        throw new ImportError("storage-failed", `Saved copy is incomplete (${stored.size} of ${file.size} bytes).`);
      }
      return "opfs";
    } catch (e) {
      await deleteVideo(projectId, "opfs").catch(() => {});
      if (e instanceof ImportError) throw e;
      if (isQuotaError(e)) throw new ImportError("no-space", "Phone storage is full. Free up space and try again.");
      // OPFS present but unusable (old Android WebView, private mode…): fall through to IndexedDB.
      console.warn("OPFS save failed, falling back to IndexedDB:", e);
    }
  }

  try {
    onProgress?.(0);
    await getDB().videoBlobs.put({ projectId, blob: file });
    onProgress?.(1);
    return "idb-blob";
  } catch (e) {
    if (isQuotaError(e) || (e as { inner?: unknown })?.inner && isQuotaError((e as { inner: unknown }).inner)) {
      throw new ImportError("no-space", "Phone storage is full. Free up space and try again.");
    }
    throw new ImportError("storage-failed", `Could not save the video: ${(e as Error).message ?? e}`);
  }
}

/** Returns the stored video, or null if it is missing (deleted, evicted, storage cleared). */
export async function loadVideo(projectId: string, kind: VideoStorageKind): Promise<Blob | null> {
  if (kind === "opfs") {
    if (!opfsAvailable()) return null;
    try {
      const dir = await videosDir(false);
      const fh = await dir.getFileHandle(projectId);
      const f = await fh.getFile();
      return f.size > 0 ? f : null;
    } catch {
      return null;
    }
  }
  const row = await getDB().videoBlobs.get(projectId);
  return row?.blob ?? null;
}

export async function deleteVideo(projectId: string, kind: VideoStorageKind): Promise<void> {
  if (kind === "opfs") {
    if (!opfsAvailable()) return;
    try {
      const dir = await videosDir(false);
      await dir.removeEntry(projectId);
    } catch {
      /* already gone */
    }
    return;
  }
  await getDB().videoBlobs.delete(projectId);
}
