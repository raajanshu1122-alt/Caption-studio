import type { Metadata } from "next";
import { Suspense } from "react";
import { EditorScreen } from "@/components/projects/EditorScreen";

export const metadata: Metadata = { title: "Editor" };

// Static export: the project id comes from the query string (/editor/?id=…) and is read
// on the client, so this one static page serves every project, offline too.
export default function EditorPage() {
  return (
    <Suspense fallback={<p className="p-4 text-muted">Loading…</p>}>
      <EditorScreen />
    </Suspense>
  );
}
