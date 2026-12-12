import type { Bitmap } from '../core/bitmap';
import type { TextLayout } from '../core/textLayout';

export interface TextPalette {
  background: string;
  ink: string;
  /** Ink of `.notdef` boxes (missing characters). */
  missing: string;
  /** Alternating fills of advance boxes. */
  advances: readonly [string, string];
  /** Fill behind occurrences of the highlighted codepoint. */
  highlight: string;
}

export const DARK_PALETTE: TextPalette = {
  background: '#16171b',
  ink: '#e9e9ec',
  missing: '#c9705f',
  advances: ['rgb(255 255 255 / 5%)', 'rgb(255 255 255 / 10%)'],
  highlight: 'rgb(93 199 168 / 22%)',
};

/** Black on white, the clearest form for screenshots and agents. */
export const LIGHT_PALETTE: TextPalette = {
  background: '#ffffff',
  ink: '#000000',
  missing: '#d0392b',
  advances: ['rgb(0 0 0 / 6%)', 'rgb(0 0 0 / 13%)'],
  highlight: 'rgb(30 160 120 / 25%)',
};

export interface PaintOptions {
  /** Device pixels per font pixel (an integer). */
  cell: number;
  palette: TextPalette;
  margin?: number;
  showAdvances?: boolean;
  highlight?: number | null;
}

export interface PaintedText {
  /** Size in font pixels, margins included. */
  width: number;
  height: number;
  /** Font-pixel position of the pen origin of the first line. */
  originX: number;
  originY: number;
}

/** Size of a painted layout in font pixels and where its origin sits. */
export function measureLayout(layout: TextLayout, margin = 2): PaintedText {
  return {
    width: Math.max(1, layout.maxX - layout.minX) + 2 * margin,
    height: Math.max(1, layout.lines.length) * layout.lineHeight + 2 * margin,
    originX: margin - layout.minX,
    originY: margin,
  };
}

function fillBitmap(
  ctx: CanvasRenderingContext2D,
  bitmap: Bitmap,
  left: number,
  top: number,
  cell: number,
): void {
  const { width, height, data } = bitmap;
  for (let y = 0; y < height; y++) {
    // Merge runs of on-pixels into one rectangle each.
    let x = 0;
    while (x < width) {
      if (!data[y * width + x]) {
        x++;
        continue;
      }
      const start = x;
      while (x < width && data[y * width + x]) x++;
      ctx.fillRect((left + start) * cell, (top + y) * cell, (x - start) * cell, cell);
    }
  }
}

/** Resizes the canvas to fit the layout and paints it. Returns the painted geometry. */
export function paintLayout(
  canvas: HTMLCanvasElement,
  layout: TextLayout,
  options: PaintOptions,
): PaintedText {
  const { cell, palette } = options;
  const size = measureLayout(layout, options.margin);
  canvas.width = size.width * cell;
  canvas.height = size.height * cell;
  const ctx = canvas.getContext('2d');
  if (!ctx) return size;
  ctx.fillStyle = palette.background;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  layout.lines.forEach((line, lineIndex) => {
    const top = size.originY + lineIndex * layout.lineHeight;
    line.forEach((item, i) => {
      const left = size.originX + item.x;
      const boxWidth = Math.max(item.advance, 0);
      if (options.highlight !== undefined && options.highlight === item.codepoint && boxWidth > 0) {
        ctx.fillStyle = palette.highlight;
        ctx.fillRect(left * cell, top * cell, boxWidth * cell, layout.lineHeight * cell);
      } else if (options.showAdvances && boxWidth > 0) {
        ctx.fillStyle = palette.advances[i % 2]!;
        ctx.fillRect(left * cell, top * cell, boxWidth * cell, layout.lineHeight * cell);
      }
      ctx.fillStyle = item.glyph ? palette.ink : palette.missing;
      fillBitmap(ctx, item.bitmap, left + item.leftBearing, top, cell);
    });
  });
  return size;
}
