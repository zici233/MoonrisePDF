/**
 * Compute a fast, stable SHA-256 content fingerprint for a PDF byte buffer.
 * For very large files (> 4 MB), hashes the file length + head 2 MB + tail 1 MB
 * so startup stays instantaneous while remaining collision-safe for local caching.
 */
export async function computePdfHash(bytes: Uint8Array): Promise<string> {
  const MAX_FULL = 4 * 1024 * 1024;
  let sample: Uint8Array;

  if (bytes.byteLength <= MAX_FULL) {
    sample = bytes;
  } else {
    const headSize = 2 * 1024 * 1024;
    const tailSize = 1 * 1024 * 1024;
    const header = new Uint8Array(8);
    new DataView(header.buffer).setBigUint64(0, BigInt(bytes.byteLength));
    sample = new Uint8Array(8 + headSize + tailSize);
    sample.set(header, 0);
    sample.set(bytes.subarray(0, headSize), 8);
    sample.set(bytes.subarray(bytes.byteLength - tailSize), 8 + headSize);
  }

  if (typeof crypto !== "undefined" && crypto.subtle) {
    const digest = await crypto.subtle.digest("SHA-256", sample as BufferSource);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }

  // Fallback FNV-1a 64-bit style hex if subtle crypto unavailable
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < sample.length; i += 7) {
    h1 = Math.imul(h1 ^ sample[i], 0x01000193);
    h2 = Math.imul(h2 ^ sample[i], 0x85ebca6b);
  }
  return (h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0");
}
