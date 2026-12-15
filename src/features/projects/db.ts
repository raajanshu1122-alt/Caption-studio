import Dexie, { type EntityTable } from "dexie";
import type { Project } from "./types";

export interface BlobRow {
  projectId: string;
  blob: Blob;
}

export class CaptionStudioDB extends Dexie {
  projects!: EntityTable<Project, "id">;
  thumbnails!: EntityTable<BlobRow, "projectId">;
  /** Fallback video storage when OPFS is unavailable. */
  videoBlobs!: EntityTable<BlobRow, "projectId">;

  constructor(name = "caption-studio") {
    super(name);
    this.version(1).stores({
      projects: "id, updatedAt",
      thumbnails: "projectId",
      videoBlobs: "projectId",
    });
  }
}

let instance: CaptionStudioDB | null = null;
export function getDB(): CaptionStudioDB {
  instance ??= new CaptionStudioDB();
  return instance;
}

/** Tests only: swap in an isolated database. */
export function setDBForTests(db: CaptionStudioDB | null) {
  instance = db;
}
