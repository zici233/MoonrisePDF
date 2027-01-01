import type { NormalizedBBox } from "../types";

export interface PixelBounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface TrimOptions {
  /** Pixels with any RGB channel below this value (and alpha > 10) count as non-white ink */
  whiteThreshold?: number;
  /** Minimum trimmed width in pixels; smaller regions are rejected as noise */
  minWidthPx?: number;
  /** Minimum trimmed height in pixels; smaller regions are rejected as noise */
  minHeightPx?: number;
  /** Minimum sampled non-white pixel count */
  minInkPixels?: number;
  /** Minimum ratio of non-white sampled pixels within the trimmed bounding box */
  minInkRatio?: number;
  /** Padding expanded around the trimmed box in pixels */
  padPx?: number;
  /** Pixel sampling stride for fast scanning */
  step?: number;
}

/**
 * Pure pixel-level auto-trim & blank/noise rejection for RGBA buffers.
 * Scans non-white pixels with a configurable stride, computes the tight ink bounding box,
 * rejects empty or sparse noise regions, and expands by clamped padding.
 */
export function computeTrimmedPixelBounds(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  options: TrimOptions = {}
): PixelBounds | null {
  if (width <= 0 || height <= 0 || rgba.length < width * height * 4) {
    return null;
  }

  const whiteThreshold = options.whiteThreshold ?? 246;
  const minWidthPx = options.minWidthPx ?? 36;
  const minHeightPx = options.minHeightPx ?? 24;
  const minInkPixels = options.minInkPixels ?? 35;
  const minInkRatio = options.minInkRatio ?? 0.0025;
  const padPx = options.padPx ?? 8;
  const step = Math.max(1, Math.floor(options.step ?? 2));

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  let inkCount = 0;

  for (let y = 0; y < height; y += step) {
    const rowOffset = y * width * 4;
    for (let x = 0; x < width; x += step) {
      const idx = rowOffset + x * 4;
      const a = rgba[idx + 3];
      if (a <= 10) continue;
      const r = rgba[idx];
      const g = rgba[idx + 1];
      const b = rgba[idx + 2];
      if (r < whiteThreshold || g < whiteThreshold || b < whiteThreshold) {
        inkCount++;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY || inkCount < minInkPixels) {
    return null;
  }

  const trimmedW = maxX - minX + step;
  const trimmedH = maxY - minY + step;
  if (trimmedW < minWidthPx || trimmedH < minHeightPx) {
    return null;
  }

  const sampledCols = Math.ceil(trimmedW / step);
  const sampledRows = Math.ceil(trimmedH / step);
  const trimmedSampled = Math.max(1, sampledCols * sampledRows);
  if (inkCount / trimmedSampled < minInkRatio) {
    return null;
  }

  const x0 = Math.max(0, minX - padPx);
  const y0 = Math.max(0, minY - padPx);
  const x1 = Math.min(width, maxX + step + padPx);
  const y1 = Math.min(height, maxY + step + padPx);

  return {
    x: x0,
    y: y0,
    w: Math.max(1, x1 - x0),
    h: Math.max(1, y1 - y0),
  };
}

/**
 * Crops a normalized region from a rendered PDF <canvas>, trims surrounding whitespace,
 * rejects blank/noise boxes, and returns a PNG data URL (or null if empty/invalid).
 */
export function cropTrimmedRegionFromCanvas(
  canvas: HTMLCanvasElement,
  box: NormalizedBBox,
  dpr: number
): string | null {
  if (!canvas || canvas.width <= 0 || canvas.height <= 0) return null;

  const sx = Math.max(0, Math.floor(box.x * canvas.width));
  const sy = Math.max(0, Math.floor(box.y * canvas.height));
  const ex = Math.min(canvas.width, Math.ceil((box.x + box.w) * canvas.width));
  const ey = Math.min(canvas.height, Math.ceil((box.y + box.h) * canvas.height));
  const sw = ex - sx;
  const sh = ey - sy;

  if (sw < 24 || sh < 18) return null;

  try {
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    const imgData = ctx.getImageData(sx, sy, sw, sh);
    const trimmed = computeTrimmedPixelBounds(imgData.data, sw, sh, {
      padPx: Math.round(6 * dpr),
      minWidthPx: Math.round(32 * dpr),
      minHeightPx: Math.round(22 * dpr),
    });
    if (!trimmed) return null;

    const cropCanvas = document.createElement("canvas");
    cropCanvas.width = trimmed.w;
    cropCanvas.height = trimmed.h;
    const cropCtx = cropCanvas.getContext("2d");
    if (!cropCtx) return null;

    cropCtx.drawImage(
      canvas,
      sx + trimmed.x,
      sy + trimmed.y,
      trimmed.w,
      trimmed.h,
      0,
      0,
      trimmed.w,
      trimmed.h
    );
    return cropCanvas.toDataURL("image/png");
  } catch {
    return null;
  }
}
