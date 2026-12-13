import type { Bitmap } from '../core/bitmap';
import type { FontMetrics, Glyph } from '../core/font';
import { advanceWidth } from '../core/metrics';
import type { Selection, ViewOptions } from './editor';
import { type DeviceView, GRID_MIN_ZOOM, type Viewport, toDevice } from './viewport';

export const COLORS = {
  advanceBand: 'rgba(255, 255, 255, 0.03)',
  paper: '#24262e',
  pixel: '#e8eaf0',
  neighborPixel: 'rgba(232, 234, 240, 0.25)',
  reference: '#7fd1b9',
  grid: 'rgba(255, 255, 255, 0.07)',
  baseline: 'rgba(127, 209, 185, 0.9)',
  xHeight: 'rgba(214, 170, 92, 0.75)',
  capHeight: 'rgba(122, 162, 247, 0.75)',
  cellEdge: 'rgba(255, 255, 255, 0.16)',
  origin: 'rgba(255, 255, 255, 0.3)',
  advance: 'rgba(127, 209, 185, 0.55)',
  handle: '#7fd1b9',
  handleIdle: 'rgba(127, 209, 185, 0.55)',
  hover: 'rgba(127, 209, 185, 0.9)',
  selectionDark: '#000000',
  selectionLight: '#ffffff',
} as const;

export interface RenderInput {
  metrics: FontMetrics;
  glyph: Glyph;
  prev: Glyph | undefined;
  next: Glyph | undefined;
  reference: Glyph | undefined;
  view: ViewOptions;
  viewport: Viewport;
  dpr: number;
  /** Canvas size in device pixels. */
  width: number;
  height: number;
  selection: Selection | null;
  /** Hovered pixel in bitmap coordinates, if it should be highlighted. */
  hover: { x: number; y: number } | null;
  handle: 'idle' | 'hover' | 'active';
}

function drawBitmap(
  ctx: CanvasRenderingContext2D,
  d: DeviceView,
  bitmap: Bitmap,
  originColumn: number,
  color: string,
): void {
  ctx.fillStyle = color;
  const { width, height, data } = bitmap;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[y * width + x]) {
        ctx.fillRect(
          d.originX + (originColumn + x) * d.cell,
          d.originY + y * d.cell,
          d.cell,
          d.cell,
        );
      }
    }
  }
}

function hLine(
  ctx: CanvasRenderingContext2D,
  y: number,
  width: number,
  color: string,
  thickness = 1,
): void {
  ctx.fillStyle = color;
  ctx.fillRect(0, y - Math.floor(thickness / 2), width, thickness);
}

function vLine(
  ctx: CanvasRenderingContext2D,
  x: number,
  y0: number,
  y1: number,
  color: string,
): void {
  ctx.fillStyle = color;
  ctx.fillRect(x, y0, 1, y1 - y0);
}

/** 1-device-pixel rectangle outline, drawn inside the given box. */
function strokeBox(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
): void {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, 1);
  ctx.fillRect(x, y + h - 1, w, 1);
  ctx.fillRect(x, y, 1, h);
  ctx.fillRect(x + w - 1, y, 1, h);
}

export function renderEditor(ctx: CanvasRenderingContext2D, input: RenderInput): void {
  const { metrics, glyph, view, width, height } = input;
  const d = toDevice(input.viewport, input.dpr);
  const cellH = metrics.cellHeight;
  const top = d.originY;
  const bottom = d.originY + cellH * d.cell;
  const lb = glyph.leftBearing;
  const bw = glyph.bitmap.width;
  const advance = advanceWidth(metrics, glyph);
  const col = (gx: number): number => d.originX + gx * d.cell;
  const row = (gy: number): number => d.originY + gy * d.cell;

  ctx.clearRect(0, 0, width, height);

  // Advance band: where the glyph sits in a line of text.
  ctx.fillStyle = COLORS.advanceBand;
  ctx.fillRect(col(0), top, advance * d.cell, cellH * d.cell);

  if (view.neighbors) {
    if (input.prev) {
      const origin = -advanceWidth(metrics, input.prev);
      drawBitmap(ctx, d, input.prev.bitmap, origin + input.prev.leftBearing, COLORS.neighborPixel);
    }
    if (input.next) {
      drawBitmap(ctx, d, input.next.bitmap, advance + input.next.leftBearing, COLORS.neighborPixel);
    }
  }

  // Drawable area of the current glyph.
  ctx.fillStyle = COLORS.paper;
  ctx.fillRect(col(lb), top, bw * d.cell, cellH * d.cell);

  drawBitmap(ctx, d, glyph.bitmap, lb, COLORS.pixel);

  // On top of the glyph, so its opaque pixels do not hide the reference.
  if (view.reference && input.reference && input.reference.codepoint !== glyph.codepoint) {
    ctx.globalAlpha = view.referenceOpacity;
    drawBitmap(ctx, d, input.reference.bitmap, input.reference.leftBearing, COLORS.reference);
    ctx.globalAlpha = 1;
  }

  if (view.grid && input.viewport.zoom >= GRID_MIN_ZOOM && bw > 0) {
    ctx.fillStyle = COLORS.grid;
    for (let x = 1; x < bw; x++) ctx.fillRect(col(lb + x), top, 1, cellH * d.cell);
    for (let y = 1; y < cellH; y++) ctx.fillRect(col(lb), row(y), bw * d.cell, 1);
  }

  if (view.guides) {
    const thick = Math.max(1, Math.round(input.dpr));
    hLine(ctx, top, width, COLORS.cellEdge);
    hLine(ctx, bottom, width, COLORS.cellEdge);
    hLine(ctx, row(cellH - metrics.baseline - metrics.capHeight), width, COLORS.capHeight);
    hLine(ctx, row(cellH - metrics.baseline - metrics.xHeight), width, COLORS.xHeight);
    hLine(ctx, row(cellH - metrics.baseline), width, COLORS.baseline, thick);
    const extend = d.cell; // vertical guides reach a little beyond the cell
    vLine(ctx, col(0), top - extend, bottom + extend, COLORS.origin);
    vLine(ctx, col(advance), top - extend, bottom + extend, COLORS.advance);
  }

  // Bitmap right edge with a drag handle for the glyph width.
  {
    const x = col(lb + bw);
    const grip = Math.max(3, Math.round(3 * input.dpr));
    const gripH = Math.min(cellH * d.cell, Math.max(24 * input.dpr, 2 * d.cell));
    const color = input.handle === 'idle' ? COLORS.handleIdle : COLORS.handle;
    vLine(ctx, x, top, bottom, color);
    ctx.fillStyle = color;
    ctx.fillRect(
      x - Math.floor(grip / 2),
      Math.round((top + bottom - gripH) / 2),
      grip,
      Math.round(gripH),
    );
  }

  if (input.selection) {
    const s = input.selection;
    const x = col(lb + s.x);
    const y = row(s.y);
    const w = s.width * d.cell;
    const h = s.height * d.cell;
    strokeBox(ctx, x - 1, y - 1, w + 2, h + 2, COLORS.selectionDark);
    ctx.save();
    ctx.strokeStyle = COLORS.selectionLight;
    ctx.lineWidth = 1;
    ctx.setLineDash([4 * input.dpr, 4 * input.dpr]);
    ctx.strokeRect(x - 0.5, y - 0.5, w + 1, h + 1);
    ctx.restore();
  }

  if (input.hover) {
    strokeBox(ctx, col(lb + input.hover.x), row(input.hover.y), d.cell, d.cell, COLORS.hover);
  }
}
