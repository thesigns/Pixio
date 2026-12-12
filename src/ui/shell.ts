import { t, type MessageKey } from '../i18n';
import { APP_MENUS } from './appMenus';
import { h } from './dom';
import { createMenuBar } from './menubar';

interface ToolDef {
  id: string;
  label: MessageKey;
  key: string;
  icon: string;
}

const TOOLS: readonly ToolDef[] = [
  { id: 'pencil', label: 'tool.pencil', key: 'B', icon: '✎' },
  { id: 'eraser', label: 'tool.eraser', key: 'E', icon: '⌫' },
  { id: 'line', label: 'tool.line', key: 'L', icon: '╱' },
  { id: 'rectangle', label: 'tool.rectangle', key: 'U', icon: '▭' },
  { id: 'fill', label: 'tool.fill', key: 'G', icon: '◧' },
  { id: 'selection', label: 'tool.selection', key: 'M', icon: '⬚' },
];

function topbar(): HTMLElement {
  return h(
    'header',
    { class: 'topbar' },
    h('div', { class: 'brand' }, h('span', { class: 'brand-name' }, t('app.name'))),
    createMenuBar(APP_MENUS),
  );
}

function panel(title: MessageKey, className: string, placeholder: MessageKey): HTMLElement {
  return h(
    'section',
    { class: `panel ${className}`, 'aria-label': t(title) },
    h('header', { class: 'panel-title' }, t(title)),
    h('div', { class: 'panel-body' }, h('p', { class: 'placeholder' }, t(placeholder))),
  );
}

function toolbar(): HTMLElement {
  const bar = h('aside', { class: 'toolbar', 'aria-label': t('tool.toolbar') });
  for (const tool of TOOLS) {
    bar.append(
      h(
        'button',
        {
          class: 'tool',
          type: 'button',
          disabled: true,
          'data-tool': tool.id,
          title: `${t(tool.label)} (${tool.key})`,
          'aria-label': t(tool.label),
        },
        tool.icon,
      ),
    );
  }
  return bar;
}

function canvasArea(): HTMLElement {
  return h(
    'main',
    { class: 'canvas-area' },
    h('p', { class: 'placeholder' }, t('placeholder.canvas')),
  );
}

/** Renders the static application layout into `root`, replacing its content. */
export function renderShell(root: HTMLElement): void {
  root.replaceChildren(
    h(
      'div',
      { class: 'app' },
      topbar(),
      panel('panel.glyphs', 'glyphs', 'placeholder.glyphs'),
      toolbar(),
      canvasArea(),
      h(
        'div',
        { class: 'sidebar' },
        panel('panel.glyph', 'glyph-props', 'placeholder.properties'),
        panel('panel.font', 'font-props', 'placeholder.font'),
      ),
      panel('panel.preview', 'preview', 'placeholder.preview'),
    ),
  );
}
