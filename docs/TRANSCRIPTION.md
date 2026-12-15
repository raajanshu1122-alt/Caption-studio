# On-device transcription: how it works and how well it works

Caption Studio turns speech into captions **on the phone**. No audio is uploaded, and
there is no API key and no per-minute cost. This page shows what the engine does and
what we measured on real speech. It does not hide the weak spots.

## Pipeline

1. **Audio extraction (main thread, streaming).** mediabunny demuxes the video and
   WebCodecs decodes the audio track a chunk at a time. A windowed-sinc resampler
   turns it into 16 kHz mono. If the browser cannot decode the codec, it falls back
   to `decodeAudioData` (videos up to 250 MB). Memory use is about 64 KB per second
   of video, not the size of the whole file.
2. **Windows.** The audio is cut into windows of at most 29 s, at the quietest
   300 ms near each limit, so a cut never falls inside a word. Silent windows are
   skipped.
3. **Whisper in a Web Worker.** Transformers.js runs
   `onnx-community/whisper-*_timestamped` (8-bit quantized) on ONNX Runtime WASM,
   using several threads when the page is cross-origin isolated. The `_timestamped`
   exports include the cross-attention outputs that give **word-level timestamps**.
   The ONNX Runtime files are self-hosted under `/ort/`, so there is no third-party
   CDN at run time.
4. **Loudness.** Whisper's features depend on absolute level, so quiet speech is either
   transcribed as nothing or turns into a loop. Each window is therefore amplified until
   its loud frames reach a fixed level (gain capped between 1× and 20×; loud audio is
   never turned down).
   - Measured on our test clip: a sentence at about −30 dBFS came out as "देटा देटा …".
   - With 3.5× gain it was transcribed correctly.
5. **Seeking past early stops.** Whisper sometimes ends a window after the first
   sentence (it emits end-of-text at a pause) and silently drops the rest. When the
   last word ends ≥ 1.5 s before the window end and there is still sound after it, the
   next window starts right after that word, as OpenAI's own long-form decoder does.
   In the browser test, this recovered a whole sentence that was otherwise missing.
6. **Hallucination guard, per window.** Whisper sometimes loops ("आप आप आप …",
   "ॐ ॐ ॐ …"). The engine detects this in three ways:
   - character loops;
   - hitting a token cap sized to the window length (20 tokens/s for Hindi, 8 for
     English; real speech peaks at 16 and 4);
   - a gzip compression ratio over 3.0.

   On any of these it decodes again with temperature 0.2, then 0.4, then 0.6.
   Any repeated phrase left over afterwards is collapsed. Words that Whisper places at
   the very end of a window (no audio under them) and broken characters (U+FFFD) are
   dropped.
7. **Script.**
   - **Hindi:** Devanagari, as Whisper writes it.
   - **Hinglish:** each Devanagari word is transliterated into casual Roman spelling
     (`आपका स्वागत है` → `aapka swagat hai`). It uses schwa deletion and a word list
     for common Hindi words and English loanwords (`वीडियो` → `video`).
   - The original Devanagari is kept with every word, so the user can switch scripts
     at any time without transcribing again.
8. **Segments.** Words are grouped into caption lines: at most 12 words, broken at
   pauses of 0.8 s or more and at sentence ends.

A silent sound track is reported as "no speech" before the model is downloaded.

## Why Hinglish is transcribed as Hindi

We tried the three ways Whisper can be asked to handle Hinglish speech, on the same
10 clips:

| Setting | What Whisper actually does |
| --- | --- |
| `language: "hindi"` | Transcribes everything in Devanagari, including the English words (`कमान्ट लाईन`). |
| `language: "english"` | **Translates** into English: "Welcome to the command line arguments per spoken tutorial." The result is not what was said. |
| auto-detect | Picked English on all 10 clips, so it translated too. |

So Hinglish mode always uses `hindi` and then romanizes. Translating would give
captions that do not match the speaker's words, which is worse than spelling mistakes.

## Measured accuracy and speed

**Setup:**

- Node.js, onnxruntime CPU on a 4-core cloud VM, q8 models: the same models and
  decoding settings as the app.
- WER and CER are computed with `src/features/transcription/metrics.ts` after
  removing repetitions, as the app does.
- The "roman" columns compare both sides in a phonetic Roman form, so `सरकार` and
  `सर्कार` count as the same word. This is closer to what a viewer perceives.

**Data:**

- **Hindi:** Google FLEURS `hi_in` test (read speech, CC BY 4.0).
- **Hinglish:** MUCS 2021 Hindi-English code-switching (lecture speech), clips with
  at least 20% English words.
- **English:** FLEURS `en_us`.

