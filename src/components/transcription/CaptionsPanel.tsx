"use client";

import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { applyScript, isModelCached, transcribeVideo, type TranscribeProgress } from "@/features/transcription/engine";
import { TranscriptionError } from "@/features/transcription/errors";
import { modelsFor } from "@/features/transcription/models";
import { saveTranscript } from "@/features/projects/repo";
import { formatDuration } from "@/features/projects/validate";
import type { Project } from "@/features/projects/types";
import type { CaptionLanguage, CaptionScript, Transcript, Word } from "@/features/transcription/types";

const LANGS: { key: CaptionLanguage; label: string; hint: string }[] = [
  { key: "hinglish", label: "Hinglish", hint: "Hindi + English, written in Roman: “Aaj hum baat karenge”" },
  { key: "hi", label: "हिन्दी", hint: "Hindi in Devanagari: “आज हम बात करेंगे”" },
  { key: "en", label: "English", hint: "English speech" },
];

type State =
  | { kind: "idle" }
  | { kind: "running"; progress: TranscribeProgress | null }
  | { kind: "error"; message: string; code: string };

function mb(bytes: number) {
  return `${Math.round(bytes / 1048576)} MB`;
}

function ProgressView({ p, script }: { p: TranscribeProgress | null; script: CaptionScript }) {
  let label = "Starting…";
  let fraction: number | undefined;
  let detail: string | null = null;
  if (p?.stage === "audio") {
    label = "Reading the video's sound…";
    fraction = p.fraction;
  } else if (p?.stage === "model") {
    label = "Downloading the speech model (one time only)…";
    fraction = p.totalBytes ? p.loadedBytes / p.totalBytes : undefined;
    detail = p.totalBytes ? `${mb(p.loadedBytes)} of ${mb(p.totalBytes)}` : null;
  } else if (p?.stage === "transcribing") {
    label = `Listening… part ${Math.min(p.windowIndex + 1, p.windowCount)} of ${p.windowCount}`;
    fraction = p.windowCount ? p.windowIndex / p.windowCount : undefined;
  }
  const preview = p?.stage === "transcribing" ? applyScript(p.partialWords.slice(-24), script) : [];
  return (
    <div data-testid="transcribe-progress">
      <p className="font-semibold">{label}</p>
      {detail && <p className="mt-0.5 text-sm text-muted">{detail}</p>}
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={fraction !== undefined ? Math.round(fraction * 100) : undefined}
        className="mt-3 h-2 overflow-hidden rounded-full bg-surface-2"
      >
        <div
          className={`h-full rounded-full bg-accent transition-[width] ${fraction === undefined ? "w-1/3 animate-pulse" : ""}`}
          style={fraction !== undefined ? { width: `${Math.round(fraction * 100)}%` } : undefined}
        />
      </div>
      {preview.length > 0 && (
        <p className="mt-3 line-clamp-3 text-sm text-foreground/80">… {preview.map((w) => w.text).join(" ")}</p>
      )}
      <p className="mt-3 text-xs text-muted">Keep this screen open. Android pauses work in apps that are in the background.</p>
    </div>
  );
}

