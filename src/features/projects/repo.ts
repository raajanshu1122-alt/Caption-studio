import { getDB } from "./db";
import { fingerprintFile } from "./fingerprint";
import { deleteVideo, loadVideo, saveVideo } from "./video-storage";
import { captureThumbnail, probeVideo, type VideoProbe } from "./probe";
import { defaultProjectName, ImportError, validateVideoFile } from "./validate";
import type { ImportProgress, Project, VideoRef } from "./types";

export interface ImportDeps {
  probe: (f: Blob) => Promise<VideoProbe>;
  thumbnail: (f: Blob) => Promise<Blob | null>;
  freeBytes: () => Promise<number | null>;
  now: () => number;
  newId: () => string;
}

async function browserFreeBytes(): Promise<number | null> {
  try {
    const e = await navigator.storage?.estimate?.();
    if (!e || e.quota === undefined) return null;
    return e.quota - (e.usage ?? 0);
  } catch {
    return null;
  }
}

const browserDeps: ImportDeps = {
  probe: (f) => probeVideo(f),
  thumbnail: (f) => captureThumbnail(f),
  freeBytes: browserFreeBytes,
  now: () => Date.now(),
  newId: () => crypto.randomUUID(),
};

/**
 * Full import: validate → check the browser can decode it → copy into app storage →
 * thumbnail → save project. Anything stored is rolled back if a later step fails, so a
 * failed import never leaves a half-saved project behind.
 */
export async function importVideo(
  file: File,
  onProgress: (p: ImportProgress) => void = () => {},
  signal?: AbortSignal,
  deps: ImportDeps = browserDeps,
): Promise<Project> {
  onProgress({ stage: "checking" });
  validateVideoFile(file, await deps.freeBytes());
  const probe = await deps.probe(file);
  if (signal?.aborted) throw new ImportError("cancelled", "Import cancelled.");

  // Ask Chrome not to evict projects under storage pressure (silently granted for installed PWAs).
  await navigator.storage?.persist?.().catch(() => false);

  const id = deps.newId();
  onProgress({ stage: "copying", fraction: 0 });
  const storage = await saveVideo(id, file, (fraction) => onProgress({ stage: "copying", fraction }), signal);

  try {
    const fingerprint = await fingerprintFile(file);
    onProgress({ stage: "thumbnail" });
    const thumb = await deps.thumbnail(file);

    onProgress({ stage: "saving" });
    const now = deps.now();
    const video: VideoRef = {
      storage,
      fileName: file.name,
      mimeType: file.type,
      size: file.size,
      lastModified: file.lastModified,
      fingerprint,
      ...probe,
    };
    const project: Project = {
      id,
      name: defaultProjectName(file.name, new Date(now)),
      createdAt: now,
      updatedAt: now,
      schemaVersion: 1,
      video,
    };
    const db = getDB();
    await db.transaction("rw", db.projects, db.thumbnails, async () => {
      await db.projects.add(project);
      if (thumb) await db.thumbnails.put({ projectId: id, blob: thumb });
    });
    return project;
  } catch (e) {
    await deleteVideo(id, storage).catch(() => {});
    throw e;
  }
}

export async function listProjects(): Promise<Project[]> {
  return getDB().projects.orderBy("updatedAt").reverse().toArray();
}

export async function getProject(id: string): Promise<Project | undefined> {
  return getDB().projects.get(id);
}

export async function renameProject(id: string, name: string): Promise<void> {
  const clean = name.trim().slice(0, 80);
  if (!clean) throw new Error("Name can't be empty.");
  const n = await getDB().projects.update(id, { name: clean, updatedAt: Date.now() });
  if (n === 0) throw new Error("Project not found.");
}

export async function deleteProject(id: string): Promise<void> {
  const db = getDB();
  const p = await db.projects.get(id);
  if (!p) return;
  await deleteVideo(id, p.video.storage);
  await db.transaction("rw", db.projects, db.thumbnails, db.videoBlobs, async () => {
    await db.projects.delete(id);
    await db.thumbnails.delete(id);
    await db.videoBlobs.delete(id);
  });
}

export async function getProjectVideo(p: Project): Promise<Blob | null> {
  return loadVideo(p.id, p.video.storage);
}

export async function getThumbnail(id: string): Promise<Blob | null> {
  return (await getDB().thumbnails.get(id))?.blob ?? null;
}

export type RelinkCheck = { matches: true } | { matches: false; reason: string };

/** Compares a re-picked file to the original without copying it. */
export async function checkRelink(p: Project, file: File): Promise<RelinkCheck> {
  if (file.size !== p.video.size) {
    return { matches: false, reason: `It has a different size than the original "${p.video.fileName}".` };
  }
  if ((await fingerprintFile(file)) !== p.video.fingerprint) {
    return { matches: false, reason: `Its content differs from the original "${p.video.fileName}".` };
  }
  return { matches: true };
}

/** Stores a replacement video for a project whose video went missing (or the user swapped it). */
export async function relinkVideo(
  p: Project,
  file: File,
  onProgress: (p: ImportProgress) => void = () => {},
  deps: ImportDeps = browserDeps,
): Promise<Project> {
  onProgress({ stage: "checking" });
  validateVideoFile(file, await deps.freeBytes());
  const probe = await deps.probe(file);
  await deleteVideo(p.id, p.video.storage);
  onProgress({ stage: "copying", fraction: 0 });
  const storage = await saveVideo(p.id, file, (fraction) => onProgress({ stage: "copying", fraction }));
  const fingerprint = await fingerprintFile(file);
  onProgress({ stage: "thumbnail" });
  const thumb = await deps.thumbnail(file);
  onProgress({ stage: "saving" });
  const video: VideoRef = {
    storage,
    fileName: file.name,
    mimeType: file.type,
    size: file.size,
    lastModified: file.lastModified,
    fingerprint,
    ...probe,
  };
  const updated: Project = { ...p, video, updatedAt: deps.now() };
  const db = getDB();
  await db.transaction("rw", db.projects, db.thumbnails, async () => {
    await db.projects.put(updated);
    if (thumb) await db.thumbnails.put({ projectId: p.id, blob: thumb });
  });
  return updated;
}

export async function saveTranscript(id: string, transcript: Project["transcript"]): Promise<void> {
  const n = await getDB().projects.update(id, { transcript, updatedAt: Date.now() });
  if (n === 0) throw new Error("Project not found.");
}