| Model (download) | Speech | Clips | WER | CER | WER (roman) | CER (roman) | Loops left | Speed (RTF) |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| small (249 MB) | English | 10 | 7.5% | 3.5% | | | 0 | 0.62 |
| base (77 MB) | English | 15 | 10.4% | 5.3% | | | 0 | 0.34 |
| tiny (41 MB) | English | 15 | 28.8% | 16.1% | | | 0 | 0.23 |
| small, plain decoding | Hindi | 20 | 80.5% | 73.0% | 77.1% | 50.6% | 3 | 2.23 |
| **small, the app's pipeline** | Hindi | 20 | **66.7%** | **36.7%** | 62.3% | **29.0%** | 1 | 1.70 |
| small, plain decoding | Hinglish | 20 | 99.1% | 140.2% | 96.1% | 100.7% | 5 | 2.57 |
| small, + temperature fallback | Hinglish | 20 | 100.0% | 87.7% | 96.6% | 62.2% | 2 | 4.39 |
| **small, the app's pipeline** | Hinglish | 20 | 100.0% | **86.5%** | 97.4% | **60.8%** | 3 | 2.55 |
| base | Hinglish | 10 | 100.7% | 295.2% | 91.0% | 243.5% | 2 | 0.94 |

"The app's pipeline" means loudness normalisation, a token cap and temperature fallback,
with the same code as the app (`src/features/transcription`). Runs are one clip per window,
so seeking is not exercised here; the browser test below covers it.

RTF is the real-time factor: processing time divided by audio length. An RTF of 2
means a 1-minute video takes 2 minutes.

### What these numbers mean

- **English is good.** small makes about 1 word error in 13. base is a good, fast
  choice for English.
- **Hindi is usable but needs editing.** Loudness normalisation was the biggest single
  win: CER fell from 73% to 37%, and loops fell from 3 to 1. Most remaining errors are
  spelling, not wrong words (`सर्कार` for `सरकार`, `तेलीविजन` for `टेलीविजन`). The roman
  CER of 29% shows the sounds are mostly right. Expect to fix a few words per sentence.
  That is why the word editor (Milestone 4) comes next.
- **Hinglish is the hardest case.**
  - English words come out in Devanagari phonetics (`डोक्यमें` for "document"), and
    the transliterator can only partly recover them.
  - The WER figures are pessimistic. Some MUCS reference texts do not match their
    audio segment: the reference "मैं एक्सफिग वर्ज़न 32…" is paired with audio that
    says "चलिए फाइल पर…". So treat them as a lower bound.
  - Temperature fallback cut the remaining loops from 5 to 2–3 and roman CER from
    about 100% to 61%. The cost is more time on difficult clips.
- **tiny and base cannot do Hindi.** On Hindi they output Urdu script, English
  translations or hallucinations. The app offers them only for English.
- **Speed on phones will be slower than these figures.** A mid-range Android phone
  is typically 2 to 4 times slower than this VM for WASM inference. Expect several
  minutes per minute of Hindi video with the small model.
- **Hindi fine-tunes were rejected.** For example, `whisper-hindi-small` ONNX ships
  without alignment heads, so it cannot produce word timestamps.

### In the browser

The e2e test runs the production build in Chromium (Pixel 7 emulation, 4-core VM, WASM,
4 threads). It uses the 17 s FLEURS clip of two sentences with a pause between them, the
second sentence much quieter:

```
अपनी सर्कार के लावाब अन्ये देशों की सर्कारों की सला लेए सकते हैं हला की उनकी सला उनके
नागरिकों को द्यान में रख्व्डी जाती है | तनेविजन लिए पोटो में प्लाँट से मिकलने वाला सबेद
वुआं दिनाद दिखाया बैया है
```

Reference: "अपनी सरकार के अलावा आप अन्य देशों की सरकारों की सलाह ले सकते हैं हालांकि
उनकी सलाह उनके नागरिकों को ध्यान में रखकर दी जाती है | टेलीविजन रिपोर्टों में प्लांट से
निकलने वाला सफेद धुआं दिखाया गया है"

- Every word got a timestamp. The first sentence spans 0.66–10.00 s and the second
  12.58–16.84 s, matching the audio (the second sentence starts at 12.1 s).
- Hinglish output: "apni sarkar ke lavab anye deshon ki sarkaron ki sala lee sakte hain …
  plaant se mikalne wala sabed …".
- The whole run took about 34 s, including loading the model from disk.
- Before the seek and loudness fixes, the second sentence was missing entirely.

### Honesty rules the code follows

- If a download fails, the model crashes or runs out of memory, or no speech is
  found, the user sees an error and **no transcript is saved**. Tests in
  `tests/e2e/transcription.spec.ts` check this.
- The UI states the download size before the first run, says that work happens on
  the phone, and warns on low-memory devices.
- The panel says that automatic captions make mistakes in Hindi and Hinglish.

## Reproducing

- Unit tests: `npm test` covers the resampler, windows, quality checks,
  transliteration and word timing.
- Browser end-to-end test with the real model:
  1. Download `onnx-community/whisper-small_timestamped` (the `onnx/*_quantized.onnx`
     files plus the JSON configs) into `<dir>/onnx-community/whisper-small_timestamped/`.
  2. Run `CS_MODEL_DIR=<dir> npx playwright test tests/e2e/transcription.spec.ts --trace off`.
  3. Without `CS_MODEL_DIR`, the real-model tests are skipped and the failure-path
     tests still run.

## Optional cloud module (not built yet)

A separate, opt-in WhisperX module (Milestone 9) can give better Hindi accuracy on a
server the user runs themselves. It will never be required and never be on by
default.
