import type { Bitmap } from '../core/bitmap';
import { type Glyph, getGlyph, sortedCodepoints } from '../core/font';
import { advanceWidth } from '../core/metrics';
import {
  CONTEXT_COUNTS,
  type ContextCount,
  type ContextSource,
  migrateContextText,
  normalizeContextText,
} from './context';
import type { DocumentStore } from '../core/store';
import { type Viewport, fitViewport, nextZoom, zoomAt } from './viewport';

export type ToolId =
  'pencil' | 'eraser' | 'line' | 'rectangle' | 'rectangleFilled' | 'fill' | 'selection';

export const TOOL_IDS: readonly ToolId[] = [
  'pencil',
  'eraser',
  'line',
  'rectangle',
  'rectangleFilled',
  'fill',
  'selection',
];

export type PreviewFont = 'sans' | 'serif' | 'mono';

export const PREVIEW_FONTS: readonly PreviewFont[] = ['sans', 'serif', 'mono'];

export interface ViewOptions {
  grid: boolean;
  guides: boolean;
  neighbors: boolean;
  /** Show the reference glyph (onion skin) under the edited one. */
  reference: boolean;
  referenceGlyph: number | null;
  /** 0..1 */
  referenceOpacity: number;
  /** The large character preview in the corner of the canvas. */
  charPreview: boolean;
  previewFont: PreviewFont;
  /** Where the context glyphs drawn beside the edited one come from (`neighbors` toggles them). */
  contextSource: ContextSource;
  contextCount: ContextCount;
  /** A space stands for the edited glyph. */
  contextText: string;
}

/**
 * Rectangular selection in bitmap coordinates of the current glyph. Once moved or
 * transformed, its pixels are "lifted" into `float`: `base` is the glyph bitmap
 * with the selected area cleared, and the document always shows `float.bitmap`
 * drawn over `base` at (x, y). Keeping `base` means pixels a selection passes
 * over are not destroyed.
 */
export interface Selection {
  x: number;
  y: number;
  width: number;
  height: number;
  float: { bitmap: Bitmap; base: Bitmap } | null;
}

export type Clipboard =
  | { kind: 'glyph'; bitmap: Bitmap; leftBearing: number; advanceAdjust: number }
  | { kind: 'region'; bitmap: Bitmap; x: number; y: number };

export const DEFAULT_VIEW: ViewOptions = {
  grid: true,
  guides: true,
  neighbors: true,
  reference: false,
  referenceGlyph: null,
  referenceOpacity: 0.35,
  charPreview: true,
  previewFont: 'sans',
  contextSource: 'codepoints',
  contextCount: 1,
  contextText: 'HH HH',
};

const STORAGE_KEY = 'pixio.editor';

interface PersistedState {
  glyph?: number;
  tool?: ToolId;
  view?: Partial<ViewOptions>;
  viewport?: Viewport;
}

/** History labels of edits made by selection operations; other edits drop the selection. */
export const SELECTION_LABEL_PREFIX = 'selection.';

/**
 * Editor UI state (not part of the document): current glyph, tool, view options,
 * viewport, selection and clipboard. Persisted to localStorage, except the
 * selection and clipboard.
 */
export class Editor {
  glyph: number;
  tool: ToolId = 'pencil';
  view: ViewOptions = { ...DEFAULT_VIEW };
  /** Null until the canvas fits the glyph on first layout. */
  viewport: Viewport | null = null;
  selection: Selection | null = null;
  clipboard: Clipboard | null = null;
  /** End of the last pencil stroke, for Shift+click lines. */
  lastPoint: { glyph: number; x: number; y: number } | null = null;
  /** Canvas size in CSS pixels, reported by the canvas component. */
  viewSize = { width: 0, height: 0 };

  private readonly listeners = new Set<() => void>();

