export type TranscriptionErrorCode =
  | "no-audio"
  | "audio-unsupported"
  | "model-download"
  | "out-of-memory"
  | "no-speech"
  | "cancelled"
  | "engine";

export class TranscriptionError extends Error {
  readonly code: TranscriptionErrorCode;
  constructor(code: TranscriptionErrorCode, message: string) {
    super(message);
    this.name = "TranscriptionError";
    this.code = code;
  }
}

/** Maps low-level failures (WASM OOM, fetch errors) to messages a user can act on. */
export function classifyEngineError(e: unknown): TranscriptionError {
  if (e instanceof TranscriptionError) return e;
  const msg = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
  if (/out of memory|memory access out of bounds|Array buffer allocation failed|RangeError: .*(allocation|length)|std::bad_alloc|OOM/i.test(msg)) {
    return new TranscriptionError(
      "out-of-memory",
      "This phone ran out of memory while transcribing. Close other apps and try again, or try a shorter video.",
    );
  }
  if (/fetch|network|Failed to fetch|NetworkError|ERR_INTERNET|status 4\d\d|status 5\d\d|Could not locate file/i.test(msg)) {
    return new TranscriptionError(
      "model-download",
      "Couldn't download the speech model. Check your internet connection and try again. (It's downloaded once, then works offline.)",
    );
  }
  return new TranscriptionError("engine", `Transcription failed: ${msg}`);
}
