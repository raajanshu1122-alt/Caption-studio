"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { getDB } from "@/features/projects/db";
import { deleteProject, getProjectVideo, renameProject } from "@/features/projects/repo";
import { formatDuration } from "@/features/projects/validate";
import { formatBytes } from "@/lib/device/capabilities";
import type { Project } from "@/features/projects/types";
import { useObjectUrl } from "./useObjectUrl";

function useVideoMissing(p: Project): boolean | null {
  const [missing, setMissing] = useState<boolean | null>(null);
  useEffect(() => {
    let alive = true;
    getProjectVideo(p).then((b) => alive && setMissing(b === null));
    return () => {
      alive = false;
    };
  }, [p]);
  return missing;
}

function ProjectCard({ p, onMenu }: { p: Project; onMenu: () => void }) {
  const thumb = useLiveQuery(() => getDB().thumbnails.get(p.id), [p.id]);
  const thumbUrl = useObjectUrl(thumb?.blob);
  const missing = useVideoMissing(p);
  const portrait = p.video.height >= p.video.width;

  return (
    <li data-testid="project-card" className="flex items-center gap-3 rounded-2xl border border-border bg-surface p-2.5">
      <Link
        href={`/editor/?id=${encodeURIComponent(p.id)}`}
        className="flex min-h-16 min-w-0 flex-1 items-center gap-3 active:opacity-80"
      >
        <div
          className={`relative shrink-0 overflow-hidden rounded-xl bg-surface-2 ${portrait ? "h-20 w-12" : "h-12 w-20"}`}
        >
          {thumbUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={thumbUrl} alt="" className="size-full object-cover" />
          )}
          <span className="absolute bottom-0.5 right-0.5 rounded bg-black/70 px-1 text-[10px] font-medium tabular-nums">
            {formatDuration(p.video.durationSec)}
          </span>
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{p.name}</p>
          <p className="mt-0.5 text-xs text-muted">
            {new Date(p.updatedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })} ·{" "}
            {formatBytes(p.video.size)}
          </p>
          {missing && (
            <p className="mt-1 inline-block rounded-full bg-warn/15 px-2 py-0.5 text-[11px] font-semibold text-warn">
              Video missing. Tap to relink
            </p>
          )}
        </div>
      </Link>
      <button
        onClick={onMenu}
        aria-label={`Options for ${p.name}`}
        className="flex size-12 shrink-0 items-center justify-center rounded-xl text-muted active:bg-surface-2"
      >
        <svg viewBox="0 0 24 24" className="size-5" fill="currentColor" aria-hidden>
          <circle cx="12" cy="5" r="1.8" />
          <circle cx="12" cy="12" r="1.8" />
          <circle cx="12" cy="19" r="1.8" />
        </svg>
      </button>
    </li>
  );
}

function ProjectMenu({ p, onClose }: { p: Project; onClose: () => void }) {
  const [mode, setMode] = useState<"menu" | "rename" | "delete">("menu");
  const [name, setName] = useState(p.name);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const act = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-3" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Options for ${p.name}`}
        className="pb-safe w-full max-w-md rounded-3xl border border-border bg-surface p-4"
        onClick={(e) => e.stopPropagation()}
      >
        <p className="mb-3 truncate px-1 text-sm text-muted">{p.name}</p>
        {mode === "menu" && (
          <div className="grid gap-2">
            <button onClick={() => setMode("rename")} className="min-h-12 rounded-xl bg-surface-2 text-left px-4 font-semibold">
              Rename
            </button>
            <button onClick={() => setMode("delete")} className="min-h-12 rounded-xl bg-surface-2 text-left px-4 font-semibold text-danger">
              Delete
            </button>
            <button onClick={onClose} className="min-h-12 rounded-xl px-4 font-semibold text-muted">
              Cancel
            </button>
          </div>
        )}
        {mode === "rename" && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void act(() => renameProject(p.id, name));
            }}
            className="grid gap-3"
          >
            <label className="grid gap-1 text-sm">
              <span className="text-muted">Project name</span>
              <input
                autoFocus
                value={name}
                maxLength={80}
                onChange={(e) => setName(e.target.value)}
                className="min-h-12 rounded-xl border border-border bg-surface-2 px-3 text-base"
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={onClose} className="min-h-12 rounded-xl border border-border font-semibold">
                Cancel
              </button>
              <button disabled={busy} className="min-h-12 rounded-xl bg-accent font-semibold text-white disabled:opacity-50">
                Save
              </button>
            </div>
          </form>
        )}
        {mode === "delete" && (
          <div className="grid gap-3">
            <p className="text-sm">
              Delete this project and its saved video copy from this phone? The original video in your gallery is not
              touched.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button onClick={onClose} className="min-h-12 rounded-xl border border-border font-semibold">
                Cancel
              </button>
              <button
                disabled={busy}
                onClick={() => void act(() => deleteProject(p.id))}
                className="min-h-12 rounded-xl bg-danger font-semibold text-black disabled:opacity-50"
              >
                Delete
              </button>
            </div>
          </div>
        )}
        {error && (
          <p role="alert" className="mt-3 text-sm text-danger">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}

/** Live list of saved projects (updates automatically after import/rename/delete). */
export function ProjectList({ limit }: { limit?: number }) {
  const projects = useLiveQuery(async () => {
    const all = await getDB().projects.orderBy("updatedAt").reverse().toArray();
    return limit ? all.slice(0, limit) : all;
  }, [limit]);
  const [menuFor, setMenuFor] = useState<Project | null>(null);

  if (projects === undefined) return <p className="animate-pulse text-sm text-muted">Loading projects…</p>;

  if (projects.length === 0) {
    return (
      <div data-testid="projects-empty" className="rounded-2xl border border-dashed border-border p-6 text-center">
        <p className="font-semibold">No projects yet</p>
        <p className="mt-1 text-sm text-muted">Tap “New project” and pick a video from your gallery.</p>
      </div>
    );
  }

  return (
    <>
      <ul className="grid gap-2">
        {projects.map((p) => (
          <ProjectCard key={p.id} p={p} onMenu={() => setMenuFor(p)} />
        ))}
      </ul>
      {menuFor && <ProjectMenu p={menuFor} onClose={() => setMenuFor(null)} />}
    </>
  );
}
