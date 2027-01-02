import * as pdfjsLib from "pdfjs-dist";
import { computeTrimmedPixelBounds } from "./canvasCrop";

const MIME_BY_EXT: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  svg: "image/svg+xml",
};

function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

async function renderPdfFigureToDataUrl(bytes: Uint8Array): Promise<string | null> {
  let doc: pdfjsLib.PDFDocumentProxy | null = null;
  try {
    doc = await pdfjsLib.getDocument({ data: bytes.slice() }).promise;
    const page = await doc.getPage(1);
    const viewport = page.getViewport({ scale: 2.0 });

    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) return null;

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({ canvasContext: ctx, viewport }).promise;

    // Trim surrounding white margins on full-page vector PDF figures (common on arXiv)
    try {
      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const trimmed = computeTrimmedPixelBounds(imgData.data, canvas.width, canvas.height, {
        padPx: 12,
        minWidthPx: 24,
        minHeightPx: 18,
      });
      if (trimmed) {
        const crop = document.createElement("canvas");
        crop.width = trimmed.w;
        crop.height = trimmed.h;
        const cCtx = crop.getContext("2d");
        if (cCtx) {
          cCtx.drawImage(
            canvas,
            trimmed.x,
            trimmed.y,
            trimmed.w,
            trimmed.h,
            0,
            0,
            trimmed.w,
            trimmed.h
          );
          return crop.toDataURL("image/png");
        }
      }
    } catch {
      // fall back to untrimmed canvas
    }

    return canvas.toDataURL("image/png");
  } catch {
    return null;
  } finally {
    if (doc) {
      await doc.destroy().catch(() => {});
    }
  }
}

/**
 * Resolves LaTeX figure asset keys (raster images, SVG, and vector PDFs) into PNG/image data URLs.
 */
export async function resolveLatexFigureAssets(
  files: Map<string, Uint8Array>,
  figureAssetRefs: Record<string, string[]>
): Promise<Record<string, string[]>> {
  const result: Record<string, string[]> = {};
  const cache = new Map<string, string | null>();

  for (const [blockId, assetPaths] of Object.entries(figureAssetRefs)) {
    const urls: string[] = [];
    for (const path of assetPaths) {
      if (cache.has(path)) {
        const cached = cache.get(path);
        if (cached) urls.push(cached);
        continue;
      }

      const bytes = files.get(path);
      if (!bytes) {
        cache.set(path, null);
        continue;
      }

      const ext = path.split(".").pop()?.toLowerCase() || "";
      let dataUrl: string | null = null;
      if (ext === "pdf") {
        dataUrl = await renderPdfFigureToDataUrl(bytes);
      } else if (MIME_BY_EXT[ext]) {
        dataUrl = `data:${MIME_BY_EXT[ext]};base64,${bytesToBase64(bytes)}`;
      }

      cache.set(path, dataUrl);
      if (dataUrl) urls.push(dataUrl);
    }

    if (urls.length > 0) {
      result[blockId] = urls;
    }
  }

  return result;
}
