"use client";

import { useState, useSyncExternalStore } from "react";
import {
  getInstallServerSnapshot,
  getInstallSnapshot,
  promptInstall,
  subscribeInstall,
} from "@/lib/pwa/install-store";

export function InstallCard() {
  const state = useSyncExternalStore(subscribeInstall, getInstallSnapshot, getInstallServerSnapshot);
  const [result, setResult] = useState<string | null>(null);

  if (state.kind === "unknown" || state.kind === "installed") return null;

  return (
    <section
      aria-labelledby="install-title"
      data-testid="install-card"
      className="rounded-2xl border border-border bg-surface p-4"
    >
      <div className="flex items-start gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icons/icon-192.png" alt="" width={44} height={44} className="rounded-xl" />
        <div className="flex-1">
          <h2 id="install-title" className="font-semibold">
            Install Caption Studio
          </h2>
          <p className="mt-0.5 text-sm text-muted">
            Opens full screen from your home screen, and starts even without internet.
          </p>
        </div>
      </div>

      {state.kind === "available" ? (
        <button
          data-testid="install-button"
          className="mt-4 min-h-12 w-full rounded-xl bg-foreground text-base font-semibold text-background active:opacity-80"
          onClick={async () => {
            const outcome = await promptInstall();
            setResult(outcome === "dismissed" ? "Install cancelled. You can install later from here." : null);
          }}
        >
          Install app
        </button>
      ) : (
        <p data-testid="install-manual" className="mt-3 rounded-xl bg-surface-2 p-3 text-sm text-muted">
          To install, open the Chrome menu{" "}
          <span aria-label="three dots" className="font-bold text-foreground">
            ⋮
          </span>{" "}
          and tap <strong className="text-foreground">Install app</strong> (or{" "}
          <strong className="text-foreground">Add to Home screen</strong>). If you don&apos;t see the
          option, the app may already be installed.
        </p>
      )}
      {result && <p className="mt-2 text-sm text-muted">{result}</p>}
    </section>
  );
}
