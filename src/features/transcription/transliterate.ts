/**
 * Devanagari → casual Roman "Hinglish", the way people type Hindi on social media
 * (मैं ठीक हूँ → "main theek hoon"), not a scholarly scheme like IAST.
 *
 * Rules: inherent-vowel (schwa) deletion, long vowels written double only in short
 * words (काम → kaam, but हमारा → hamara), anusvara as n/m, a dictionary of very common
 * words and English loanwords Whisper writes in Devanagari (वीडियो → video).
 * Latin text, digits and punctuation pass through.
 */

const CONSONANTS: Record<string, string> = {
  क: "k", ख: "kh", ग: "g", घ: "gh", ङ: "n",
  च: "ch", छ: "chh", ज: "j", झ: "jh", ञ: "n",
  ट: "t", ठ: "th", ड: "d", ढ: "dh", ण: "n",
  त: "t", थ: "th", द: "d", ध: "dh", न: "n",
  प: "p", फ: "ph", ब: "b", भ: "bh", म: "m",
  य: "y", र: "r", ल: "l", व: "v", श: "sh", ष: "sh", स: "s", ह: "h",
  ळ: "l", क़: "q", ख़: "kh", ग़: "gh", ज़: "z", फ़: "f", ड़: "d", ढ़: "dh", य़: "y",
};
// Consonant + nukta (U+093C) → precomposed key above.
const NUKTA_BASE: Record<string, string> = { क: "क़", ख: "ख़", ग: "ग़", ज: "ज़", फ: "फ़", ड: "ड़", ढ: "ढ़", य: "य़" };

const VOWELS: Record<string, string> = {
  अ: "a", आ: "aa", इ: "i", ई: "ee", उ: "u", ऊ: "oo", ऋ: "ri", ए: "e", ऐ: "ai", ओ: "o", औ: "au", ऑ: "o", ऍ: "e",
};
const MATRAS: Record<string, string> = {
  "ा": "aa", "ि": "i", "ी": "ee", "ु": "u", "ू": "oo", "ृ": "ri", "े": "e", "ै": "ai", "ो": "o", "ौ": "au", "ॉ": "o", "ॅ": "e",
};
const HALANT = "्";
const ANUSVARA = "ं";
const CHANDRABINDU = "ँ";
const VISARGA = "ः";
const NUKTA = "़";
const LABIALS = new Set(["प", "फ", "ब", "भ", "म"]);

/** Very common words whose casual spelling rules can't derive. */
const WORDS: Record<string, string> = {
  है: "hai", हैं: "hain", मैं: "main", में: "mein", मेँ: "mein", नहीं: "nahi", नही: "nahi", क्या: "kya",
  यह: "yeh", वह: "woh", ये: "ye", वो: "wo", और: "aur", कि: "ki", की: "ki", के: "ke", का: "ka", को: "ko",
  से: "se", पर: "par", भी: "bhi", तो: "to", हम: "hum", तुम: "tum", आप: "aap", एक: "ek", कुछ: "kuch",
  बहुत: "bahut", अच्छा: "accha", अच्छी: "acchi", अच्छे: "acche", ठीक: "theek", हाँ: "haan", हां: "haan",
  जी: "ji", अब: "ab", सब: "sab", कैसे: "kaise", कैसा: "kaisa", क्यों: "kyun", क्यूं: "kyun", कहाँ: "kahan",
  कहां: "kahan", यहाँ: "yahan", यहां: "yahan", वहाँ: "wahan", वहां: "wahan", इस: "is", उस: "us",
  लिए: "liye", लिये: "liye", दिया: "diya", किया: "kiya", गया: "gaya", गए: "gaye", गये: "gaye", रहा: "raha",
  रहे: "rahe", रही: "rahi", था: "tha", थे: "the", थी: "thi", साथ: "saath", बात: "baat", आज: "aaj",
  कल: "kal", फिर: "phir", लेकिन: "lekin", अगर: "agar", जैसे: "jaise", वाला: "wala", वाले: "wale",
  वाली: "wali", हूँ: "hoon", हूं: "hoon", चलिए: "chaliye", चलो: "chalo", दोस्तों: "doston", दोस्तो: "dosto",
  मेरा: "mera", मेरी: "meri", मेरे: "mere", तेरा: "tera", हमारा: "hamara", आपका: "aapka", आपकी: "aapki",
  आपके: "aapke", अपना: "apna", अपनी: "apni", अपने: "apne", जो: "jo", सकते: "sakte", सकता: "sakta",
  ज़्यादा: "zyada", ज्यादा: "zyada", शुरू: "shuru", पहले: "pehle", पहला: "pehla", सबसे: "sabse",
  हमें: "humein", उन्हें: "unhe", इसे: "ise", उसे: "use", मुझे: "mujhe", तुम्हें: "tumhe", कोई: "koi",
  होगा: "hoga", होगी: "hogi", होंगे: "honge", करना: "karna", करें: "karein", करो: "karo", देखो: "dekho",
  देखिए: "dekhiye", बताओ: "batao", बताइए: "bataiye", धन्यवाद: "dhanyavaad", नमस्ते: "namaste",
};

