/**
 * Canvas viewport math. The view is described in CSS pixels (zoom = CSS px per
 * glyph pixel, pan = screen position of the glyph origin's top-left corner) but
 * drawing happens in device pixels, with every edge snapped to whole device
 * pixels so the grid stays crisp at fractional devicePixelRatio (e.g. 125%).
 */

export interface Viewport {
  /** CSS pixels per glyph pixel. */
  zoom: number;
  /** CSS-pixel position of the glyph origin (x = 0, top of the cell). */
  panX: number;
  panY: number;
}

export const ZOOM_LEVELS: readonly number[] = [
  2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 24, 32, 40, 48, 64,
];
export const MIN_ZOOM = ZOOM_LEVELS[0]!;
export const MAX_ZOOM = ZOOM_LEVELS[ZOOM_LEVELS.length - 1]!;
/** The pixel grid is drawn from this zoom up. */
export const GRID_MIN_ZOOM = 6;

/** Device-pixel geometry derived from a viewport. */
export interface DeviceView {
  /** Device pixels per glyph pixel (integer ≥ 1). */
  cell: number;
  /** Device-pixel position of the glyph origin. */
  originX: number;
  originY: number;
}

export function toDevice(viewport: Viewport, dpr: number): DeviceView {
  return {
    cell: Math.max(1, Math.round(viewport.zoom * dpr)),
    originX: Math.round(viewport.panX * dpr),
    originY: Math.round(viewport.panY * dpr),
  };
}

/** Glyph-space cell (column relative to the origin, row from the top) under a CSS point. */
export function screenToCell(
  viewport: Viewport,
  dpr: number,
  cssX: number,
  cssY: number,
): { gx: number; gy: number } {
  const d = toDevice(viewport, dpr);
  return {
    gx: Math.floor((cssX * dpr - d.originX) / d.cell),
    gy: Math.floor((cssY * dpr - d.originY) / d.cell),
  };
}

export function nextZoom(zoom: number, direction: 1 | -1): number {
  if (direction > 0) return ZOOM_LEVELS.find((z) => z > zoom) ?? MAX_ZOOM;
  return [...ZOOM_LEVELS].reverse().find((z) => z < zoom) ?? MIN_ZOOM;
}

/** Changes zoom while keeping the glyph point under (cssX, cssY) in place. */
export function zoomAt(viewport: Viewport, zoom: number, cssX: number, cssY: number): Viewport {
  const z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
  const gx = (cssX - viewport.panX) / viewport.zoom;
  const gy = (cssY - viewport.panY) / viewport.zoom;
  return { zoom: z, panX: Math.round(cssX - gx * z), panY: Math.round(cssY - gy * z) };
}

/**
 * Viewport that shows the glyph area [left, right) × [0, cellHeight) centered,
 * as large as possible within the given share of the view, on a zoom level.
 */
export function fitViewport(
  viewWidth: number,
  viewHeight: number,
  left: number,
  right: number,
  cellHeight: number,
  share = 0.7,
): Viewport {
  const width = Math.max(1, right - left);
  const ideal = Math.min((viewWidth * share) / width, (viewHeight * share) / cellHeight);
  const zoom = [...ZOOM_LEVELS].reverse().find((z) => z <= ideal) ?? MIN_ZOOM;
  return {
    zoom,
    panX: Math.round(viewWidth / 2 - ((left + right) / 2) * zoom),
    panY: Math.round(viewHeight / 2 - (cellHeight / 2) * zoom),
  };
}
