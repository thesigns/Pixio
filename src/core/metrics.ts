import { type Font, type FontMetrics, type Glyph, LIMITS } from './font';

/** Advance width of a glyph in pixels. */
export function advanceWidth(metrics: FontMetrics, glyph: Glyph): number {
  if (metrics.mode === 'monospace') return metrics.monoAdvance;
  return Math.max(
    0,
    glyph.leftBearing + glyph.bitmap.width + metrics.letterSpacing + glyph.advanceAdjust,
  );
}

/** Horizontal pixel extent of the glyph bitmap relative to the origin: [left, right). */
export function glyphExtent(glyph: Glyph): { left: number; right: number } {
  return { left: glyph.leftBearing, right: glyph.leftBearing + glyph.bitmap.width };
}

/** In monospace mode: does the bitmap stick out of the [0, monoAdvance) cell? */
export function overflowsMonoCell(metrics: FontMetrics, glyph: Glyph): boolean {
  if (glyph.bitmap.width === 0) return false;
  const { left, right } = glyphExtent(glyph);
  return left < 0 || right > metrics.monoAdvance;
}

/**
 * Suggested monoAdvance when switching to monospace: the most common
 * proportional advance among glyphs (ties go to the wider one).
 */
export function suggestMonoAdvance(font: Font): number {
  const proportional: FontMetrics = { ...font.metrics, mode: 'proportional' };
  const counts = new Map<number, number>();
  for (const glyph of font.glyphs.values()) {
    if (glyph.bitmap.width === 0) continue;
    const advance = advanceWidth(proportional, glyph);
    counts.set(advance, (counts.get(advance) ?? 0) + 1);
  }
  let best = font.metrics.monoAdvance;
  let bestCount = 0;
  for (const [advance, count] of counts) {
    if (count > bestCount || (count === bestCount && advance > best)) {
      best = advance;
      bestCount = count;
    }
  }
  return Math.min(LIMITS.monoAdvanceMax, Math.max(LIMITS.monoAdvanceMin, best));
}

/** Vertical metrics suggested for a cell height (matches the defaults at 12 px). */
export function suggestMetrics(
  cellHeight: number,
): Pick<FontMetrics, 'baseline' | 'xHeight' | 'capHeight'> {
  const baseline = clampInt(Math.round(cellHeight * 0.25), 0, cellHeight - 1);
  const capHeight = clampInt(
    cellHeight - baseline - Math.max(1, Math.round(cellHeight * 0.15)),
    1,
    cellHeight - baseline,
  );
  const xHeight = clampInt(Math.round(capHeight * 0.72), 1, capHeight);
  return { baseline, xHeight, capHeight };
}

function clampInt(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
