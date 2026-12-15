"use client";

import { useCallback } from "react";
import { useRouter } from "next/navigation";
import { importVideo } from "@/features/projects/repo";
import type { Project } from "@/features/projects/types";
import { ImportSheet, useVideoPicker } from "./useVideoImport";

const run = (file: File, onProgress: Parameters<typeof importVideo>[1], signal: AbortSignal) =>
  importVideo(file, onProgress, signal);

export function NewProjectButton({ className, label = "New project" }: { className?: string; label?: string }) {
  const router = useRouter();
  const onDone = useCallback((p: Project) => router.push(`/editor/?id=${encodeURIComponent(p.id)}`), [router]);
  const picker = useVideoPicker(run, onDone);

  return (
    <>
      {picker.input}
      <button
        type="button"
        onClick={picker.open}
        className={
          className ??
          "flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-accent text-base font-semibold text-white shadow-lg shadow-accent/30 active:opacity-80"
        }
      >
        <svg viewBox="0 0 24 24" className="size-5" aria-hidden fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round">
          <path d="M12 5v14M5 12h14" />
        </svg>
        {label}
      </button>
      <ImportSheet
        state={picker.state}
        onCancel={picker.cancel}
        onDismiss={picker.dismiss}
        onRetry={() => {
          picker.dismiss();
          picker.open();
        }}
      />
    </>
  );
}
