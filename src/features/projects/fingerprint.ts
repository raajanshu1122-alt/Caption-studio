const HEAD_BYTES = 1024 * 1024;

/** SHA-256 of the first 1 MiB + total size. Cheap even for multi-GB files. */
export async function fingerprintFile(file: Blob): Promise<string> {
  const head = await file.slice(0, HEAD_BYTES).arrayBuffer();
  const sizeBytes = new TextEncoder().encode(`:${file.size}`);
  const buf = new Uint8Array(head.byteLength + sizeBytes.byteLength);
  buf.set(new Uint8Array(head), 0);
  buf.set(sizeBytes, head.byteLength);
  const digest = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
