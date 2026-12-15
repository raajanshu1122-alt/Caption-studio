import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CaptionStudioDB, setDBForTests } from "./db";
import {
  checkRelink,
  deleteProject,
  getProject,
  getProjectVideo,
  getThumbnail,
  importVideo,
  listProjects,
  relinkVideo,
  renameProject,
  type ImportDeps,
} from "./repo";
import { ImportError } from "./validate";
import type { ImportProgress } from "./types";

let db: CaptionStudioDB;
let n = 0;

function deps(over: Partial<ImportDeps> = {}): ImportDeps {
  return {
    probe: async () => ({ durationSec: 3, width: 720, height: 1280 }),
    thumbnail: async () => new Blob(["jpg"], { type: "image/jpeg" }),
    freeBytes: async () => 10 * 1024 ** 3,
    now: () => 1_000 + n,
    newId: () => `p${++n}`,
    ...over,
  };
}

function video(name = "Diwali vlog.mp4", content = "video-bytes") {
  return new File([content], name, { type: "video/mp4", lastModified: 5 });
}

beforeEach(() => {
  db = new CaptionStudioDB(`test-${Math.random()}`);
  setDBForTests(db);
});
afterEach(async () => {
  setDBForTests(null);
  await db.delete();
});

describe("importVideo", () => {
  it("stores the video, thumbnail and project and reports progress", async () => {
    const stages: ImportProgress[] = [];
    const p = await importVideo(video(), (s) => stages.push(s), undefined, deps());

    expect(p.name).toBe("Diwali vlog");
    // No OPFS in Node, so this exercises the IndexedDB fallback.
    expect(p.video).toMatchObject({ storage: "idb-blob", width: 720, height: 1280, durationSec: 3, size: 11 });
    expect(p.video.fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(stages.map((s) => s.stage)).toEqual(expect.arrayContaining(["checking", "copying", "thumbnail", "saving"]));
    expect(stages.at(-1)!.stage).toBe("saving");

    const blob = await getProjectVideo(p);
    expect(await blob!.text()).toBe("video-bytes");
    expect(await getThumbnail(p.id)).not.toBeNull();
    expect(await listProjects()).toHaveLength(1);
  });

  it("rejects images before storing anything", async () => {
    const img = new File(["x"], "photo.jpg", { type: "image/jpeg" });
    await expect(importVideo(img, undefined, undefined, deps())).rejects.toMatchObject({ code: "not-video" });
    expect(await db.videoBlobs.count()).toBe(0);
  });

  it("surfaces decode failures and stores nothing", async () => {
    const d = deps({
      probe: async () => {
        throw new ImportError("unsupported-format", "can't open");
      },
    });
    await expect(importVideo(video(), undefined, undefined, d)).rejects.toMatchObject({ code: "unsupported-format" });
    expect(await db.projects.count()).toBe(0);
    expect(await db.videoBlobs.count()).toBe(0);
  });

  it("rolls back the stored video if a later step fails", async () => {
    const d = deps({
      thumbnail: async () => {
        throw new Error("boom");
      },
    });
    await expect(importVideo(video(), undefined, undefined, d)).rejects.toThrow("boom");
    expect(await db.projects.count()).toBe(0);
    expect(await db.videoBlobs.count()).toBe(0);
  });

  it("works without a thumbnail", async () => {
    const p = await importVideo(video(), undefined, undefined, deps({ thumbnail: async () => null }));
    expect(await getThumbnail(p.id)).toBeNull();
    expect(await getProject(p.id)).toBeDefined();
  });
});

describe("project library", () => {
  it("lists newest first, renames and deletes everything", async () => {
    const d = deps();
    const a = await importVideo(video("a.mp4"), undefined, undefined, d);
    const b = await importVideo(video("b.mp4"), undefined, undefined, d);
    expect((await listProjects()).map((p) => p.id)).toEqual([b.id, a.id]);

    await renameProject(a.id, "  My reel  ");
    expect((await getProject(a.id))!.name).toBe("My reel");
    expect((await listProjects())[0].id).toBe(a.id); // rename bumps updatedAt
    await expect(renameProject(a.id, "   ")).rejects.toThrow(/empty/);

    await deleteProject(a.id);
    expect(await getProject(a.id)).toBeUndefined();
    expect(await db.videoBlobs.get(a.id)).toBeUndefined();
    expect(await db.thumbnails.get(a.id)).toBeUndefined();
    expect(await listProjects()).toHaveLength(1);
  });
});

describe("missing video and relink", () => {
  it("detects a missing video and relinks it", async () => {
    const p = await importVideo(video(), undefined, undefined, deps());
    await db.videoBlobs.delete(p.id); // simulate the browser evicting the data
    expect(await getProjectVideo(p)).toBeNull();

    expect(await checkRelink(p, video())).toEqual({ matches: true });
    expect(await checkRelink(p, video("x.mp4", "other-bytes"))).toMatchObject({ matches: false });
    expect(await checkRelink(p, video("x.mp4", "short"))).toMatchObject({ matches: false, reason: /size/ });

    const updated = await relinkVideo(p, video(), undefined, deps());
    expect(updated.id).toBe(p.id);
    expect(await (await getProjectVideo(updated))!.text()).toBe("video-bytes");
  });
});
