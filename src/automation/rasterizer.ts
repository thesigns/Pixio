import { type Font, formatCodepoint, sortedGlyphs } from '../core/font';
import { advanceWidth } from '../core/metrics';
import { layoutText } from '../core/textLayout';
import { LIGHT_PALETTE, paintLayout } from '../ui/textPainter';
import type { Rasterizer } from './api';

const LABEL_FONT = '11px system-ui, sans-serif';
const LABEL_HEIGHT = 16;
const PAD = 6;

function printable(codepoint: number): string {
  return /\p{White_Space}|\p{Cc}/u.test(String.fromCodePoint(codepoint))
    ? '␣'
    : String.fromCodePoint(codepoint);
}

/** Renders text and glyph sheets to PNG data URLs with an offscreen canvas. */
export const canvasRasterizer: Rasterizer = {
  async text(font, text, { scale, showAdvances }) {
    const canvas = document.createElement('canvas');
    paintLayout(canvas, layoutText(font, text), {
      cell: scale,
      palette: LIGHT_PALETTE,
      showAdvances,
    });
    return canvas.toDataURL('image/png');
  },

  async sheet(font: Font, { scale, columns }) {
    const glyphs = sortedGlyphs(font);
    const { cellHeight, baseline } = font.metrics;
    const left = Math.max(0, ...glyphs.map((g) => -g.leftBearing));
    const right = Math.max(
      1,
      ...glyphs.map((g) => Math.max(g.leftBearing + g.bitmap.width, advanceWidth(font.metrics, g))),
    );
    const cellW = Math.max(64, (left + right) * scale + 2 * PAD);
    const cellH = LABEL_HEIGHT + cellHeight * scale + 2 * PAD;
    const cols = Math.min(columns, Math.max(1, glyphs.length));
    const rows = Math.max(1, Math.ceil(glyphs.length / cols));

    const canvas = document.createElement('canvas');
    canvas.width = cols * cellW + 1;
    canvas.height = rows * cellH + 1;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D is not available');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.font = LABEL_FONT;
    ctx.textBaseline = 'top';

    glyphs.forEach((glyph, i) => {
      const cx = (i % cols) * cellW;
      const cy = Math.floor(i / cols) * cellH;
      ctx.strokeStyle = '#d9d9d9';
      ctx.strokeRect(cx + 0.5, cy + 0.5, cellW, cellH);
      ctx.fillStyle = '#555555';
      ctx.fillText(
        `${printable(glyph.codepoint)}  ${formatCodepoint(glyph.codepoint)}`,
        cx + PAD,
        cy + 4,
      );

      const ox = cx + PAD + left * scale; // pen origin
      const oy = cy + LABEL_HEIGHT + PAD;
      // Advance box and baseline
      ctx.fillStyle = 'rgb(0 0 0 / 6%)';
      ctx.fillRect(ox, oy, advanceWidth(font.metrics, glyph) * scale, cellHeight * scale);
      ctx.fillStyle = 'rgb(30 120 220 / 45%)';
      ctx.fillRect(cx + 1, oy + (cellHeight - baseline) * scale, cellW - 1, 1);
      // Pixels
      ctx.fillStyle = '#000000';
      const { width, height, data } = glyph.bitmap;
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          if (data[y * width + x])
            ctx.fillRect(ox + (glyph.leftBearing + x) * scale, oy + y * scale, scale, scale);
        }
      }
    });
    return canvas.toDataURL('image/png');
  },
};
