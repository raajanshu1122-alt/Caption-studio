"use client";

import { useCallback, useRef, useState, type ReactNode } from "react";
import { ImportError } from "@/features/projects/validate";
import type { ImportProgress } from "@/features/projects/types";

/**
 * The gallery picker. `accept="video/*"` (and NO `capture` attribute) makes Android
 * open the gallery / Photo Picker filtered to videos instead of images or the camera.
 */
export const VIDEO_ACCEPT = "video/*";

export type ImportState =
  | { status: "idle" }
  | { status: "working"; progress: ImportProgress; fileName: string }
  | { status: "error"; message: string; fileName?: string };

export function errorMessage(e: unknown): string {
  if (e instanceof ImportError) return e.message;
  if (e instanceof Error) return `Something went wrong: ${e.message}`;
  return `Something went wrong: ${String(e)}`;
}

/**
 * Hidden file input + state machine shared by "New project" and "Relink video".
 * `run` does the actual work; errors are shown, never swallowed.
 */
export function useVideoPicker<T>(
  run: (file: File, onProgress: (p: ImportProgress) => void, signal: AbortSignal) => Promise<T>,
  onDone: (result: T) => void,
) {
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const [state, setState] = useState<ImportState>({ status: "idle" });

  const open = useCallback(() => inputRef.current?.click(), []);

  const handleFile = useCallback(
    async (file: File) => {
      const ac = new AbortController();
      abortRef.current = ac;
      setState({ status: "working", progress: { stage: "checking" }, fileName: file.name });
      try {
        const result = await run(
          file,
          (progress) => setState({ status: "working", progress, fileName: file.name }),
          ac.signal,
        );
        setState({ status: "idle" });
        onDone(result);
      } catch (e) {
        if (e instanceof ImportError && e.code === "cancelled") setState({ status: "idle" });
        else setState({ status: "error", message: errorMessage(e), fileName: file.name });
      } finally {
        abortRef.current = null;
      }
    },
    [run, onDone],
  );

  const input: ReactNode = (
    <input
      ref={inputRef}
      type="file"
      accept={VIDEO_ACCEPT}
      className="hidden"
      data-testid="video-input"
      onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = ""; // allow picking the same file again
        if (file) void handleFile(file);
      }}
    />
  );

  return {
    open,
    input,
    state,
    cancel: () => abortRef.current?.abort(),
    dismiss: () => setState({ status: "idle" }),
  };
}

const STAGE_LABEL: Record<ImportProgress["stage"], string> = {
  checking: "Checking video…",
  copying: "Saving video to this phone…",
  thumbnail: "Creating preview…",
  saving: "Creating project…",
};

/** Full-screen progress / error sheet for an import. */
export function ImportSheet({
  state,
  onCancel,
  onDismiss,
  onRetry,
}: {
  state: ImportState;
  onCancel: () => void;
  onDismiss: () => void;
  onRetry: () => void;
}) {
  if (state.status === "idle") return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-3 backdrop-blur-sm sm:items-center">
      <div
        role={state.status === "error" ? "alertdialog" : "dialog"}
        aria-modal="true"
        aria-labelledby="import-title"
        className="pb-safe w-full max-w-md rounded-3xl border border-border bg-surface p-5"
      >
        {state.status === "working" ? (
          <>
            <h2 id="import-title" className="font-semibold">
              {STAGE_LABEL[state.progress.stage]}
            </h2>
            <p className="mt-1 truncate text-sm text-muted">{state.fileName}</p>
            <div
              className="mt-4 h-2 overflow-hidden rounded-full bg-surface-2"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={
                state.progress.fraction !== undefined ? Math.round(state.progress.fraction * 100) : undefined
              }
            >
              <div
                className={`h-full rounded-full bg-accent transition-[width] ${state.progress.fraction === undefined ? "w-1/3 animate-pulse" : ""}`}
                style={
                  state.progress.fraction !== undefined ? { width: `${Math.round(state.progress.fraction * 100)}%` } : undefined
                }
              />
            </div>
            {state.progress.stage === "copying" && (
              <button
                onClick={onCancel}
                className="mt-4 min-h-12 w-full rounded-xl border border-border font-semibold active:opacity-80"
              >
                Cancel
              </button>
            )}
          </>
        ) : (
          <>
            <h2 id="import-title" className="font-semibold text-danger">
              Couldn&apos;t add this video
            </h2>
            <p data-testid="import-error" className="mt-2 text-sm text-foreground/90">
              {state.message}
            </p>
            <div className="mt-5 grid grid-cols-2 gap-2">
              <button
                onClick={onDismiss}
                className="min-h-12 rounded-xl border border-border font-semibold active:opacity-80"
              >
                Close
              </button>
              <button onClick={onRetry} className="min-h-12 rounded-xl bg-accent font-semibold text-white active:opacity-80">
                Choose another
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
