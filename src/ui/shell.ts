import type { App } from '../app';
import { createGlyphCanvas } from '../editor/canvas';
import type { Editor } from '../editor/editor';
import { t, type MessageKey } from '../i18n';
import { APP_MENUS } from './appMenus';
import { getCommand, runCommand } from './commands';
import { h } from './dom';
import { createFontPanel } from './fontPanel';
import { createGlyphGrid } from './glyphGrid';
import { createGlyphPanel } from './glyphPanel';
import { createMenuBar } from './menubar';

/** Toolbar buttons: tool command id and icon. Labels and shortcuts come from the commands. */
const TOOLBAR: readonly { command: string; icon: string }[] = [
  { command: 'tool.pencil', icon: '✎' },
  { command: 'tool.eraser', icon: '⌫' },
  { command: 'tool.line', icon: '╱' },
  { command: 'tool.rectangle', icon: '▭' },
  { command: 'tool.rectangleFilled', icon: '■' },
  { command: 'tool.fill', icon: '◧' },
  { command: 'tool.selection', icon: '⬚' },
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

function toolbar(editor: Editor, disposers: (() => void)[]): HTMLElement {
  const bar = h('aside', { class: 'toolbar', 'aria-label': t('tool.toolbar') });
  const buttons = TOOLBAR.map(({ command: id, icon }) => {
    const command = getCommand(id);
    const button = h(
      'button',
      {
        class: 'tool',
        type: 'button',
        title: command.shortcut ? `${t(command.label)} (${command.shortcut})` : t(command.label),
        'aria-label': t(command.label),
      },
      icon,
    );
    button.addEventListener('click', () => runCommand(id));
    bar.append(button);
    return { button, command };
  });
  const update = (): void => {
    for (const { button, command } of buttons) {
      button.setAttribute('aria-pressed', String(command.isChecked?.() ?? false));
    }
  };
  update();
  disposers.push(editor.subscribe(update));
  return bar;
}

/**
 * Renders the application layout into `root`, replacing its content.
 * Returns a function that detaches the shell's subscriptions.
 */
export function renderShell(root: HTMLElement, app: App, editor: Editor): () => void {
  const disposers: (() => void)[] = [];
  root.replaceChildren(
    h(
      'div',
      { class: 'app' },
      topbar(app, disposers),
      createGlyphGrid(editor, disposers),
      toolbar(editor, disposers),
      createGlyphCanvas(editor, disposers),
      h(
        'div',
        { class: 'sidebar' },
        createGlyphPanel(editor, disposers),
        createFontPanel(editor, disposers),
      ),
      panel('panel.preview', 'preview', 'placeholder.preview'),
    ),
  );
  return () => disposers.forEach((dispose) => dispose());
}
