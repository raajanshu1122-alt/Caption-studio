import type { Metadata } from "next";
import { PageHeader, ComingInMilestone } from "@/components/layout/PageHeader";

export const metadata: Metadata = { title: "Templates" };

const FIRST_TEN = [
  "Attention",
  "Word by Word",
  "Focus",
  "Ripple",
  "Marker",
  "Green Pop",
  "Simple",
  "Podcast",
  "Afterglow",
  "Spotlight",
];

export default function TemplatesPage() {
  return (
    <>
      <PageHeader title="Templates" subtitle="Caption styles" />
      <main className="pb-nav flex flex-col gap-4 px-4 pt-2">
        <ComingInMilestone milestone={5} title="Template gallery">
          <p>
            Live previews arrive together with the caption renderer. The first ten styles are planned
            below. The library will grow to 41 distinct styles in Milestone 8.
          </p>
          <ul className="mt-3 flex flex-wrap gap-2">
            {FIRST_TEN.map((t) => (
              <li key={t} className="rounded-full border border-border px-3 py-1 text-xs text-foreground/80">
                {t}
              </li>
            ))}
          </ul>
        </ComingInMilestone>
      </main>
    </>
  );
}
