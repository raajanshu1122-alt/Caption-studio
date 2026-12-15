"use client";

import { ALL_FORMATS, AudioSampleSink, BlobSource, Input } from "mediabunny";
import { downmix, StreamingResampler } from "./resampler";
import { TranscriptionError } from "./errors";

const FALLBACK_MAX_BYTES = 250 * 1024 * 1024;

/**
 * Reads only the audio track of a video and returns 16 kHz mono samples.
 * Primary path: Mediabunny demux + WebCodecs decode, streamed chunk by chunk (low memory).
 * Fallback: Web Audio decodeAudioData, only for files small enough to load whole.
 */
export async function extractSpeechAudio(
  file: Blob,
  { signal, onProgress }: { signal?: AbortSignal; onProgress?: (fraction: number) => void } = {},
): Promise<Float32Array> {
  let input: Input | null = null;
  try {
    input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
    const track = await input.getPrimaryAudioTrack();
    if (!track) {
      throw new TranscriptionError("no-audio", "This video has no sound, so there is nothing to transcribe.");
    }
    if (await track.canDecode()) {
      const duration = await track.computeDuration();
      const resampler = new StreamingResampler(track.sampleRate, 16_000, duration);
      const sink = new AudioSampleSink(track);
      for await (const sample of sink.samples()) {
        if (signal?.aborted) {
          sample.close();
          throw new TranscriptionError("cancelled", "Cancelled.");
        }
        const planes: Float32Array[] = [];
        for (let ch = 0; ch < sample.numberOfChannels; ch++) {
          const bytes = sample.allocationSize({ planeIndex: ch, format: "f32-planar" });
          const plane = new Float32Array(bytes / 4);
          sample.copyTo(plane, { planeIndex: ch, format: "f32-planar" });
          planes.push(plane);
        }
        sample.close();
        resampler.push(downmix(planes));
        if (duration > 0) onProgress?.(Math.min(1, sample.timestamp / duration));
      }
      onProgress?.(1);
      return resampler.finish();
    }
  } catch (e) {
    if (e instanceof TranscriptionError) throw e;
    console.warn("Streaming audio extraction failed, trying Web Audio fallback:", e);
  } finally {
    input?.dispose();
  }
  return decodeWithWebAudio(file);
}

async function decodeWithWebAudio(file: Blob): Promise<Float32Array> {
  if (file.size > FALLBACK_MAX_BYTES) {
    throw new TranscriptionError(
      "audio-unsupported",
      "This browser can't read the sound of this video, and the file is too large for the backup method.",
    );
  }
  try {
    // decodeAudioData resamples to the context's rate (16 kHz).
    const ctx = new OfflineAudioContext({ numberOfChannels: 1, length: 1, sampleRate: 16_000 });
    const buf = await ctx.decodeAudioData(await file.arrayBuffer());
    const planes = Array.from({ length: buf.numberOfChannels }, (_, i) => buf.getChannelData(i));
    return downmix(planes).slice();
  } catch {
    throw new TranscriptionError("audio-unsupported", "This browser can't read the sound of this video.");
  }
}