function TranscriptView({
  transcript,
  videoRef,
  onScript,
}: {
  transcript: Transcript;
  videoRef: RefObject<HTMLVideoElement | null>;
  onScript: (s: CaptionScript) => void;
}) {
  const [active, setActive] = useState<string | null>(null);
  const words = useMemo(() => transcript.segments.flatMap((s) => s.words), [transcript]);

  // Highlight the word being spoken, smoothly (rAF while playing).
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    let raf = 0;
    const tick = () => {
      const t = v.currentTime;
      const w = words.find((x) => t >= x.start && t < x.end + 0.05);
      setActive(w?.id ?? null);
      if (!v.paused) raf = requestAnimationFrame(tick);
    };
    const start = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(tick);
    };
    v.addEventListener("play", start);
    v.addEventListener("seeked", tick);
    return () => {
      cancelAnimationFrame(raf);
      v.removeEventListener("play", start);
      v.removeEventListener("seeked", tick);
    };
  }, [videoRef, words]);

  const canSwitch = transcript.language !== "en" && words.some((w) => w.source);

  return (
    <div data-testid="transcript">
      <div className="mb-3 flex items-center justify-between gap-2">
        <p className="text-sm text-muted">
          {words.length} words · {LANGS.find((l) => l.key === transcript.language)?.label}
        </p>
        {canSwitch && (
          <div role="group" aria-label="Script" className="flex rounded-xl border border-border p-0.5 text-sm">
            {(["latin", "devanagari"] as const).map((s) => (
              <button
                key={s}
                aria-pressed={transcript.script === s}
                onClick={() => onScript(s)}
                className={`min-h-10 rounded-lg px-3 font-semibold ${transcript.script === s ? "bg-surface-2 text-foreground" : "text-muted"}`}
              >
                {s === "latin" ? "Roman" : "देवनागरी"}
              </button>
            ))}
          </div>
        )}
      </div>
      <ol className="space-y-3">
        {transcript.segments.map((seg) => (
          <li key={seg.id} className="rounded-xl bg-surface-2/60 p-3">
            <p className="mb-1 text-[11px] font-medium tabular-nums text-muted">{formatDuration(seg.words[0].start)}</p>
            <p className="flex flex-wrap gap-x-1 gap-y-1 text-base leading-relaxed">
              {seg.words.map((w) => (
                <button
                  key={w.id}
                  data-testid="word"
                  data-start={w.start}
                  data-end={w.end}
                  title={`${w.start.toFixed(2)}–${w.end.toFixed(2)} s`}
                  onClick={() => {
                    const v = videoRef.current;
                    if (v) v.currentTime = w.start;
                  }}
                  className={`rounded px-0.5 ${active === w.id ? "bg-lime text-black" : "active:bg-surface-2"}`}
                >
                  {w.text}
                </button>
              ))}
            </p>
          </li>
        ))}
      </ol>
      <p className="mt-3 text-xs text-muted">
        Tap a word to jump to it. Automatic captions make mistakes, especially in Hindi and Hinglish. Word editing
        arrives in the next update (Milestone 4).
      </p>
    </div>
  );
}

