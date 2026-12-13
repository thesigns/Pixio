import { type Glyph, formatCodepoint, getGlyph, setGlyph } from '../core/font';
import { maxGlyphWidth, resizeGlyphColumns } from '../core/glyphOps';
import { isEmpty } from '../core/bitmap';
import { isWhitespace } from '../core/validate';
import { t } from '../i18n';
import { h, withNodes } from '../ui/dom';
import type { Editor } from './editor';
import { layoutContext } from './context';
import { renderEditor } from './render';
import { type Tool, type ToolPointer, createTools } from './tools';
import { screenToCell } from './viewport';

type Gesture =
  | { kind: 'tool'; pointerId: number; tool: Tool }
  | { kind: 'pan'; pointerId: number; startX: number; startY: number; panX: number; panY: number }
  | { kind: 'width'; pointerId: number; base: Glyph };

/** Pixels (CSS) around the bitmap's right edge that grab the width handle. */
const HANDLE_REACH = 5;
/** Accumulated wheel delta per zoom step (one mouse notch is ~100). */
const WHEEL_STEP = 40;

export function glyphLabel(codepoint: number): string {
  if (codepoint === 0x20) return '␣';
  if (isWhitespace(codepoint)) return '·';
  return String.fromCodePoint(codepoint);
}

function isTypingTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    target instanceof HTMLButtonElement ||
    (target instanceof HTMLElement && target.isContentEditable)
  );
}

