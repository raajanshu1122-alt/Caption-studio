"use client";

import { useEffect, useState } from "react";

/**
 * Creates an object URL for a Blob and revokes it when the blob changes or on unmount.
 * The URL is an external resource with a lifecycle, so it is created in an effect
 * (creating it during render would leak URLs under StrictMode double-rendering).
 */
export function useObjectUrl(blob: Blob | null | undefined): string | null {
  const [entry, setEntry] = useState<{ blob: Blob; url: string } | null>(null);

  useEffect(() => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    // Syncing React state with an external resource we just created: intended.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setEntry({ blob, url });
    return () => URL.revokeObjectURL(url);
  }, [blob]);

  return entry && entry.blob === blob ? entry.url : null;
}
