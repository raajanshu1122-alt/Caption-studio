import Link from "next/link";
import { PageHeader } from "@/components/layout/PageHeader";

export default function NotFound() {
  return (
    <>
      <PageHeader title="Not found" />
      <main className="pb-nav px-4 pt-6 text-center">
        <p className="text-muted">This page doesn&apos;t exist.</p>
        <Link href="/" className="mt-4 inline-flex min-h-12 items-center rounded-xl bg-accent px-6 font-semibold text-white">
          Go home
        </Link>
      </main>
    </>
  );
}
