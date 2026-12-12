import { type Bitmap, rectPoints, withPixels, createBitmap } from './bitmap';
import type { FontMetrics } from './font';

/** Width of the `.notdef` box in pixels. */
export function notdefWidth(metrics: FontMetrics): number {
  return Math.max(1, Math.round(metrics.cellHeight / 2));
}

/** Advance of the `.notdef` glyph, following the font's spacing like any other glyph. */
export function notdefAdvance(metrics: FontMetrics): number {
  return metrics.mode === 'monospace'
    ? metrics.monoAdvance
    : Math.max(0, notdefWidth(metrics) + metrics.letterSpacing);
}

/**
 * The `.notdef` glyph shown for missing characters: a hollow rectangle from the
 * baseline up to the cap height (or the ascent when the cap height is 0).
 */
export function notdefBitmap(metrics: FontMetrics): Bitmap {
  const width = notdefWidth(metrics);
  const { cellHeight, baseline } = metrics;
  const height = metrics.capHeight > 0 ? metrics.capHeight : cellHeight - baseline;
  const bottom = cellHeight - baseline - 1;
  const top = bottom - height + 1;
  return withPixels(
    createBitmap(width, cellHeight),
    rectPoints(0, top, width - 1, bottom, false),
    1,
  );
}
