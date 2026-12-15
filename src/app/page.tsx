import Link from "next/link";
import { PageHeader } from "@/components/layout/PageHeader";
import { InstallCard } from "@/components/pwa/InstallCard";
import { DeviceReadiness } from "@/components/home/DeviceReadiness";
import { CaptionDemo } from "@/components/home/CaptionDemo";
import { NewProjectButton } from "@/components/projects/NewProjectButton";
import { ProjectList } from "@/components/projects/ProjectList";

const ROADMAP: { label: string; status: "done" | "next" | "planned" }[] = [
  { label: "Installable app that works offline", status: "done" },
  { label: "Import videos from your gallery and save projects", status: "done" },
  { label: "On-device Hindi, English and Hinglish captions", status: "next" },
  { label: "Word-by-word editing and timing", status: "planned" },
  { label: "41 caption templates and 20+ animations", status: "planned" },
  { label: "Export MP4 (720p/1080p), SRT and VTT", status: "planned" },
];

const BADGE = {
  done: "bg-ok/15 text-ok",
  next: "bg-accent/20 text-accent",
  planned: "bg-surface-2 text-muted",
} as const;

export default function Home() {
  return (
    <>
      <PageHeader title="Caption Studio" logo />
      <main className="pb-nav flex flex-col gap-4 px-4 pt-2">
        <section className="overflow-hidden rounded-3xl border border-border bg-gradient-to-br from-surface-2 to-surface p-5">
          <div className="flex items-center gap-4">
            <div className="flex-1">
              <h2 className="text-2xl font-extrabold leading-tight tracking-tight">
                Captions that speak <span className="text-lime">your</span> language
              </h2>
              <p className="mt-2 text-sm text-muted">
                Hindi · English · Hinglish. Word-by-word captions made on your phone. Your videos never
                leave the device.
              </p>
            </div>
            <CaptionDemo />
          </div>
          <div className="mt-5">
            <NewProjectButton />
          </div>
          <p className="mt-2 text-center text-xs text-muted">Pick any video from your gallery. It stays on this phone.</p>
        </section>

        <section aria-labelledby="recent-title">
          <div className="mb-2 flex items-center justify-between">
            <h2 id="recent-title" className="font-semibold">
              Recent projects
            </h2>
            <Link href="/projects/" className="min-h-11 px-2 py-3 text-sm font-medium text-accent">
              See all
            </Link>
          </div>
          <ProjectList limit={3} />
        </section>

        <InstallCard />

        <section className="rounded-2xl border border-border bg-surface p-4" aria-labelledby="ready-title">
          <div className="mb-1 flex items-center justify-between">
            <h2 id="ready-title" className="font-semibold">
              This phone
            </h2>
            <Link href="/settings/" className="min-h-11 px-2 py-3 text-sm font-medium text-accent">
              Details
            </Link>
          </div>
          <DeviceReadiness compact />
        </section>

        <section className="rounded-2xl border border-border bg-surface p-4" aria-labelledby="roadmap-title">
          <h2 id="roadmap-title" className="mb-2 font-semibold">
            What works today
          </h2>
          <ul className="space-y-2">
            {ROADMAP.map((r) => (
              <li key={r.label} className="flex items-center gap-3 text-sm">
                <span
                  className={`w-16 shrink-0 rounded-full px-2 py-0.5 text-center text-[11px] font-semibold uppercase ${BADGE[r.status]}`}
                >
                  {r.status === "done" ? "Ready" : r.status === "next" ? "Next" : "Planned"}
                </span>
                <span className={r.status === "done" ? "" : "text-muted"}>{r.label}</span>
              </li>
            ))}
          </ul>
        </section>
      </main>
    </>
  );
}
