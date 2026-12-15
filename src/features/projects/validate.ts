/** Pure checks run before a video is imported. */

export const VIDEO_EXTENSIONS = ["mp4", "m4v", "mov", "webm", "mkv", "3gp", "3g2", "avi", "ts", "mts"] as const;

/** Headroom kept free after import so the browser and later exports still have space. */
export const STORAGE_HEADROOM_BYTES = 200 * 1024 * 1024;

/** Above this length, on-device transcription becomes very slow on phones: we warn, not block. */
export const LONG_VIDEO_WARNING_SEC = 10 * 60;

export interface FileInfo {
  name: string;
  type: string;
  size: number;
}

export class ImportError extends Error {
  constructor(
    public readonly code:
      | "not-video"
      | "empty"
      | "no-space"
      | "unsupported-format"
      | "no-video-track"
      | "storage-failed"
      | "cancelled",
    message: string,
  ) {
    super(message);
    this.name = "ImportError";
  }
}

export function extensionOf(name: string): string {
  const i = name.lastIndexOf(".");
  return i > -1 ? name.slice(i + 1).toLowerCase() : "";
}

/**
 * Android sometimes reports an empty MIME type (e.g. files from some file managers),
 * so an empty type with a video extension is accepted; the real decode check happens later.
 */
export function looksLikeVideo(f: FileInfo): boolean {
  if (f.type.startsWith("video/")) return true;
  if (f.type === "" || f.type === "application/octet-stream") {
    return (VIDEO_EXTENSIONS as readonly string[]).includes(extensionOf(f.name));
  }
  return false;
}

export function validateVideoFile(f: FileInfo, freeBytes: number | null): void {
  if (!looksLikeVideo(f)) {
    throw new ImportError(
      "not-video",
      `"${f.name}" is not a video. Please choose a video from your gallery.`,
    );
  }
  if (f.size === 0) throw new ImportError("empty", `"${f.name}" is empty (0 bytes).`);
  if (freeBytes !== null && f.size + STORAGE_HEADROOM_BYTES > freeBytes) {
    throw new ImportError(
      "no-space",
      `Not enough storage: this video needs ${formatMB(f.size + STORAGE_HEADROOM_BYTES)} free, ` +
        `but only ${formatMB(Math.max(0, freeBytes))} is available to the app. Delete old projects or free up phone storage.`,
    );
  }
}

export function formatMB(bytes: number): string {
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}

export function defaultProjectName(fileName: string, now = new Date()): string {
  const base = fileName.replace(/\.[^.]+$/, "").trim();
  if (base && !/^(VID|video|IMG|PXL|MVIMG)[-_]?\d/i.test(base)) return base.slice(0, 60);
  return `Project ${now.toLocaleDateString("en-IN", { day: "numeric", month: "short" })}, ${now.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}`;
}

export function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "--:--";
  const s = Math.round(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${r}` : `${m}:${r}`;
}
