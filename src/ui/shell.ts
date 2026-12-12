import type { App } from '../app';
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

/** Project name with an unsaved-changes marker; also keeps the tab title in sync. */
function projectLabel(app: App, disposers: (() => void)[]): HTMLElement {
  const name = h('span', { class: 'project-name' });
  const marker = h('span', { class: 'project-dirty', title: t('project.unsaved') }, '●');
  const label = h('div', { class: 'project' }, name, marker);
  const update = (): void => {
    const dirty = app.store.dirty;
    name.textContent = app.projectName;
    marker.hidden = !dirty;
    document.title = `${dirty ? '● ' : ''}${app.projectName} — ${t('app.name')}`;
  };
  update();
  disposers.push(app.store.subscribe((change) => change.reason !== 'preview' && update()));
  return label;
}

function topbar(app: App, disposers: (() => void)[]): HTMLElement {
  return h(
    'header',
    { class: 'topbar' },
    h('div', { class: 'brand' }, h('span', { class: 'brand-name' }, t('app.name'))),
    createMenuBar(APP_MENUS),
    h('div', { class: 'spacer' }),
    projectLabel(app, disposers),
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

/**
 * Renders the application layout into `root`, replacing its content.
 * Returns a function that detaches the shell's subscriptions.
 */
export function renderShell(root: HTMLElement, app: App): () => void {
  const disposers: (() => void)[] = [];
  root.replaceChildren(
    h(
      'div',
      { class: 'app' },
      topbar(app, disposers),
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
  return () => disposers.forEach((dispose) => dispose());
}
