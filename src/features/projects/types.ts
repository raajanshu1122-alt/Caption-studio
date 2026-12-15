export type VideoStorageKind = "opfs" | "idb-blob";

export interface VideoRef {
  storage: VideoStorageKind;
  fileName: string;
  mimeType: string;
  size: number;
  lastModified: number;
  /** SHA-256 (hex) of the first 1 MiB plus the size; used to verify a relinked file. */
  fingerprint: string;
  durationSec: number;
  /** Display dimensions (rotation already applied by the browser). */
  width: number;
  height: number;
}

import type { Transcript } from "../transcription/types";

export interface Project {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  schemaVersion: 1;
  video: VideoRef;
  transcript?: Transcript;
}

export type ImportStage = "checking" | "copying" | "thumbnail" | "saving";

export interface ImportProgress {
  stage: ImportStage;
  /** 0..1 for the copying stage, otherwise undefined. */
  fraction?: number;
}
