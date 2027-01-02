/**
 * Zero-dependency pure TypeScript archive extractor for LaTeX source bundles.
 * Supports:
 * - Single `.tex` files
 * - `.zip` archives (Overleaf exports, stored & deflate methods)
 * - `.tar` archives (POSIX ustar + GNU LongLink)
 * - `.tar.gz` / `.tgz` archives (arXiv source bundles)
 * - Single gzip-compressed `.tex` files (`.gz`, common on older arXiv papers)
 *
 * Uses the standard Web / Node 18+ `DecompressionStream` API (zero external dependencies).
 */

const IGNORED_EXT_REGEX = /\.(aux|log|out|toc|lof|lot|fls|fdb_latexmk|synctex|blg|nav|snm|vrb|bcf|run\.xml|spl|dvi|ps)$/i;

export function isSupportedLatexFileName(name: string): boolean {
  const lower = name.toLowerCase();
  return (
    lower.endsWith(".tex") ||
    lower.endsWith(".zip") ||
    lower.endsWith(".tar.gz") ||
    lower.endsWith(".tgz") ||
    lower.endsWith(".tar") ||
    lower.endsWith(".gz")
  );
}

export function normalizeArchivePath(rawPath: string): string {
  return rawPath
    .replace(/\\/g, "/")
    .replace(/^\.\/+/, "")
    .replace(/\/+/g, "/")
    .replace(/^\/+/, "");
}

function shouldSkipPath(normPath: string): boolean {
  if (!normPath || normPath.endsWith("/")) return true;
  if (normPath.includes("__MACOSX/")) return true;
  const parts = normPath.split("/");
  if (parts.some((p) => p === ".git" || p === "node_modules" || p === ".DS_Store")) {
    return true;
  }
  const base = parts[parts.length - 1];
  if (base.startsWith("._")) return true;
  if (normPath.toLowerCase().endsWith(".synctex.gz")) return true;
  if (IGNORED_EXT_REGEX.test(base)) return true;
  return false;
}

async function decompressStreamBytes(
  data: Uint8Array,
  format: "gzip" | "deflate-raw"
): Promise<Uint8Array> {
  const ds = new DecompressionStream(format);
  const writer = ds.writable.getWriter();
  // Copy into a plain ArrayBuffer slice so TS strict BufferSource types always pass
  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  const writePromise = writer.write(copy).then(() => writer.close());

  const reader = ds.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        chunks.push(value);
        total += value.byteLength;
      }
    }
    await writePromise;
  } catch (err) {
    reader.cancel().catch(() => {});
    throw err;
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

function readAscii(bytes: Uint8Array, start: number, length: number): string {
  let end = start;
  const limit = Math.min(bytes.length, start + length);
  while (end < limit && bytes[end] !== 0) end++;
  const decoder = new TextDecoder("utf-8", { fatal: false });
  return decoder.decode(bytes.subarray(start, end));
}

function parseOctal(str: string): number {
  const clean = str.replace(/\0/g, "").trim();
  if (!clean) return 0;
  const val = parseInt(clean, 8);
  return Number.isFinite(val) ? val : 0;
}

function looksLikeTar(bytes: Uint8Array): boolean {
  if (bytes.length < 512) return false;
  // Standard POSIX ustar magic at offset 257 ("ustar\0" or "ustar ")
  const magic = readAscii(bytes, 257, 6);
  if (magic.startsWith("ustar")) return true;

  // Fallback: verify tar header checksum on first 512-byte block
  const storedSum = parseOctal(readAscii(bytes, 148, 8));
  if (storedSum === 0) return false;
  let computed = 0;
  for (let i = 0; i < 512; i++) {
    computed += i >= 148 && i < 156 ? 32 : bytes[i];
  }
  return computed === storedSum;
}

function extractTar(bytes: Uint8Array): Map<string, Uint8Array> {
  const files = new Map<string, Uint8Array>();
  let offset = 0;
  let gnuLongName: string | null = null;

  while (offset + 512 <= bytes.length) {
    const header = bytes.subarray(offset, offset + 512);
    // Two consecutive zero blocks mark EOF; stop at first all-zero header block
    let allZero = true;
    for (let i = 0; i < 512; i++) {
      if (header[i] !== 0) {
        allZero = false;
        break;
      }
    }
    if (allZero) break;

    const rawName = readAscii(header, 0, 100);
    const size = parseOctal(readAscii(header, 124, 12));
    const typeFlag = header[156];
    const magic = readAscii(header, 257, 6);
    const prefix = magic.startsWith("ustar") ? readAscii(header, 345, 155) : "";

    const dataStart = offset + 512;
    const dataEnd = Math.min(bytes.length, dataStart + size);
    const paddedSize = Math.ceil(size / 512) * 512;
    offset = dataStart + paddedSize;

    // GNU LongLink filename record ('L' = 76)
    if (typeFlag === 76) {
      gnuLongName = readAscii(bytes, dataStart, size);
      continue;
    }

    // Ignore PAX extended headers ('x' = 120, 'g' = 103) and directories ('5' = 53)
    if (typeFlag === 120 || typeFlag === 103 || typeFlag === 53) {
      gnuLongName = null;
      continue;
    }

    const fullName = gnuLongName
      ? gnuLongName
      : prefix
      ? `${prefix}/${rawName}`
      : rawName;
    gnuLongName = null;

    // Accept regular files ('0' = 48 or '\0' = 0)
    if (typeFlag === 0 || typeFlag === 48) {
      const norm = normalizeArchivePath(fullName);
      if (!shouldSkipPath(norm)) {
        files.set(norm, bytes.slice(dataStart, dataEnd));
      }
    }
  }

  return files;
}

function isZipMagic(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07) &&
    (bytes[3] === 0x04 || bytes[3] === 0x06 || bytes[3] === 0x08)
  );
}

