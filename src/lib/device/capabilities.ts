/**
 * Browser / device capability detection.
 *
 * `detectCapabilities()` probes the real browser APIs (async, client-only).
 * `assessDevice()` is a pure function that turns the probe result into product
 * decisions (device tier, max export resolution, transcription model). It is
 * unit-tested and is the single place later milestones read these decisions from.
 */

export interface DeviceCapabilities {
  serviceWorker: boolean;
  indexedDB: boolean;
  opfs: boolean;
  webCodecs: { videoEncoder: boolean; videoDecoder: boolean; audioDecoder: boolean };
  /** H.264 encode support for portrait 720x1280; null when it could not be checked. */
  h264Encode720: boolean | null;
  /** H.264 encode support for portrait 1080x1920; null when it could not be checked. */
  h264Encode1080: boolean | null;
  webgpu: boolean;
  wasm: boolean;
  wasmSimd: boolean;
  crossOriginIsolated: boolean;
  /** navigator.deviceMemory: Chrome-only, rounded, capped at 8. */
  deviceMemoryGB: number | null;
  cores: number | null;
  storage: { usageBytes: number; quotaBytes: number } | null;
  persistedStorage: boolean | null;
  standalone: boolean;
}

export type DeviceTier = "low" | "mid" | "high";

export interface DeviceAssessment {
  tier: DeviceTier;
  /** Highest MP4 export height WebCodecs can do here; null = needs FFmpeg.wasm fallback. */
  maxExportHeight: 720 | 1080 | null;
  /**
   * How Hindi/Hinglish transcription (whisper-small, the only model that handles Hindi;
   * see docs/TRANSCRIPTION.md) is expected to run here: "ok", "slow" (no threads/SIMD),
   * or "risky" (2 GB RAM or less: it may run out of memory).
   */
  hindiTranscription: "ok" | "slow" | "risky" | "unavailable";
  /** Transcription runs on WebAssembly; the WebGPU build of ONNX Runtime exceeds free hosting's file-size limit. */
  inferenceBackend: "wasm";
  warnings: string[];
}

// Minimal module using a v128 SIMD instruction (same probe as wasm-feature-detect).
const WASM_SIMD_PROBE = new Uint8Array([
  0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15,
  253, 98, 11,
]);

export const MIN_FREE_STORAGE_BYTES = 500 * 1024 * 1024;

export function assessDevice(c: DeviceCapabilities): DeviceAssessment {
  const warnings: string[] = [];
  const mem = c.deviceMemoryGB;
  const cores = c.cores;

  let tier: DeviceTier = "mid";
  if ((mem !== null && mem <= 2) || (cores !== null && cores <= 2)) tier = "low";
  else if (c.webgpu && mem !== null && mem >= 8 && (cores === null || cores >= 6)) tier = "high";

  let maxExportHeight: DeviceAssessment["maxExportHeight"] = null;
  if (c.h264Encode1080 && (mem === null || mem >= 4)) maxExportHeight = 1080;
  else if (c.h264Encode720) maxExportHeight = 720;

  if (maxExportHeight === null) {
    warnings.push(
      "This browser cannot encode H.264 with WebCodecs. MP4 export will need the slower FFmpeg fallback.",
    );
  } else if (maxExportHeight === 720 && c.h264Encode1080) {
    warnings.push("1080p export is disabled to protect this device's limited memory.");
  }

  const hindiTranscription: DeviceAssessment["hindiTranscription"] = !c.wasm
    ? "unavailable"
    : mem !== null && mem <= 2
      ? "risky"
      : !c.wasmSimd || !c.crossOriginIsolated
        ? "slow"
        : "ok";

  if (!c.wasm) warnings.push("WebAssembly is unavailable, so on-device transcription cannot run.");
  else if (!c.wasmSimd) warnings.push("WebAssembly SIMD is unavailable, so transcription will be slow.");
  if (!c.indexedDB) warnings.push("IndexedDB is unavailable, so projects cannot be saved.");
  if (!c.opfs) warnings.push("The private file system (OPFS) is unavailable. Videos will be stored in IndexedDB instead.");
  if (c.storage) {
    const free = c.storage.quotaBytes - c.storage.usageBytes;
    if (free < MIN_FREE_STORAGE_BYTES) warnings.push("Less than 500 MB of browser storage is free.");
  }
  if (!c.crossOriginIsolated) {
    warnings.push("The page is not cross-origin isolated, so AI will run single-threaded (slower).");
  }

  return {
    tier,
    maxExportHeight,
    hindiTranscription,
    inferenceBackend: "wasm",
    warnings,
  };
}

async function withTimeout<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback), ms);
  });
  try {
    return await Promise.race([p, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

async function checkH264(width: number, height: number, codec: string): Promise<boolean | null> {
  if (typeof VideoEncoder === "undefined" || !VideoEncoder.isConfigSupported) return false;
  try {
    const res = await VideoEncoder.isConfigSupported({
      codec,
      width,
      height,
      bitrate: height >= 1920 ? 8_000_000 : 5_000_000,
      framerate: 30,
    });
    return res.supported === true;
  } catch {
    return null;
  }
}

async function checkWebGPU(): Promise<boolean> {
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
  if (!gpu) return false;
  try {
    return (await withTimeout(gpu.requestAdapter(), 3000, null)) != null;
  } catch {
    return false;
  }
}

export async function detectCapabilities(): Promise<DeviceCapabilities> {
  const nav = navigator as Navigator & { deviceMemory?: number };
  const hasWasm = typeof WebAssembly === "object";

  const [h264Encode720, h264Encode1080, webgpu, storage, persistedStorage] = await Promise.all([
    checkH264(720, 1280, "avc1.42001f"), // Baseline L3.1
    checkH264(1080, 1920, "avc1.640028"), // High L4.0
    checkWebGPU(),
    navigator.storage?.estimate
      ? navigator.storage
          .estimate()
          .then((e) => ({ usageBytes: e.usage ?? 0, quotaBytes: e.quota ?? 0 }))
          .catch(() => null)
      : Promise.resolve(null),
    navigator.storage?.persisted ? navigator.storage.persisted().catch(() => null) : Promise.resolve(null),
  ]);

  return {
    serviceWorker: "serviceWorker" in navigator,
    indexedDB: typeof indexedDB !== "undefined",
    opfs: typeof navigator.storage?.getDirectory === "function",
    webCodecs: {
      videoEncoder: typeof VideoEncoder !== "undefined",
      videoDecoder: typeof VideoDecoder !== "undefined",
      audioDecoder: typeof AudioDecoder !== "undefined",
    },
    h264Encode720,
    h264Encode1080,
    webgpu,
    wasm: hasWasm,
    wasmSimd: hasWasm && WebAssembly.validate(WASM_SIMD_PROBE),
    crossOriginIsolated: globalThis.crossOriginIsolated === true,
    deviceMemoryGB: typeof nav.deviceMemory === "number" ? nav.deviceMemory : null,
    cores: typeof navigator.hardwareConcurrency === "number" ? navigator.hardwareConcurrency : null,
    storage,
    persistedStorage,
    standalone:
      window.matchMedia?.("(display-mode: standalone)").matches === true ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true,
  };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "unknown";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  let v = bytes;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 10 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}
