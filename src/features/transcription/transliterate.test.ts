import { describe, expect, it } from "vitest";
import { transliterate } from "./transliterate";

describe("transliterate (Devanagari → casual Hinglish)", () => {
  const cases: [string, string][] = [
    ["मैं ठीक हूँ", "main theek hoon"],
    ["क्या हाल है", "kya haal hai"],
    ["आज हम बात करेंगे", "aaj hum baat karenge"],
    ["कमल", "kamal"],
    ["करता", "karta"],
    ["समझना", "samajhna"],
    ["हमारा घर", "hamara ghar"],
    ["लड़की", "ladki"],
    ["काम", "kaam"],
    ["तीन", "teen"],
    ["मित्र", "mitra"],
    ["हिंदी", "hindi"],
    ["संबंध", "sambandh"],
    ["ज़िंदगी", "zindagi"],
    ["फ़िल्म", "film"],
    ["बहुत अच्छा", "bahut accha"],
    ["इस वीडियो को लाइक करें", "is video ko like karein"],
    ["दोस्तों, आज का टॉपिक।", "doston, aaj ka topik."],
    ["२०२६ में", "2026 mein"],
  ];
  it.each(cases)("%s → %s", (dev, roman) => {
    expect(transliterate(dev)).toBe(roman);
  });

  it("passes Latin text through untouched (already-English words in Hinglish)", () => {
    expect(transliterate("इस tutorial में हम Excel सीखेंगे")).toBe("is tutorial mein hum Excel sikhenge");
  });

  it("keeps whitespace and empty input", () => {
    expect(transliterate("")).toBe("");
    expect(transliterate("  है  ")).toBe("  hai  ");
  });
});