/** English loanwords Whisper often writes in Devanagari, mapped back to English spelling. */
const LOANWORDS: Record<string, string> = {
  वीडियो: "video", वीडियोज़: "videos", वीडियोस: "videos", चैनल: "channel", सब्सक्राइब: "subscribe",
  लाइक: "like", शेयर: "share", कमेंट: "comment", कमेंट्स: "comments", फॉलो: "follow", ऑफिस: "office",
  स्क्रीन: "screen", फोन: "phone", फ़ोन: "phone", मोबाइल: "mobile", इंटरनेट: "internet", सिस्टम: "system",
  ऑपरेटिंग: "operating", टैब: "tab", बटन: "button", क्लिक: "click", फाइल: "file", फ़ाइल: "file",
  फॉन्ट: "font", स्लाइड: "slide", प्रेजेंटेशन: "presentation", प्रेजैटेशन: "presentation", विंडो: "window",
  ऑप्शन: "option", सेटिंग: "setting", सेटिंग्स: "settings", ट्यूटोरियल: "tutorial", ऐप: "app",
  एप: "app", डाउनलोड: "download", अपलोड: "upload", लिंक: "link", पोस्ट: "post", रील: "reel",
  रील्स: "reels", इंस्टाग्राम: "instagram", यूट्यूब: "youtube", व्हाट्सएप: "whatsapp", गूगल: "google",
  कंप्यूटर: "computer", कम्प्यूटर: "computer", लैपटॉप: "laptop", डेटा: "data", सॉफ्टवेयर: "software",
  बिजनेस: "business", मार्केटिंग: "marketing", प्रोडक्ट: "product", कस्टमर: "customer", ऑनलाइन: "online",
  ऑफलाइन: "offline", टाइम: "time", टीम: "team", प्रॉब्लम: "problem", सॉल्यूशन: "solution", आइडिया: "idea",
  स्टार्ट: "start", एंड: "end", ओके: "okay", थैंक्यू: "thank you", सॉरी: "sorry", प्लीज: "please",
  प्लीज़: "please", हेलो: "hello", हाय: "hi", बाय: "bye", गाइज़: "guys", गाइज: "guys", लाइव: "live",
  कैमरा: "camera", एडिट: "edit", एडिटिंग: "editing", कैप्शन: "caption", कैप्शंस: "captions",
  टेम्पलेट: "template", स्टाइल: "style", कलर: "color", पेज: "page", वेबसाइट: "website", प्रोसेस: "process",
  स्टेप: "step", इन्सर्ट: "insert", इंसर्ट: "insert", कॉपी: "copy", पेस्ट: "paste", सेव: "save",
  नॉर्मल: "normal", मेन्यू: "menu", मैनेजर: "manager", कंपनी: "company", जॉब: "job", ऑफर: "offer",
  सेल: "sale", प्राइस: "price", फ्री: "free", ब्रांड: "brand", मेकअप: "makeup", फैशन: "fashion",
  फिटनेस: "fitness", जिम: "gym", डाइट: "diet", रेसिपी: "recipe", ट्रैवल: "travel", व्लॉग: "vlog",
};

const DEVANAGARI_DIGITS = "०१२३४५६७८९";

interface Syllable {
  cons: string; // romanized consonant (or "" for an independent vowel)
  vowel: string; // romanized vowel; "a" may be an inherent schwa
  inherent: boolean; // vowel is the inherent schwa (deletable)
  halant: boolean; // explicit virama: no vowel
  nasal: "" | "anusvara" | "chandrabindu";
  nextLabial: boolean;
  visarga: boolean;
  isConsonant: boolean;
}

