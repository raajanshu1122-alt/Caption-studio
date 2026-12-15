"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useLiveQuery } from "dexie-react-hooks";
import { getDB } from "@/features/projects/db";
import { checkRelink, getProjectVideo, relinkVideo } from "@/features/projects/repo";
import { formatDuration, ImportError } from "@/features/projects/validate";
import { formatBytes } from "@/lib/device/capabilities";
import type { ImportProgress, Project } from "@/features/projects/types";
import { ComingInMilestone } from "@/components/layout/PageHeader";
import { ImportSheet, useVideoPicker } from "./useVideoImport";
import { useObjectUrl } from "./useObjectUrl";

type VideoState = { kind: "loading" } | { kind: "ready"; blob: Blob } | { kind: "missing" };

function BackHeader({ title }: { title: string }) {
  return (
    <header className="pt-safe sticky top-0 z-30 bg-background/90 backdrop-blur-md">
      <div className="flex min-h-14 items-center gap-1 px-1 py-1">
        <Link href="/projects/" aria-label="Back to projects" className="flex size-12 items-center justify-center rounded-xl active:bg-surface-2">
          <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </Link>
        <h1 data-testid="editor-title" className="min-w-0 flex-1 truncate text-lg font-bold">
          {title}
        </h1>
      </div>
    </header>
  );
}

function Relink({ project, onRelinked }: { project: Project; onRelinked: () => void }) {
  const run = useCallback(
    async (file: File, onProgress: (p: ImportProgress) => void) => {
      const check = await checkRelink(project, file);
      if (!check.matches && !window.confirm(`This doesn't look like the original video. ${check.reason}\n\nUse it anyway?`)) {
        throw new ImportError("cancelled", "Relink cancelled.");
      }
      return relinkVideo(project, file, onProgress);
    },
    [project],
  );
  const picker = useVideoPicker(run, onRelinked);
  return (
    <section data-testid="video-missing" className="rounded-2xl border border-warn/40 bg-warn/5 p-4">
      {picker.input}
      <h2 className="font-semibold text-warn">Video not found on this phone</h2>
      <p className="mt-1 text-sm text-muted">
        The saved copy of <strong className="text-foreground">{project.video.fileName}</strong> (
        {formatBytes(project.video.size)}) is gone. This happens if browser data was cleared or the phone ran out of
        space. Your project settings are safe. Pick the same video again to continue.
      </p>
      <button
        onClick={picker.open}
        className="mt-4 min-h-12 w-full rounded-xl bg-accent font-semibold text-white active:opacity-80"
      >
        Choose the video again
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
    </section>
  );
}

function Editor({ id }: { id: string }) {
  const project = useLiveQuery(() => getDB().projects.get(id).then((p) => p ?? null), [id]);
  const [video, setVideo] = useState<VideoState>({ kind: "loading" });
  const [reloadKey, setReloadKey] = useState(0);
  const [playError, setPlayError] = useState<string | null>(null);
  const storageKey = project ? `${project.video.storage}:${project.video.fingerprint}:${reloadKey}` : null;

  useEffect(() => {
    if (!project) return;
    let alive = true;
    getProjectVideo(project).then((blob) => {
      if (alive) setVideo(blob ? { kind: "ready", blob } : { kind: "missing" });
    });
    return () => {
      alive = false;
    };
    // Re-load only when the stored video itself changes (not on rename).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey]);

  const src = useObjectUrl(video.kind === "ready" ? video.blob : null);

  if (project === undefined) return <BackHeader title="Loading…" />;
  if (project === null) {
    return (
      <>
        <BackHeader title="Project not found" />
        <main className="pb-nav px-4 pt-4">
          <p className="text-muted">This project doesn&apos;t exist on this phone. It may have been deleted.</p>
          <Link href="/projects/" className="mt-4 inline-flex min-h-12 items-center rounded-xl bg-accent px-5 font-semibold text-white">
            Go to projects
          </Link>
        </main>
      </>
    );
  }

  const v = project.video;
  const aspect = `${v.width} / ${v.height}`;

  return (
    <>
      <BackHeader title={project.name} />
      <main className="pb-nav flex flex-col gap-4 px-4 pt-1">
        {video.kind === "missing" ? (
          <Relink project={project} onRelinked={() => setReloadKey((k) => k + 1)} />
        ) : (
          <div className="flex justify-center overflow-hidden rounded-2xl bg-black">
            <div style={{ aspectRatio: aspect }} className="max-h-[62dvh] w-full max-w-full">
              {src && (
                <video
                  data-testid="editor-video"
                  key={src}
                  src={src}
                  controls
                  playsInline
                  preload="metadata"
                  className="size-full object-contain"
                  onError={(e) => {
                    const code = e.currentTarget.error?.code;
                    setPlayError(
                      code === 4
                        ? "This browser can no longer play this video format."
                        : "The video could not be played. Try reopening the project.",
                    );
                  }}
                />
              )}
            </div>
          </div>
        )}
        {playError && (
          <p role="alert" className="rounded-xl border border-danger/40 p-3 text-sm text-danger">
            {playError}
          </p>
        )}

        <dl data-testid="video-info" className="grid grid-cols-3 gap-2 text-center">
          {[
            ["Length", formatDuration(v.durationSec)],
            ["Size", `${v.width}×${v.height}`],
            ["File", formatBytes(v.size)],
          ].map(([k, val]) => (
            <div key={k} className="rounded-xl border border-border bg-surface px-2 py-2.5">
              <dt className="text-[11px] uppercase tracking-wide text-muted">{k}</dt>
              <dd className="mt-0.5 text-sm font-semibold tabular-nums">{val}</dd>
            </div>
          ))}
        </dl>

        <ComingInMilestone milestone={3} title="Auto captions">
          Your video is saved on this phone. Next comes on-device Hindi, English and Hinglish transcription with
          word-level timing.
        </ComingInMilestone>
      </main>
    </>
  );
}

export function EditorScreen() {
  const id = useSearchParams().get("id");
  if (!id) {
    return (
      <>
        <BackHeader title="No project selected" />
        <main className="pb-nav px-4 pt-4 text-muted">Open a project from the Projects tab.</main>
      </>
    );
  }
  return <Editor id={id} />;
}
