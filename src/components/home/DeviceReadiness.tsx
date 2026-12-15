"use client";

import { useCallback, useEffect, useState } from "react";
import {
  assessDevice,
  detectCapabilities,
  formatBytes,
  type DeviceAssessment,
  type DeviceCapabilities,
} from "@/lib/device/capabilities";

type Row = { label: string; value: string; ok: boolean | null };

function yes(v: boolean | null, t = "Yes", f = "No"): Pick<Row, "value" | "ok"> {
  return v === null ? { value: "Unknown", ok: null } : { value: v ? t : f, ok: v };
}

function rows(c: DeviceCapabilities, a: DeviceAssessment): Row[] {
  return [
    { label: "Device tier", value: a.tier[0].toUpperCase() + a.tier.slice(1), ok: a.tier !== "low" },
    {
      label: "Max MP4 export",
      value: a.maxExportHeight ? `${a.maxExportHeight}p (WebCodecs)` : "Needs FFmpeg fallback",
      ok: a.maxExportHeight !== null,
    },
    { label: "H.264 encode 720p", ...yes(c.h264Encode720) },
    { label: "H.264 encode 1080p", ...yes(c.h264Encode1080) },
    { label: "AI backend", value: "WebAssembly (CPU)", ok: c.wasm },
    {
      label: "Hindi captions",
      value: { ok: "Supported", slow: "Supported, slow", risky: "May run out of memory", unavailable: "Not supported" }[
        a.hindiTranscription
      ],
      ok: a.hindiTranscription === "ok" ? true : a.hindiTranscription === "unavailable" ? false : null,
    },
    { label: "WASM SIMD", ...yes(c.wasmSimd) },
    { label: "Multi-threading", ...yes(c.crossOriginIsolated, "Available", "Single-threaded") },
    {
      label: "Memory",
      value: c.deviceMemoryGB !== null ? `~${c.deviceMemoryGB} GB` : "Not reported",
      ok: c.deviceMemoryGB === null ? null : c.deviceMemoryGB > 2,
    },
    { label: "CPU cores", value: c.cores !== null ? String(c.cores) : "Not reported", ok: null },
    {
      label: "Storage free",
      value: c.storage ? formatBytes(c.storage.quotaBytes - c.storage.usageBytes) : "Unknown",
      ok: c.storage ? c.storage.quotaBytes - c.storage.usageBytes > 500 * 1024 ** 2 : null,
    },
    { label: "Persistent storage", ...yes(c.persistedStorage, "Granted", "Not granted") },
    { label: "Private file system (OPFS)", ...yes(c.opfs) },
    { label: "IndexedDB", ...yes(c.indexedDB) },
  ];
}

function Dot({ ok }: { ok: boolean | null }) {
  const cls = ok === null ? "bg-muted" : ok ? "bg-ok" : "bg-warn";
  return <span className={`mt-1.5 size-2 shrink-0 rounded-full ${cls}`} aria-hidden />;
}

/**
 * Real capability report for this phone. `compact` shows a short summary
 * (Home); full mode lists every probe and lets the user request persistent storage.
 */
export function DeviceReadiness({ compact = false }: { compact?: boolean }) {
  const [caps, setCaps] = useState<DeviceCapabilities | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [persistMsg, setPersistMsg] = useState<string | null>(null);

  const run = useCallback(() => {
    detectCapabilities()
      .then((c) => {
        setError(null);
        setCaps(c);
      })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, []);

  useEffect(() => {
    run();
  }, [run]);

  if (error) {
    return (
      <p role="alert" className="text-sm text-danger">
        Could not check this device: {error}
      </p>
    );
  }
  if (!caps) {
    return (
      <p className="animate-pulse text-sm text-muted" aria-live="polite">
        Checking this device…
      </p>
    );
  }

  const a = assessDevice(caps);
  const list = rows(caps, a);
  const shown = compact ? list.slice(0, 2).concat(list[5]) : list;

  return (
    <div data-testid="device-readiness">
      <ul className="divide-y divide-border">
        {shown.map((r) => (
          <li key={r.label} className="flex items-start gap-3 py-2.5 text-sm">
            <Dot ok={r.ok} />
            <span className="flex-1 text-muted">{r.label}</span>
            <span className="text-right font-medium">{r.value}</span>
          </li>
        ))}
      </ul>

      {a.warnings.length > 0 && !compact && (
        <ul className="mt-3 space-y-2">
          {a.warnings.map((w) => (
            <li key={w} className="rounded-xl border border-warn/30 bg-warn/5 p-3 text-sm text-warn">
              {w}
            </li>
          ))}
        </ul>
      )}
      {compact && a.warnings.length > 0 && (
        <p className="mt-2 text-xs text-muted">
          {a.warnings.length} note{a.warnings.length > 1 ? "s" : ""} on the Device tab.
        </p>
      )}

      {!compact && caps.persistedStorage === false && navigator.storage?.persist && (
        <div className="mt-4">
          <button
            data-testid="persist-button"
            className="min-h-12 w-full rounded-xl border border-border bg-surface-2 font-semibold active:opacity-80"
            onClick={async () => {
              const granted = await navigator.storage.persist();
              setPersistMsg(
                granted
                  ? "Persistent storage granted. Chrome won't clear your projects when space runs low."
                  : "Chrome declined for now. Installing the app usually makes it approve this automatically.",
              );
              run();
            }}
          >
            Protect my projects from auto-cleanup
          </button>
          {persistMsg && <p className="mt-2 text-sm text-muted">{persistMsg}</p>}
        </div>
      )}
    </div>
  );
}
