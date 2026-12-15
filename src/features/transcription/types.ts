export type CaptionLanguage = "hi" | "en" | "hinglish";
export type CaptionScript = "devanagari" | "latin";

export interface Word {
  id: string;
  /** Text as displayed in captions (in the transcript's current script). */
  text: string;
  /** Original Devanagari from the model, kept so the script can be switched without re-transcribing. */
  source?: string;
  start: number; // seconds
  end: number; // seconds
  edited?: boolean;
}

export interface Segment {
  id: string;
  words: Word[];
}

export interface Transcript {
  language: CaptionLanguage;
  script: CaptionScript;
  model: string;
  createdAt: number;
  segments: Segment[];
}

/** What the transcription engine returns per window, before post-processing. */
export interface RawChunk {
  text: string;
  timestamp: [number, number | null];
}
