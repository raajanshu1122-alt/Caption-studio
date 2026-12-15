import type { ReactNode } from "react";
import { NetworkBadge } from "@/components/pwa/NetworkBadge";

export function PageHeader({ title, subtitle, logo = false }: { title: string; subtitle?: ReactNode; logo?: boolean }) {
  return (
    <header className="pt-safe sticky top-0 z-30 bg-background/90 backdrop-blur-md">
      <div className="flex min-h-14 items-center gap-3 px-4 py-2">
        {logo && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src="/icons/icon-192.png" alt="" width={32} height={32} className="rounded-lg" />
        )}
        <div className="flex-1">
          <h1 className="text-lg font-bold tracking-tight">{title}</h1>
          {subtitle && <p className="text-xs text-muted">{subtitle}</p>}
        </div>
        <NetworkBadge />
      </div>
    </header>
  );
}

/** Honest placeholder for a section whose feature is scheduled for a later milestone. */
export function ComingInMilestone({ milestone, title, children }: { milestone: number; title: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-dashed border-border bg-surface/60 p-5">
      <span className="inline-block rounded-full bg-surface-2 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-muted">
        Milestone {milestone}
      </span>
      <h2 className="mt-3 font-semibold">{title}</h2>
      <div className="mt-1 text-sm text-muted">{children}</div>
    </section>
  );
}
