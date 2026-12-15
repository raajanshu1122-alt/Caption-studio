import { describe, expect, it } from "vitest";
import { assessDevice, formatBytes, type DeviceCapabilities } from "./capabilities";

const GB = 1024 ** 3;

function caps(over: Partial<DeviceCapabilities> = {}): DeviceCapabilities {
  return {
    serviceWorker: true,
    indexedDB: true,
    opfs: true,
    webCodecs: { videoEncoder: true, videoDecoder: true, audioDecoder: true },
    h264Encode720: true,
    h264Encode1080: true,
    webgpu: false,
    wasm: true,
    wasmSimd: true,
    crossOriginIsolated: true,
    deviceMemoryGB: 4,
    cores: 8,
    storage: { usageBytes: 0, quotaBytes: 10 * GB },
    persistedStorage: false,
    standalone: false,
    ...over,
  };
}

describe("assessDevice", () => {
  it("treats a typical mid-range Android phone as mid tier with 1080p export", () => {
    const a = assessDevice(caps());
    expect(a.tier).toBe("mid");
    expect(a.maxExportHeight).toBe(1080);
    expect(a.hindiTranscription).toBe("ok");
    expect(a.inferenceBackend).toBe("wasm");
    expect(a.warnings).toEqual([]);
  });

  it("limits low-memory devices to 720p and flags Hindi transcription as risky", () => {
    const a = assessDevice(caps({ deviceMemoryGB: 2 }));
    expect(a.tier).toBe("low");
    expect(a.maxExportHeight).toBe(720);
    expect(a.hindiTranscription).toBe("risky");
    expect(a.warnings.join(" ")).toMatch(/1080p export is disabled/);
  });

  it("uses the high tier only with WebGPU and plenty of memory", () => {
    expect(assessDevice(caps({ webgpu: true, deviceMemoryGB: 8 })).tier).toBe("high");
    expect(assessDevice(caps({ webgpu: true, deviceMemoryGB: 4 })).tier).toBe("mid");
    // WebGPU is not used for transcription yet (the WebGPU runtime is too large to self-host for free).
    expect(assessDevice(caps({ webgpu: true, deviceMemoryGB: 8 })).inferenceBackend).toBe("wasm");
  });

  it("falls back to 720p when 1080p encode is unsupported", () => {
    const a = assessDevice(caps({ h264Encode1080: false }));
    expect(a.maxExportHeight).toBe(720);
    expect(a.warnings).toEqual([]);
  });

  it("reports when WebCodecs cannot encode H.264 at all", () => {
    const a = assessDevice(caps({ h264Encode720: false, h264Encode1080: false }));
    expect(a.maxExportHeight).toBeNull();
    expect(a.warnings.join(" ")).toMatch(/FFmpeg fallback/);
  });

  it("keeps 1080p when deviceMemory is unknown (non-Chrome) but encode works", () => {
    expect(assessDevice(caps({ deviceMemoryGB: null })).maxExportHeight).toBe(1080);
  });

  it("warns about low storage, missing SIMD, and no cross-origin isolation", () => {
    const a = assessDevice(
      caps({
        storage: { usageBytes: 9.8 * GB, quotaBytes: 10 * GB },
        wasmSimd: false,
        crossOriginIsolated: false,
      }),
    );
    const text = a.warnings.join(" ");
    expect(text).toMatch(/500 MB/);
    expect(text).toMatch(/SIMD/);
    expect(text).toMatch(/single-threaded/);
  });
});

describe("formatBytes", () => {
  it("formats human-readable sizes", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(25 * 1024 * 1024)).toBe("25 MB");
    expect(formatBytes(3.25 * GB)).toBe("3.3 GB");
    expect(formatBytes(-1)).toBe("unknown");
  });
});

describe("hindiTranscription", () => {
  it("is slow without threads and unavailable without WebAssembly", () => {
    expect(assessDevice(caps({ crossOriginIsolated: false })).hindiTranscription).toBe("slow");
    expect(assessDevice(caps({ wasm: false })).hindiTranscription).toBe("unavailable");
  });
});
