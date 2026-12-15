import type { Metadata } from "next";
import { PageHeader, ComingInMilestone } from "@/components/layout/PageHeader";

export const metadata: Metadata = { title: "Projects" };

export default function ProjectsPage() {
  return (
    <>
      <PageHeader title="Projects" subtitle="Saved on this phone only" />
      <main className="pb-nav flex flex-col gap-4 px-4 pt-2">
        <ComingInMilestone milestone={2} title="Your project library">
          <p>
            Projects will be saved on this device: the video, transcript, word timings, template and
            animation settings. You&apos;ll be able to reopen, rename and delete them, and relink a video
            if the original file was moved.
          </p>
        </ComingInMilestone>
      </main>
    </>
  );
}
