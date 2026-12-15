/**
 * Decorative, CSS-only preview of a word-by-word highlight caption.
 * Purely illustrative: it is not the caption engine (Milestone 5).
 */
const WORDS = ["Yeh", "captions", "automatic", "hain!"];

export function CaptionDemo() {
  return (
    <div
      aria-hidden
      className="relative mx-auto aspect-[9/16] w-40 overflow-hidden rounded-[1.4rem] border border-border bg-gradient-to-b from-[#2a1650] via-[#1a1030] to-[#3b0f2a] shadow-2xl shadow-accent/20"
    >
      <div className="absolute inset-x-6 top-10 h-24 rounded-full bg-accent-2/25 blur-2xl" />
      <div className="absolute inset-x-0 bottom-16 flex flex-wrap justify-center gap-x-1 gap-y-1 px-3">
        {WORDS.map((w, i) => (
          <span
            key={w}
            className="cs-demo-word rounded-md px-1 text-[15px] font-extrabold uppercase leading-tight text-white"
            // Negative delays: all words share one 2.4s cycle, each offset by 0.6s,
            // so exactly one word is highlighted at any moment (no fill-mode artefacts).
            style={{ animationDelay: `${i * 0.6 - 2.4}s` }}
          >
            {w}
          </span>
        ))}
      </div>
      <style>{`
        .cs-demo-word {
          -webkit-text-stroke: 0.5px #000;
          text-shadow: 0 2px 0 rgba(0,0,0,.6);
          animation: cs-demo-hl 2.4s linear infinite;
        }
        @keyframes cs-demo-hl {
          0%, 24.9% { background: var(--lime); color: #111; transform: scale(1.12); -webkit-text-stroke: 0; text-shadow: none; }
          25%, 100% { background: transparent; color: #fff; transform: scale(1); }
        }
      `}</style>
    </div>
  );
}