  constructor(
    readonly store: DocumentStore,
    private readonly storage: Storage | null = safeLocalStorage(),
  ) {
    this.glyph = 0x41;
    this.restore();
    this.glyph = this.validGlyph(this.glyph);

    store.subscribe((change) => {
      if (change.reason === 'undo' || change.reason === 'redo') {
        this.selection = null;
        const target = change.entry?.glyph;
        if (target !== undefined && change.font.glyphs.has(target)) this.glyph = target;
      } else if (change.reason === 'load') {
        this.selection = null;
        this.lastPoint = null;
      } else if (
        change.reason === 'edit' &&
        !change.entry?.label.startsWith(SELECTION_LABEL_PREFIX)
      ) {
        this.selection = null;
      }
      this.glyph = this.validGlyph(this.glyph);
      if (this.view.referenceGlyph !== null && !change.font.glyphs.has(this.view.referenceGlyph)) {
        this.view = { ...this.view, referenceGlyph: null, reference: false };
      }
      this.emit();
    });
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Notifies listeners and persists. Call after changing state directly. */
  emit(): void {
    this.persist();
    for (const listener of this.listeners) listener();
  }

  currentGlyph(): Glyph | undefined {
    return getGlyph(this.store.font, this.glyph);
  }

  selectGlyph(codepoint: number): void {
    if (!this.store.font.glyphs.has(codepoint) || codepoint === this.glyph) return;
    if (this.store.inTransaction) this.store.commit();
    this.selection = null;
    this.glyph = codepoint;
    this.emit();
  }

  /** Previous (-1) or next (+1) glyph in codepoint order, wrapping around. */
  stepGlyph(direction: 1 | -1): void {
    const codepoints = sortedCodepoints(this.store.font);
    const index = codepoints.indexOf(this.glyph);
    const next = codepoints[(index + direction + codepoints.length) % codepoints.length];
    if (next !== undefined) this.selectGlyph(next);
  }

  setTool(tool: ToolId): void {
    if (tool === this.tool) return;
    if (tool !== 'selection') this.selection = null;
    this.tool = tool;
    this.emit();
  }

  setView(patch: Partial<ViewOptions>): void {
    this.view = { ...this.view, ...patch };
    this.emit();
  }

  setViewport(viewport: Viewport): void {
    this.viewport = viewport;
    this.emit();
  }

  /** Horizontal extent worth showing for the current glyph: origin, bitmap and advance. */
  glyphArea(): { left: number; right: number } {
    const glyph = this.currentGlyph();
    if (!glyph) return { left: 0, right: 1 };
    const advance = advanceWidth(this.store.font.metrics, glyph);
    return {
      left: Math.min(0, glyph.leftBearing),
      right: Math.max(advance, glyph.leftBearing + glyph.bitmap.width, 1),
    };
  }

  fit(): void {
    const { width, height } = this.viewSize;
    if (width === 0 || height === 0) {
      this.viewport = null; // fit on next layout
      this.emit();
      return;
    }
    const { left, right } = this.glyphArea();
    this.setViewport(fitViewport(width, height, left, right, this.store.font.metrics.cellHeight));
  }

  /** Zooms one level in or out around the view center (or a given CSS point). */
  zoomBy(direction: 1 | -1, cssX = this.viewSize.width / 2, cssY = this.viewSize.height / 2): void {
    if (!this.viewport) return;
    this.setViewport(zoomAt(this.viewport, nextZoom(this.viewport.zoom, direction), cssX, cssY));
  }

  private validGlyph(codepoint: number): number {
    const font = this.store.font;
    if (font.glyphs.has(codepoint)) return codepoint;
    const codepoints = sortedCodepoints(font);
    // Nearest existing codepoint; the space glyph guarantees the font is never empty.
    let best = codepoints[0] ?? 0x20;
    for (const cp of codepoints) {
      if (Math.abs(cp - codepoint) < Math.abs(best - codepoint)) best = cp;
    }
    return best;
  }

  private persist(): void {
    if (!this.storage) return;
    const state: PersistedState = {
      glyph: this.glyph,
      tool: this.tool,
      view: this.view,
      ...(this.viewport && { viewport: this.viewport }),
    };
    try {
      this.storage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Storage full or unavailable: editor state just won't persist.
    }
  }

  private restore(): void {
    let state: PersistedState;
    try {
      state = JSON.parse(this.storage?.getItem(STORAGE_KEY) ?? '{}') as PersistedState;
    } catch {
      return;
    }
    if (typeof state.glyph === 'number') this.glyph = state.glyph;
    if (state.tool && TOOL_IDS.includes(state.tool)) this.tool = state.tool;
    if (state.view && typeof state.view === 'object') {
      const view = { ...DEFAULT_VIEW };
      for (const key of Object.keys(DEFAULT_VIEW) as (keyof ViewOptions)[]) {
        const value = state.view[key];
        if (key === 'previewFont' && !PREVIEW_FONTS.includes(value as PreviewFont)) continue;
        if (key === 'contextSource' && value !== 'codepoints' && value !== 'text') continue;
        if (key === 'contextCount') {
          if (CONTEXT_COUNTS.includes(value as ContextCount))
            view.contextCount = value as ContextCount;
          continue;
        }
        if (key === 'contextText') {
          if (typeof value === 'string')
            view.contextText = normalizeContextText(migrateContextText(value));
          continue;
        }
        if (
          typeof value === typeof DEFAULT_VIEW[key] ||
          (key === 'referenceGlyph' && typeof value === 'number')
        ) {
          (view as Record<string, unknown>)[key] = value;
        }
      }
      this.view = view;
    }
    const vp = state.viewport;
    if (
      vp &&
      [vp.zoom, vp.panX, vp.panY].every((n) => typeof n === 'number' && Number.isFinite(n))
    ) {
      this.viewport = vp;
    }
  }
}

function safeLocalStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}
