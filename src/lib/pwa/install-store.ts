"use client";

/**
 * Captures Chrome's `beforeinstallprompt` event as early as possible (at module
 * evaluation) so the Install button works even if the event fires before React
 * mounts the component that shows it.
 */

export interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

export type InstallState =
  | { kind: "unknown" } // SSR / before first client read
  | { kind: "installed" } // running as an installed app
  | { kind: "available" } // Chrome offered a native install prompt
  | { kind: "unavailable" }; // no prompt (already installed in browser, iOS, Firefox, criteria unmet…)

let deferred: BeforeInstallPromptEvent | null = null;
let justInstalled = false;
const listeners = new Set<() => void>();
let snapshot: InstallState = { kind: "unknown" };

function isStandalone(): boolean {
  return (
    window.matchMedia?.("(display-mode: standalone)").matches === true ||
    window.matchMedia?.("(display-mode: minimal-ui)").matches === true ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function compute(): InstallState {
  if (typeof window === "undefined") return { kind: "unknown" };
  if (justInstalled || isStandalone()) return { kind: "installed" };
  if (deferred) return { kind: "available" };
  return { kind: "unavailable" };
}

function emit() {
  const next = compute();
  if (next.kind !== snapshot.kind) {
    snapshot = next;
    listeners.forEach((l) => l());
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault(); // show our own button instead of the mini-infobar
    deferred = e as BeforeInstallPromptEvent;
    emit();
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    justInstalled = true;
    emit();
  });
  snapshot = compute();
}

export function subscribeInstall(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function getInstallSnapshot(): InstallState {
  return snapshot;
}

const SERVER_SNAPSHOT: InstallState = { kind: "unknown" };
export function getInstallServerSnapshot(): InstallState {
  return SERVER_SNAPSHOT;
}

/** Shows the native install dialog. Returns the user's choice. */
export async function promptInstall(): Promise<"accepted" | "dismissed" | "unavailable"> {
  const ev = deferred;
  if (!ev) return "unavailable";
  await ev.prompt();
  const { outcome } = await ev.userChoice;
  // A prompt event can only be used once.
  deferred = null;
  emit();
  return outcome;
}