export function CaptionsPanel({
  project,
  video,
  videoRef,
}: {
  project: Project;
  video: Blob;
  videoRef: RefObject<HTMLVideoElement | null>;
}) {
  const [language, setLanguage] = useState<CaptionLanguage>(() => {
    if (typeof window === "undefined") return "hinglish";
    return (localStorage.getItem("cs.lang") as CaptionLanguage | null) ?? "hinglish";
  });
  const models = modelsFor(language);
  const [modelKey, setModelKey] = useState(models[0].key);
  const model = models.find((m) => m.key === modelKey) ?? models[0];
  const [cached, setCached] = useState<boolean | null>(null);
  const [state, setState] = useState<State>({ kind: "idle" });
  const abortRef = useRef<AbortController | null>(null);
  const transcript = project.transcript;
  const [redo, setRedo] = useState(false);

  useEffect(() => {
    let alive = true;
    isModelCached(model.key).then((c) => alive && setCached(c));
    return () => {
      alive = false;
    };
  }, [model.key, state.kind]);

  const lowMemory = typeof navigator !== "undefined" && ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) <= 3;

  const start = async () => {
    const ac = new AbortController();
    abortRef.current = ac;
    setState({ kind: "running", progress: null });
    localStorage.setItem("cs.lang", language);
    let wake: WakeLockSentinel | null = null;
    try {
      wake = await navigator.wakeLock?.request("screen").catch(() => null);
      const t = await transcribeVideo(video, {
        language,
        modelKey: model.key,
        signal: ac.signal,
        onProgress: (progress) => setState({ kind: "running", progress }),
      });
      await saveTranscript(project.id, t);
      setState({ kind: "idle" });
      setRedo(false);
    } catch (e) {
      if (e instanceof TranscriptionError && e.code === "cancelled") setState({ kind: "idle" });
      else
        setState({
          kind: "error",
          code: e instanceof TranscriptionError ? e.code : "engine",
          message: e instanceof Error ? e.message : String(e),
        });
    } finally {
      await wake?.release().catch(() => {});
      abortRef.current = null;
    }
  };

  const setScript = async (script: CaptionScript) => {
    if (!transcript) return;
    const segments = transcript.segments.map((s) => ({ ...s, words: applyScript(s.words, script) as Word[] }));
    await saveTranscript(project.id, { ...transcript, script, segments });
  };

  return (
    <section aria-labelledby="captions-title" className="rounded-2xl border border-border bg-surface p-4">
      <h2 id="captions-title" className="mb-3 font-semibold">
        Captions
      </h2>

      {state.kind === "running" ? (
        <>
          <ProgressView p={state.progress} script={language === "hinglish" ? "latin" : "devanagari"} />
          <button
            onClick={() => abortRef.current?.abort()}
            className="mt-4 min-h-12 w-full rounded-xl border border-border font-semibold active:opacity-80"
          >
            Cancel
          </button>
        </>
      ) : transcript && !redo ? (
        <>
          <TranscriptView transcript={transcript} videoRef={videoRef} onScript={setScript} />
          <button
            onClick={() => setRedo(true)}
            className="mt-4 min-h-12 w-full rounded-xl border border-border font-semibold active:opacity-80"
          >
            Generate again
          </button>
        </>
      ) : (
        <div className="grid gap-4">
          <fieldset>
            <legend className="mb-2 text-sm text-muted">What language is spoken?</legend>
            <div className="grid grid-cols-3 gap-2">
              {LANGS.map((l) => (
                <button
                  key={l.key}
                  aria-pressed={language === l.key}
                  onClick={() => {
                    setLanguage(l.key);
                    setModelKey(modelsFor(l.key)[0].key);
                  }}
                  className={`min-h-12 rounded-xl border font-semibold ${
                    language === l.key ? "border-accent bg-accent/15 text-foreground" : "border-border text-muted"
                  }`}
                >
                  {l.label}
                </button>
              ))}
            </div>
            <p className="mt-2 text-xs text-muted">{LANGS.find((l) => l.key === language)!.hint}</p>
          </fieldset>

          {models.length > 1 && (
            <fieldset>
              <legend className="mb-2 text-sm text-muted">Model</legend>
              <div className="grid grid-cols-2 gap-2">
                {models.map((m) => (
                  <button
                    key={m.key}
                    aria-pressed={model.key === m.key}
                    onClick={() => setModelKey(m.key)}
                    className={`min-h-12 rounded-xl border px-2 text-sm font-semibold ${
                      model.key === m.key ? "border-accent bg-accent/15" : "border-border text-muted"
                    }`}
                  >
                    {m.label} · {m.downloadMB} MB
                  </button>
                ))}
              </div>
            </fieldset>
          )}

          <ul className="space-y-2 text-sm">
            <li data-testid="model-status" className="rounded-xl bg-surface-2 p-3 text-muted">
              {cached === null
                ? "Checking speech model…"
                : cached
                  ? "Speech model downloaded. Works offline."
                  : `One-time download of about ${model.downloadMB} MB. Wi-Fi recommended. After that it works offline.`}
            </li>
            <li className="rounded-xl bg-surface-2 p-3 text-muted">
              Runs on this phone. Your video is not uploaded anywhere. It can take several minutes for a{" "}
              {formatDuration(project.video.durationSec)} video.
            </li>
            {lowMemory && (
              <li className="rounded-xl border border-warn/30 bg-warn/5 p-3 text-warn">
                This phone has limited memory. Transcription may be slow or fail. Close other apps first.
              </li>
            )}
          </ul>

          {state.kind === "error" && (
            <p role="alert" data-testid="transcribe-error" className="rounded-xl border border-danger/40 p-3 text-sm text-danger">
              {state.message}
            </p>
          )}

          <button
            data-testid="generate-captions"
            onClick={start}
            className="min-h-12 w-full rounded-xl bg-accent text-base font-semibold text-white shadow-lg shadow-accent/30 active:opacity-80"
          >
            {state.kind === "error" ? "Try again" : "Generate captions"}
          </button>
          {redo && (
            <button onClick={() => setRedo(false)} className="min-h-11 text-sm font-semibold text-muted">
              Keep current captions
            </button>
          )}
        </div>
      )}
    </section>
  );
}
