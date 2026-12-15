import { describe, expect, it } from "vitest";
import { checkWindow, compressionRatio, hasCharLoop, tokenCap } from "./quality";

const HINDI_OK =
  "कुछ अणुओं में अस्थिर केंद्रक होता है जिसका मतलब यह है कि उनमें थोड़े या बिना किसी झटके से टूटने की प्रवृत्ति होती है";

describe("quality checks (calibrated on real FLEURS/MUCS outputs)", () => {
  it("does not flag correct Hindi text", async () => {
    expect(hasCharLoop(HINDI_OK)).toBe(false);
    expect((await checkWindow(HINDI_OK, 120, 400)).retry).toBe(false);
  });
  it("flags character loops seen in real outputs", () => {
    expect(hasCharLoop("लिबर अप" + "्ट".repeat(60))).toBe(true);
    expect(hasCharLoop("अदिएद़" + "दा".repeat(80))).toBe(true);
  });
  it("flags phrase loops by compression ratio", async () => {
    const loop = "So, let's get started. ".repeat(8);
    expect(await compressionRatio(loop)).toBeGreaterThan(3);
    expect(await checkWindow(loop, 50, 400)).toEqual({ retry: true, reason: "repetitive" });
  });
  it("flags hitting the token cap", async () => {
    expect(await checkWindow("normal text", 398, 400)).toEqual({ retry: true, reason: "token-cap" });
  });
  it("allows long legitimate words like file names", () => {
    expect(hasCharLoop("sevenreasonstoadoptfoss odt")).toBe(false);
  });
  it("caps tokens by window length and language", () => {
    expect(tokenCap(10, "hi")).toBe(216);
    expect(tokenCap(10, "en")).toBe(96);
    expect(tokenCap(30, "hinglish")).toBe(440);
  });
});
