import type { Metadata } from "next";
import { PageHeader } from "@/components/layout/PageHeader";
import { ProjectList } from "@/components/projects/ProjectList";
import { NewProjectButton } from "@/components/projects/NewProjectButton";

export const metadata: Metadata = { title: "Projects" };

export default function ProjectsPage() {
  return (
    <>
      <PageHeader title="Projects" subtitle="Saved on this phone only" />
      <main className="pb-nav flex flex-col gap-4 px-4 pt-2">
        <NewProjectButton label="New project from gallery" />
        <ProjectList />
      </main>
    </>
  );
}
