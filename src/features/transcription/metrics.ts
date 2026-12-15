import { transliterate } from "./transliterate";

const DEV_DIGITS = "०१२३४५६७८९";

/** Lowercase, strip punctuation, unify Devanagari variants (nukta, chandrabindu, digits). */
export function normalizeText(text: string): string {
  return text
    .normalize("NFC")
    .replace(/[०-९]/g, (d) => String(DEV_DIGITS.indexOf(d)))
    .normalize("NFD")
    .replace(/़/g, "") // nukta
    .normalize("NFC")
    .replace(/ँ/g, "ं") // chandrabindu → anusvara
    .toLowerCase()
    .replace(/[\p{P}\p{S}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Script-independent form for comparing Hinglish: everything romanized, then common
 * spelling variants folded together (aa/a, ee/i, w/v, ph/f, doubled letters).
 */
export function phoneticRoman(text: string): string {
  return normalizeText(transliterate(normalizeText(text)))
    .replace(/ee/g, "i")
    .replace(/oo/g, "u")
    .replace(/ph/g, "f")
    .replace(/w/g, "v")
    .replace(/z/g, "j")
    .replace(/(.)\1+/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function editDistance<T>(a: T[], b: T[]): number {
  const prev = new Array(b.length + 1).fill(0).map((_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length];
}

export interface Score {
  wer: number;
  cer: number;
  refWords: number;
}

/** Word and character error rates. `mode: "roman"` compares across scripts. */
export function score(ref: string, hyp: string, mode: "native" | "roman" = "native"): Score {
  const f = mode === "roman" ? phoneticRoman : normalizeText;
  const r = f(ref);
  const h = f(hyp);
  const rw = r ? r.split(" ") : [];
  const hw = h ? h.split(" ") : [];
  const rc = Array.from(r.replace(/ /g, ""));
  const hc = Array.from(h.replace(/ /g, ""));
  return {
    wer: rw.length ? editDistance(rw, hw) / rw.length : hw.length ? 1 : 0,
    cer: rc.length ? editDistance(rc, hc) / rc.length : hc.length ? 1 : 0,
    refWords: rw.length,
  };
}
