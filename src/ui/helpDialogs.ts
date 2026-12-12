import { version } from '../../package.json';
import { formatCodepoint } from '../core/font';
import { type Issue, validateFont } from '../core/validate';
import { glyphLabel } from '../editor/canvas';
import type { Editor } from '../editor/editor';
import { type MessageKey, t } from '../i18n';
import { APP_MENUS } from './appMenus';
import { type Command, allCommands } from './commands';
import { h } from './dom';

export const REPO_URL = 'https://github.com/thesigns/Pixio';
const API_DOCS_URL = `${REPO_URL}/blob/main/docs/automation.md`;

const link = (href: string, text: string): HTMLElement =>
  h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, text);
import { openDialog } from './dialog';

function infoDialog(title: string, body: HTMLElement, className = ''): void {
  void openDialog({
    title,
    body,
    className,
    buttons: [{ label: t('dialog.close'), value: 'close', kind: 'primary' }],
  }).result;
}

const shortcutsOf = (command: Command): string[] =>
  command.shortcut ? [command.shortcut, ...(command.altShortcuts ?? [])] : [];

/** All shortcuts, grouped by menu, plus canvas gestures. Generated from the command registry. */
export function shortcutsDialog(): void {
  const commands = allCommands();
  const inMenus = new Set<string>();
  const section = (title: string, rows: [string, string][]): HTMLElement[] =>
    rows.length === 0
      ? []
      : [
          h('h3', { class: 'form-section' }, title),
          h(
            'table',
            { class: 'shortcut-table' },
            ...rows.map(([label, keys]) =>
              h('tr', {}, h('td', {}, label), h('td', {}, h('kbd', {}, keys))),
            ),
          ),
        ];

  const sections = APP_MENUS.flatMap((menu) => {
    const rows: [string, string][] = [];
    for (const id of menu.items) {
      if (id === '-') continue;
      inMenus.add(id);
      const command = commands.find((c) => c.id === id);
      if (command?.shortcut) rows.push([t(command.label), shortcutsOf(command).join('  ·  ')]);
    }
    return section(t(menu.label), rows);
  });

  // Commands without a menu entry (arrow keys etc.), merged by label.
  const other = new Map<MessageKey, string[]>();
  for (const command of commands) {
    if (inMenus.has(command.id) || !command.shortcut) continue;
    other.set(command.label, [...(other.get(command.label) ?? []), ...shortcutsOf(command)]);
  }
  const canvasRows: [string, string][] = [
    ...[...other].map(([label, keys]): [string, string] => [t(label), keys.join('  ')]),
    [t('help.pan'), t('help.panKeys')],
    [t('help.zoom'), t('help.zoomKeys')],
    [t('help.snap'), 'Shift'],
    [t('help.tempEraser'), t('help.rightClick')],
  ];

  infoDialog(
    t('cmd.help.shortcuts'),
    h('div', { class: 'help-body' }, ...sections, ...section(t('help.canvas'), canvasRows)),
    'dialog-wide',
  );
}

export function apiDialog(): void {
  infoDialog(
    t('cmd.help.api'),
    h(
      'div',
      { class: 'help-body' },
      h('p', {}, t('help.api.intro')),
      h(
        'pre',
        { class: 'code' },
        "pixio.help()\npixio.setGlyph('A', { pixels: [/* rows of . and # */] })\nawait pixio.renderText('Hello')",
      ),
      h('p', {}, t('help.api.docs'), ' ', link(API_DOCS_URL, 'docs/automation.md')),
    ),
    'dialog-wide',
  );
}

export function aboutDialog(): void {
  infoDialog(
    t('cmd.help.about'),
    h(
      'div',
      { class: 'help-body' },
      h('p', {}, h('strong', {}, `Pixio ${version}`), ' — ', t('app.tagline')),
      h(
        'p',
        {},
        '© 2026 Jakub W. Adamczyk · ',
        link(`${REPO_URL}/blob/main/LICENSE`, t('help.license')),
      ),
      h('p', {}, link(REPO_URL, 'github.com/thesigns/Pixio')),
    ),
  );
}

/**
 * A list of validation issues. Glyph issues link to their glyph (`onOpen` runs
 * after selecting it); empty glyphs are collapsed into one line of characters.
 */
export function issueList(
  editor: Editor,
  issues: readonly Issue[],
  onOpen: () => void,
): HTMLElement {
  const glyphLink = (
    cp: number,
    text = `${glyphLabel(cp)} ${formatCodepoint(cp)}`,
  ): HTMLElement => {
    const link = h(
      'button',
      { class: 'link-btn', type: 'button', title: formatCodepoint(cp) },
      text,
    );
    link.addEventListener('click', () => {
      editor.selectGlyph(cp);
      onOpen();
    });
    return link;
  };
  const issueItem = (level: 'error' | 'warning', ...content: (Node | string)[]): HTMLElement =>
    h(
      'li',
      { class: `issue issue-${level}` },
      h('span', { class: 'issue-level' }, t(`validate.${level}`)),
      ...content,
    );

  const empty = issues.filter((i) => i.code === 'emptyGlyph').map((i) => i.glyph!);
  const items = issues
    .filter((i) => i.code !== 'emptyGlyph')
    .map((issue) => {
      const text = h('span', {}, t(`issue.${issue.code}` as MessageKey));
      return issue.glyph === undefined
        ? issueItem(issue.level, text)
        : issueItem(issue.level, glyphLink(issue.glyph), text);
    });
  if (empty.length > 0) {
    items.push(
      issueItem(
        'warning',
        h(
          'div',
          { class: 'issue-glyphs' },
          h('div', {}, t('validate.emptyGlyphs', { count: empty.length })),
          h('div', { class: 'issue-chips' }, ...empty.map((cp) => glyphLink(cp, glyphLabel(cp)))),
        ),
      ),
    );
  }
  return h('ul', { class: 'issue-list' }, ...items);
}

/** Lists validation issues; clicking a glyph issue opens that glyph. */
export function validateDialog(editor: Editor): void {
  const issues = validateFont(editor.store.font);
  let close = (): void => {};
  const errors = issues.filter((i) => i.level === 'error').length;
  const dialog = openDialog({
    title: t('cmd.font.validate'),
    body: h(
      'div',
      { class: 'help-body' },
      issues.length > 0
        ? h('p', {}, t('validate.summary', { errors, warnings: issues.length - errors }))
        : null,
      issues.length === 0
        ? h('p', { class: 'validate-ok' }, t('validate.ok'))
        : issueList(editor, issues, () => close()),
    ),
    className: 'dialog-wide',
    buttons: [{ label: t('dialog.close'), value: 'close', kind: 'primary' }],
  });
  close = () => dialog.close(null);
}
