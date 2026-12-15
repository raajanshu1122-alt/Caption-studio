"use client";

import { useEffect, useRef, useState } from "react";
// Imported for its side effect: start listening for `beforeinstallprompt` immediately.
import "@/lib/pwa/install-store";

/**
 * Registers /sw.js (production builds only) and shows an "Update ready" bar
 * when a new version has been downloaded. The new version only takes over when
 * the user taps Reload, so an update never interrupts an edit or an export.
 */
export function ServiceWorkerManager() {
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Only reload when the user asked for the update. On first install the SW also
  // claims the page (controllerchange), and that must NOT reload it.
  const userRequestedUpdate = useRef(false);

  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;

    let cancelled = false;
    let removeVisibility = () => {};
    let reloading = false;
    const onControllerChange = () => {
      if (reloading || !userRequestedUpdate.current) return;
      reloading = true;
      window.location.reload();
    };

    (async () => {
      try {
        const reg = await navigator.serviceWorker.register("/sw.js", {
          scope: "/",
          updateViaCache: "none",
        });
        if (cancelled) return;

        const track = (sw: ServiceWorker | null) => {
          if (!sw) return;
          sw.addEventListener("statechange", () => {
            // "installed" while a controller exists means: an update is waiting.
            if (sw.state === "installed" && navigator.serviceWorker.controller) setWaiting(sw);
          });
        };

        if (reg.waiting && navigator.serviceWorker.controller) setWaiting(reg.waiting);
        track(reg.installing);
        reg.addEventListener("updatefound", () => track(reg.installing));

        // Check for updates when the app returns to the foreground.
        const onVisible = () => {
          if (document.visibilityState === "visible") reg.update().catch(() => {});
        };
        document.addEventListener("visibilitychange", onVisible);
        removeVisibility = () => document.removeEventListener("visibilitychange", onVisible);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    })();

    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
    return () => {
      cancelled = true;
      removeVisibility();
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
    };
  }, []);

  if (error) {
    return (
      <div
        role="alert"
        className="fixed inset-x-3 top-3 z-50 mx-auto max-w-xl rounded-xl border border-danger/40 bg-surface p-3 text-sm text-danger"
      >
        Offline support could not be enabled: {error}
        <button className="ml-2 underline" onClick={() => setError(null)}>
          Dismiss
        </button>
      </div>
    );
  }

  if (!waiting) return null;

  return (
    <div
      role="status"
      className="fixed inset-x-3 bottom-[calc(var(--nav-height)+env(safe-area-inset-bottom)+12px)] z-50 mx-auto flex max-w-xl items-center gap-3 rounded-2xl border border-border bg-surface-2 p-3 shadow-xl"
    >
      <p className="flex-1 text-sm">A new version of Caption Studio is ready.</p>
      <button
        className="min-h-11 rounded-xl bg-accent px-4 text-sm font-semibold text-white active:opacity-80"
        onClick={() => {
          userRequestedUpdate.current = true;
          waiting.postMessage({ type: "SKIP_WAITING" });
        }}
      >
        Reload
      </button>
    </div>
  );
}
