import { ImportError } from "./validate";

export interface VideoProbe {
  durationSec: number;
  width: number;
  height: number;
}

const MEDIA_ERR: Record<number, string> = {
  1: "loading was aborted",
  2: "a read error occurred",
  3: "the video data could not be decoded",
  4: "this video format or codec is not supported by this browser",
};

/**
 * Asks the browser to actually open the video. This is the real compatibility check:
 * e.g. HEVC/H.265 files play on some Android phones but not others.
 */
export function probeVideo(file: Blob, timeoutMs = 20_000): Promise<VideoProbe> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.preload = "metadata";
    video.muted = true;
    video.playsInline = true;

    const done = (fn: () => void) => {
      clearTimeout(timer);
      video.removeAttribute("src");
      video.load();
      URL.revokeObjectURL(url);
      fn();
    };
    const timer = setTimeout(
      () =>
        done(() =>
          reject(new ImportError("unsupported-format", "The video took too long to open. It may be damaged or in an unsupported format.")),
        ),
      timeoutMs,
    );

    video.onloadedmetadata = () => {
      let duration = video.duration;
      const finish = () => {
        // Read dimensions BEFORE done() resets the element (that zeroes videoWidth/Height).
        const width = video.videoWidth;
        const height = video.videoHeight;
        done(() => {
          if (!width || !height) {
            reject(new ImportError("no-video-track", "This file has no picture (audio only?). Please choose a video."));
            return;
          }
          if (!Number.isFinite(duration) || duration <= 0) {
            reject(new ImportError("unsupported-format", "Could not read the video's length. The file may be damaged."));
            return;
          }
          resolve({ durationSec: duration, width, height });
        });
      };

      // Some recorders (e.g. WebM from MediaRecorder) report Infinity until the end is read.
      if (duration === Infinity) {
        video.ondurationchange = () => {
          if (Number.isFinite(video.duration)) {
            duration = video.duration;
            video.ondurationchange = null;
            video.currentTime = 0;
            finish();
          }
        };
        video.currentTime = Number.MAX_SAFE_INTEGER;
      } else {
        finish();
      }
    };
    video.onerror = () => {
      const code = video.error?.code ?? 4;
      done(() =>
        reject(
          new ImportError(
            "unsupported-format",
            `This phone's browser can't open this video (${MEDIA_ERR[code] ?? "unknown error"}). ` +
              "Try a video recorded with your phone's camera, or convert it to MP4 (H.264).",
          ),
        ),
      );
    };
    video.src = url;
  });
}

/** Grabs a small JPEG frame for the project list. Non-fatal: resolves null on failure. */
export function captureThumbnail(file: Blob, maxSide = 320, timeoutMs = 8000): Promise<Blob | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.preload = "auto";
    video.muted = true;
    video.playsInline = true;
    const finish = (b: Blob | null) => {
      clearTimeout(timer);
      video.removeAttribute("src");
      video.load();
      URL.revokeObjectURL(url);
      resolve(b);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    video.onloadeddata = () => {
      const d = Number.isFinite(video.duration) ? video.duration : 0;
      video.currentTime = Math.min(1, d / 3);
    };
    video.onseeked = () => {
      try {
        const scale = maxSide / Math.max(video.videoWidth, video.videoHeight);
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
        canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
        canvas.getContext("2d")!.drawImage(video, 0, 0, canvas.width, canvas.height);
        canvas.toBlob((b) => finish(b), "image/jpeg", 0.75);
      } catch {
        finish(null);
      }
    };
    video.onerror = () => finish(null);
    video.src = url;
  });
}