function parseWord(word: string): Syllable[] {
  const syl: Syllable[] = [];
  const chars = Array.from(word.normalize("NFC"));
  for (let i = 0; i < chars.length; i++) {
    let c = chars[i];
    if (chars[i + 1] === NUKTA && NUKTA_BASE[c]) {
      c = NUKTA_BASE[c];
      i++;
    }
    const last = syl[syl.length - 1];
    if (CONSONANTS[c] !== undefined) {
      if (last && last.nasal === "anusvara" && !last.nextLabial) last.nextLabial = LABIALS.has(c);
      syl.push({ cons: CONSONANTS[c], vowel: "a", inherent: true, halant: false, nasal: "", nextLabial: false, visarga: false, isConsonant: true });
    } else if (VOWELS[c] !== undefined) {
      syl.push({ cons: "", vowel: VOWELS[c], inherent: false, halant: false, nasal: "", nextLabial: false, visarga: false, isConsonant: false });
    } else if (MATRAS[c] !== undefined && last) {
      last.vowel = MATRAS[c];
      last.inherent = false;
    } else if (c === HALANT && last) {
      last.halant = true;
      last.vowel = "";
      last.inherent = false;
    } else if ((c === ANUSVARA || c === CHANDRABINDU) && last) {
      last.nasal = c === ANUSVARA ? "anusvara" : "chandrabindu";
      // Look ahead for a labial to pick m vs n.
      const next = chars[i + 1];
      last.nextLabial = c === ANUSVARA && next !== undefined && LABIALS.has(next);
    } else if (c === VISARGA && last) {
      last.visarga = true;
    }
  }
  return syl;
}

function romanizeWord(word: string): string {
  const syl = parseWord(word);
  if (syl.length === 0) return "";
  const n = syl.length;

  // Schwa deletion. Final schwa is dropped (कमल → kamal) unless the word is a single
  // consonant or ends in a conjunct (मित्र → mitra).
  const lastS = syl[n - 1];
  // Final conjuncts ending in r/y/v keep the vowel (मित्र mitra, विद्य vidya); others drop it (फ़िल्म film).
  const keepsFinalA = n >= 2 && syl[n - 2].halant && ["r", "y", "v"].includes(lastS.cons);
  if (lastS.inherent && n > 1 && !keepsFinalA && !lastS.nasal) {
    lastS.vowel = "";
  }
  // Medial: V C(a) C V → drop the schwa (करता → karta, समझना → samajhna).
  for (let i = n - 2; i >= 1; i--) {
    const s = syl[i];
    if (!s.inherent || s.nasal) continue;
    const prev = syl[i - 1];
    const next = syl[i + 1];
    const prevHasVowel = prev.vowel !== "";
    const nextHasVowel = next.vowel !== "";
    // Keep the schwa after a nasal: deleting it would make a 3-consonant cluster (ज़िंदगी zindagi).
    if (prevHasVowel && !prev.nasal && nextHasVowel && next.isConsonant && !next.halant) {
      s.vowel = "";
      s.inherent = false;
    }
  }

  // Short words keep long vowels doubled (काम kaam, तीन teen); longer words use the
  // casual single letter (हमारा hamara, लड़की ladki).
  const vowelCount = syl.filter((s) => s.vowel !== "").length;
  const shortWord = vowelCount <= 1;

  let out = "";
  syl.forEach((s, i) => {
    let v = s.vowel;
    const isLast = i === n - 1;
    if (!shortWord && s.isConsonant) {
      if (v === "aa") v = "a";
      else if (v === "ee") v = "i";
      else if (v === "oo") v = "u";
    } else if (isLast && n > 1 && v === "ee") {
      v = "i";
    }
    // Word-initial independent आ keeps "aa" (आज aaj, आसान aasan).
    if (!s.isConsonant && i === 0) v = s.vowel;
    out += s.cons + v;
    if (s.nasal) out += s.nasal === "anusvara" && s.nextLabial ? "m" : "n";
    if (s.visarga) out += "h";
  });
  return out;
}

/** Transliterates one token. Exported for word-by-word use in the caption editor. */
export function transliterateWord(token: string): string {
  if (!/[ऀ-ॿ]/.test(token)) return token;
  // Separate leading/trailing punctuation.
  const m = token.match(/^([^ऀ-ॿ\w]*)([\s\S]*?)([^ऀ-ॿ\w]*)$/u);
  const [, lead, core, trail] = m ?? ["", "", token, ""];
  const clean = core.normalize("NFC");
  const bare = clean.replace(/[।॥]/g, "");
  let roman = LOANWORDS[bare] ?? WORDS[bare];
  if (roman === undefined) {
    roman = Array.from(bare)
      .map((ch) => {
        const d = DEVANAGARI_DIGITS.indexOf(ch);
        return d >= 0 ? String(d) : ch;
      })
      .join("")
      .replace(/[ऀ-ॿ]+/g, (w) => romanizeWord(w));
  }
  const fixPunct = (s: string) => s.replace(/[।॥]/g, ".");
  return fixPunct(lead) + roman + fixPunct(clean.endsWith("।") || clean.endsWith("॥") ? "." : "") + fixPunct(trail);
}

export function transliterate(text: string): string {
  return text
    .split(/(\s+)/)
    .map((t) => (/\s/.test(t) ? t : transliterateWord(t)))
    .join("");
}

export function hasDevanagari(text: string): boolean {
  return /[ऀ-ॿ]/.test(text);
}
