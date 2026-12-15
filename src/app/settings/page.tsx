import type { Metadata } from "next";
import { PageHeader } from "@/components/layout/PageHeader";
import { DeviceReadiness } from "@/components/home/DeviceReadiness";
import { InstallCard } from "@/components/pwa/InstallCard";

export const metadata: Metadata = { title: "Device" };

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="Device" subtitle="What this phone can do" />
      <main className="pb-nav flex flex-col gap-4 px-4 pt-2">
        <section className="rounded-2xl border border-border bg-surface p-4">
          <h2 className="mb-1 font-semibold">Capabilities</h2>
          <p className="mb-2 text-xs text-muted">
            Checked live in this browser. These checks decide the export resolution and the speech model.
          </p>
          <DeviceReadiness />
        </section>
        <InstallCard />
        <section className="rounded-2xl border border-border bg-surface p-4 text-sm text-muted">
          <h2 className="mb-1 font-semibold text-foreground">Privacy</h2>
          Caption Studio runs in your browser. Videos and transcripts stay on this device. Nothing is
          uploaded unless you turn on an optional cloud service yourself.
        </section>
      </main>
    </>
  );
}