function isGzipMagic(bytes: Uint8Array): boolean {
  return bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

async function extractZip(bytes: Uint8Array): Promise<Map<string, Uint8Array>> {
  const files = new Map<string, Uint8Array>();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder("utf-8", { fatal: false });

  // Locate End of Central Directory (EOCD: 0x06054b50) searching backwards up to 65KB + 22 bytes
  const minEocdOffset = Math.max(0, bytes.length - 65557);
  let eocdOffset = -1;
  for (let i = bytes.length - 22; i >= minEocdOffset; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }

  if (eocdOffset === -1) {
    throw new Error("ZIP 文件结构损坏：未找到中央目录结束标记 (EOCD)");
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);

  let pos = cdOffset;
  for (let idx = 0; idx < totalEntries && pos + 46 <= bytes.length; idx++) {
    const sig = view.getUint32(pos, true);
    if (sig !== 0x02014b50) break;

    const method = view.getUint16(pos + 10, true);
    const compressedSize = view.getUint32(pos + 20, true);
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    const localHeaderOffset = view.getUint32(pos + 42, true);

    const rawName = decoder.decode(bytes.subarray(pos + 46, pos + 46 + nameLen));
    pos += 46 + nameLen + extraLen + commentLen;

    const norm = normalizeArchivePath(rawName);
    if (shouldSkipPath(norm)) continue;

    if (localHeaderOffset + 30 > bytes.length) continue;
    if (view.getUint32(localHeaderOffset, true) !== 0x04034b50) continue;

    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = Math.min(bytes.length, dataStart + compressedSize);
    const slice = bytes.subarray(dataStart, dataEnd);

    if (method === 0) {
      files.set(norm, slice.slice());
    } else if (method === 8) {
      const inflated = await decompressStreamBytes(slice, "deflate-raw");
      files.set(norm, inflated);
    }
    // Skip unsupported compression methods gracefully (e.g., encrypted/bzip2)
  }

  return files;
}

/**
 * Extracts a LaTeX source file or archive into a normalized Map<relativePath, bytes>.
 */
export async function extractArchiveFiles(
  fileName: string,
  bytes: Uint8Array
): Promise<Map<string, Uint8Array>> {
  const lower = fileName.toLowerCase();

  // Single uncompressed .tex file
  if (lower.endsWith(".tex")) {
    const out = new Map<string, Uint8Array>();
    out.set(normalizeArchivePath(fileName.split(/[\\/]/).pop() || fileName), bytes.slice());
    return out;
  }

  // ZIP archive (detect by extension or magic bytes)
  if (isZipMagic(bytes) || lower.endsWith(".zip")) {
    return extractZip(bytes);
  }

  // Gzip stream: could be .tar.gz / .tgz OR a single gzip-compressed .tex file (common on arXiv)
  if (isGzipMagic(bytes) || lower.endsWith(".tar.gz") || lower.endsWith(".tgz") || lower.endsWith(".gz")) {
    const inflated = await decompressStreamBytes(bytes, "gzip");
    if (looksLikeTar(inflated)) {
      return extractTar(inflated);
    }
    // Fallback: single gzipped .tex file
    const base = (fileName.split(/[\\/]/).pop() || "paper")
      .replace(/\.gz$/i, "");
    const texName = base.toLowerCase().endsWith(".tex") ? base : `${base}.tex`;
    const out = new Map<string, Uint8Array>();
    out.set(normalizeArchivePath(texName), inflated);
    return out;
  }

  // Raw uncompressed TAR archive
  if (lower.endsWith(".tar") || looksLikeTar(bytes)) {
    return extractTar(bytes);
  }

  throw new Error(`不支持的 LaTeX 文件或压缩包格式：${fileName}`);
}