/** The glyph editing canvas with its info overlay. */
export function createGlyphCanvas(editor: Editor, disposers: (() => void)[]): HTMLElement {
  const canvas = h('canvas', {
    class: 'editor-canvas',
    tabindex: 0,
    'aria-label': t('canvas.label'),
  });
  const info = h('div', { class: 'canvas-info' });
  const hint = createStartHint(editor, disposers);
  const area = h('main', { class: 'canvas-area' }, canvas, info, hint);
  const ctx = canvas.getContext('2d', { alpha: true })!;
  const tools = createTools();

  let dpr = window.devicePixelRatio || 1;
  let cursorCss: { x: number; y: number } | null = null;
  let gesture: Gesture | null = null;
  let spaceDown = false;
  let wheelAccumulator = 0;
  let frame = 0;

  const invalidate = (): void => {
    if (!frame) frame = requestAnimationFrame(draw);
  };

  function bitmapPoint(cssX: number, cssY: number): { x: number; y: number } | null {
    const glyph = editor.currentGlyph();
    if (!editor.viewport || !glyph) return null;
    const { gx, gy } = screenToCell(editor.viewport, dpr, cssX, cssY);
    return { x: gx - glyph.leftBearing, y: gy };
  }

  function localPoint(event: { clientX: number; clientY: number }): { x: number; y: number } {
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  function overHandle(css: { x: number; y: number }): boolean {
    const glyph = editor.currentGlyph();
    const vp = editor.viewport;
    if (!glyph || !vp) return false;
    const edge = vp.panX + (glyph.leftBearing + glyph.bitmap.width) * vp.zoom;
    const top = vp.panY;
    const bottom = vp.panY + editor.store.font.metrics.cellHeight * vp.zoom;
    return Math.abs(css.x - edge) <= HANDLE_REACH && css.y >= top && css.y <= bottom;
  }

  function toolPointer(event: PointerEvent, button: 0 | 2): ToolPointer | null {
    const css = localPoint(event);
    const p = bitmapPoint(css.x, css.y);
    return p ? { ...p, button, shift: event.shiftKey } : null;
  }

  function cursorStyle(): string {
    if (gesture?.kind === 'pan') return 'grabbing';
    if (spaceDown) return 'grab';
    if (gesture?.kind === 'width') return 'ew-resize';
    if (!gesture && cursorCss && overHandle(cursorCss)) return 'ew-resize';
    if (!cursorCss) return 'default';
    const p = bitmapPoint(cursorCss.x, cursorCss.y);
    return p ? tools[editor.tool].cursor(editor, p.x, p.y) : 'default';
  }

  function updateInfo(glyph: Glyph): void {
    const { cellHeight } = editor.store.font.metrics;
    const parts = [
      `${glyphLabel(glyph.codepoint)}  ${formatCodepoint(glyph.codepoint)}`,
      `${glyph.bitmap.width}×${cellHeight}`,
    ];
    const p = cursorCss && bitmapPoint(cursorCss.x, cursorCss.y);
    if (p && p.x >= 0 && p.y >= 0 && p.x < glyph.bitmap.width && p.y < cellHeight)
      parts.push(`${p.x}, ${p.y}`);
    if (editor.selection) parts.push(`⬚ ${editor.selection.width}×${editor.selection.height}`);
    info.textContent = parts.join('  ·  ');
  }

  function draw(): void {
    frame = 0;
    const glyph = editor.currentGlyph();
    if (!glyph) return;
    if (!editor.viewport) {
      if (editor.viewSize.width > 0) editor.fit(); // emits, which schedules another frame
      return;
    }
    const font = editor.store.font;
    const { view, viewport } = editor;
    // Visible pen range, for context glyphs drawn "to the edge".
    const visible = {
      minX: screenToCell(viewport, dpr, 0, 0).gx,
      maxX: screenToCell(viewport, dpr, canvas.width / dpr, 0).gx + 1,
    };
    const context = view.neighbors
      ? layoutContext(
          font,
          glyph,
          { source: view.contextSource, count: view.contextCount, text: view.contextText },
          visible,
        )
      : [];
    const hoverPoint =
      cursorCss && !spaceDown && !overHandle(cursorCss)
        ? bitmapPoint(cursorCss.x, cursorCss.y)
        : null;
    const showHover =
      hoverPoint &&
      editor.tool !== 'selection' &&
      gesture?.kind !== 'pan' &&
      hoverPoint.x >= 0 &&
      hoverPoint.y >= 0 &&
      hoverPoint.x < glyph.bitmap.width &&
      hoverPoint.y < font.metrics.cellHeight;
    renderEditor(ctx, {
      metrics: font.metrics,
      glyph,
      context,
      reference:
        editor.view.referenceGlyph === null
          ? undefined
          : getGlyph(font, editor.view.referenceGlyph),
      view: editor.view,
      viewport: editor.viewport,
      dpr,
      width: canvas.width,
      height: canvas.height,
      selection: editor.selection,
      hover: showHover ? hoverPoint : null,
      handle:
        gesture?.kind === 'width'
          ? 'active'
          : cursorCss && !gesture && overHandle(cursorCss)
            ? 'hover'
            : 'idle',
    });
    canvas.style.cursor = cursorStyle();
    updateInfo(glyph);
  }

  // --- Layout --------------------------------------------------------------

  const resizeObserver = new ResizeObserver(() => {
    const rect = area.getBoundingClientRect();
    dpr = window.devicePixelRatio || 1;
    editor.viewSize = { width: rect.width, height: rect.height };
    canvas.width = Math.max(1, Math.round(rect.width * dpr));
    canvas.height = Math.max(1, Math.round(rect.height * dpr));
    canvas.style.width = `${rect.width}px`;
    canvas.style.height = `${rect.height}px`;
    invalidate();
  });
  resizeObserver.observe(area);
  disposers.push(() => resizeObserver.disconnect());
  disposers.push(editor.subscribe(invalidate));
  disposers.push(() => cancelAnimationFrame(frame));

  // --- Pointer -------------------------------------------------------------

  canvas.addEventListener('contextmenu', (event) => event.preventDefault());

  canvas.addEventListener('pointerdown', (event) => {
    canvas.focus({ preventScroll: true });
    if (gesture) return;
    const css = localPoint(event);
    const vp = editor.viewport;
    if (!vp) return;

    if (event.button === 1 || (event.button === 0 && spaceDown)) {
      gesture = {
        kind: 'pan',
        pointerId: event.pointerId,
        startX: css.x,
        startY: css.y,
        panX: vp.panX,
        panY: vp.panY,
      };
    } else if (event.button === 0 && overHandle(css)) {
      const glyph = editor.currentGlyph();
      if (!glyph) return;
      gesture = { kind: 'width', pointerId: event.pointerId, base: glyph };
      editor.store.begin('glyph.width', editor.glyph);
    } else if (event.button === 0 || event.button === 2) {
      const p = toolPointer(event, event.button);
      if (!p) return;
      const tool = tools[editor.tool];
      gesture = { kind: 'tool', pointerId: event.pointerId, tool };
      tool.down(editor, p);
    } else {
      return;
    }
    event.preventDefault();
    canvas.setPointerCapture(event.pointerId);
    invalidate();
  });

  canvas.addEventListener('pointermove', (event) => {
    cursorCss = localPoint(event);
    if (gesture && event.pointerId === gesture.pointerId) {
      if (gesture.kind === 'pan') {
        const vp = editor.viewport;
        if (vp) {
          editor.setViewport({
            ...vp,
            panX: gesture.panX + Math.round(cursorCss.x - gesture.startX),
            panY: gesture.panY + Math.round(cursorCss.y - gesture.startY),
          });
        }
      } else if (gesture.kind === 'width') {
        const vp = editor.viewport;
        if (vp) {
          const base = gesture.base;
          const right = Math.round((cursorCss.x - vp.panX) / vp.zoom) - base.leftBearing;
          const width = Math.max(0, Math.min(maxGlyphWidth(base), right));
          const resized = resizeGlyphColumns(base, 'right', width - base.bitmap.width);
          editor.store.update((font) => setGlyph(font, resized));
        }
      } else {
        const button = (event.buttons & 2) !== 0 && (event.buttons & 1) === 0 ? 2 : 0;
        const p = toolPointer(event, button);
        if (p) gesture.tool.move(editor, p);
      }
    }
    invalidate();
  });

  const endGesture = (event: PointerEvent, cancelled: boolean): void => {
    if (!gesture || event.pointerId !== gesture.pointerId) return;
    const current = gesture;
    gesture = null;
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    if (current.kind === 'width') {
      if (cancelled) editor.store.cancel();
      else editor.store.commit();
    } else if (current.kind === 'tool') {
      if (cancelled) current.tool.cancel(editor);
      else {
        const p = toolPointer(event, event.button === 2 ? 2 : 0);
        if (p) current.tool.up(editor, p);
        else current.tool.cancel(editor);
      }
    }
    invalidate();
  };
  canvas.addEventListener('pointerup', (event) => endGesture(event, false));
  canvas.addEventListener('pointercancel', (event) => endGesture(event, true));
  canvas.addEventListener('pointerleave', () => {
    if (!gesture) {
      cursorCss = null;
      invalidate();
    }
  });

  canvas.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      wheelAccumulator += event.deltaY;
      if (Math.abs(wheelAccumulator) < WHEEL_STEP) return;
      const css = localPoint(event);
      editor.zoomBy(wheelAccumulator < 0 ? 1 : -1, css.x, css.y);
      wheelAccumulator = 0;
    },
    { passive: false },
  );

  // --- Keyboard: Space to pan, Escape to abort a gesture ---------------------

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && gesture) {
      event.preventDefault();
      event.stopPropagation();
      const pointerId = gesture.pointerId;
      endGesture(new PointerEvent('pointercancel', { pointerId }), true);
      return;
    }
    if (
      event.key === ' ' &&
      !event.repeat &&
      !isTypingTarget(event.target) &&
      !document.querySelector('dialog[open]')
    ) {
      event.preventDefault();
      spaceDown = true;
      invalidate();
    } else if (event.key === ' ' && spaceDown) {
      event.preventDefault(); // swallow auto-repeat so the page doesn't scroll
    }
  };
  const onKeyUp = (event: KeyboardEvent): void => {
    if (event.key === ' ' && spaceDown) {
      spaceDown = false;
      invalidate();
    }
  };
  const onBlur = (): void => {
    spaceDown = false;
    invalidate();
  };
  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('keyup', onKeyUp, true);
  window.addEventListener('blur', onBlur);
  disposers.push(() => {
    window.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('keyup', onKeyUp, true);
    window.removeEventListener('blur', onBlur);
  });

  return area;
}

/** First-run hint shown until any glyph has pixels. */
function createStartHint(editor: Editor, disposers: (() => void)[]): HTMLElement {
  const key = (text: string): HTMLElement => h('kbd', {}, text);
  // Placeholders are filled after translation, so `t` gets no parameters here.
  const line = (text: string, nodes: Record<string, Node>): HTMLElement =>
    h('span', {}, ...withNodes(text, nodes));
  const hint = h(
    'div',
    { class: 'canvas-hint', 'aria-live': 'polite' },
    h('strong', {}, t('hint.title')),
    line(t('hint.draw'), { pencil: key('B'), eraser: key('E'), line: key('L'), fill: key('G') }),
    line(t('hint.navigate'), { next: key('.'), prev: key(',') }),
    line(t('hint.help'), { key: key('F1') }),
  );
  let lastFont = editor.store.font;
  const update = (): void => {
    lastFont = editor.store.font;
    hint.hidden = [...lastFont.glyphs.values()].some((glyph) => !isEmpty(glyph.bitmap));
  };
  disposers.push(
    editor.store.subscribe(() => {
      if (editor.store.font !== lastFont) update();
    }),
  );
  update();
  return hint;
}
