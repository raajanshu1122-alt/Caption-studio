import { describe, expect, it } from "vitest";
import {
  defaultProjectName,
  formatDuration,
  ImportError,
  looksLikeVideo,
  STORAGE_HEADROOM_BYTES,
  validateVideoFile,
} from "./validate";

const MB = 1024 * 1024;

describe("looksLikeVideo", () => {
  it("accepts any video/* MIME type", () => {
    for (const type of ["video/mp4", "video/quicktime", "video/webm", "video/3gpp", "video/x-matroska"]) {
      expect(looksLikeVideo({ name: "a", type, size: 1 })).toBe(true);
    }
  });
  it("accepts an empty MIME type only with a video extension (some Android file managers)", () => {
    expect(looksLikeVideo({ name: "clip.MP4", type: "", size: 1 })).toBe(true);
    expect(looksLikeVideo({ name: "clip.mov", type: "application/octet-stream", size: 1 })).toBe(true);
    expect(looksLikeVideo({ name: "notes.txt", type: "", size: 1 })).toBe(false);
  });
  it("rejects images and audio", () => {
    expect(looksLikeVideo({ name: "a.jpg", type: "image/jpeg", size: 1 })).toBe(false);
    expect(looksLikeVideo({ name: "a.mp3", type: "audio/mpeg", size: 1 })).toBe(false);
  });
});

describe("validateVideoFile", () => {
  const ok = { name: "v.mp4", type: "video/mp4", size: 50 * MB };
  it("passes a normal video with enough space or unknown space", () => {
    expect(() => validateVideoFile(ok, 10_000 * MB)).not.toThrow();
    expect(() => validateVideoFile(ok, null)).not.toThrow();
  });
  it("rejects images with a clear message", () => {
    const e = (() => {
      try {
        validateVideoFile({ name: "photo.jpg", type: "image/jpeg", size: 1 }, null);
      } catch (err) {
        return err as ImportError;
      }
    })();
    expect(e).toBeInstanceOf(ImportError);
    expect(e!.code).toBe("not-video");
    expect(e!.message).toMatch(/not a video/);
  });
  it("rejects empty files", () => {
    expect(() => validateVideoFile({ ...ok, size: 0 }, null)).toThrow(/empty/);
  });
  it("rejects when storage is short, counting the headroom", () => {
    expect(() => validateVideoFile(ok, ok.size + STORAGE_HEADROOM_BYTES - 1)).toThrow(/Not enough storage/);
    expect(() => validateVideoFile(ok, ok.size + STORAGE_HEADROOM_BYTES)).not.toThrow();
  });
});

describe("defaultProjectName", () => {
  const now = new Date(2026, 11, 15, 14, 5);
  it("uses a meaningful file name", () => {
    expect(defaultProjectName("Diwali vlog.mp4", now)).toBe("Diwali vlog");
  });
  it("replaces camera-generated names with a date", () => {
    expect(defaultProjectName("VID_20261215_140501.mp4", now)).toMatch(/^Project 15 Dec/);
    expect(defaultProjectName("PXL_20261215.mp4", now)).toMatch(/^Project/);
  });
});

describe("formatDuration", () => {
  it("formats m:ss and h:mm:ss", () => {
    expect(formatDuration(3.2)).toBe("0:03");
    expect(formatDuration(75)).toBe("1:15");
    expect(formatDuration(3725)).toBe("1:02:05");
    expect(formatDuration(NaN)).toBe("--:--");
  });
});
