import { type Command, allCommands, isCommandEnabled } from './commands';
import { isModalOpen } from './dialog';

export interface Shortcut {
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  /** Normalized `KeyboardEvent.key`, lowercase. */
  key: string;
  /** Symbol and digit keys ignore Shift, since layouts differ on which need it. */
  symbol: boolean;
}

const KEY_ALIASES: Record<string, string> = {
  del: 'delete',
  esc: 'escape',
  '−': '-', // minus sign used for display
  space: ' ',
};

function normalizeKey(key: string): string {
  const lower = key.toLowerCase();
  return KEY_ALIASES[lower] ?? lower;
}

/** Parses display strings like "Ctrl+Shift+S", "Shift+U", "Del", "+" or ",". */
export function parseShortcut(text: string): Shortcut {
  const parts =
    text === '+'
      ? ['+']
      : text.endsWith('++')
        ? [...text.slice(0, -2).split('+'), '+']
        : text.split('+');
  const keyPart = parts.pop() ?? '';
  const mods = new Set(parts.map((p) => p.toLowerCase()));
  const key = normalizeKey(keyPart);
  return {
    ctrl: mods.has('ctrl'),
    alt: mods.has('alt'),
    shift: mods.has('shift'),
    key,
    symbol: key.length === 1 && !/[a-z]/.test(key),
  };
}

export function matchesShortcut(event: KeyboardEvent, shortcut: Shortcut): boolean {
  if ((event.ctrlKey || event.metaKey) !== shortcut.ctrl) return false;
  // AltGr reports Ctrl+Alt; since no shortcut uses Ctrl+Alt, AltGr text input never matches.
  if (event.altKey !== shortcut.alt) return false;
  if (!shortcut.symbol && event.shiftKey !== shortcut.shift) return false;
  return normalizeKey(event.key) === shortcut.key;
}

function isTextField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  if (target instanceof HTMLInputElement) {
    return !['button', 'checkbox', 'radio', 'range', 'color', 'submit', 'reset'].includes(
      target.type,
    );
  }
  return false;
}

function shortcutsOf(command: Command): Shortcut[] {
  return [command.shortcut, ...(command.altShortcuts ?? [])]
    .filter((s): s is string => s !== undefined)
    .map(parseShortcut);
}

/** Routes key presses to commands. Returns a function that uninstalls the handler. */
export function installShortcuts(target: Window = window): () => void {
  const bindings = allCommands().flatMap((command) =>
    shortcutsOf(command).map((shortcut) => ({ command, shortcut })),
  );

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.defaultPrevented || event.isComposing || isModalOpen()) return;
    const typing = isTextField(event.target);
    for (const { command, shortcut } of bindings) {
      if (!matchesShortcut(event, shortcut)) continue;
      if (typing && !command.global) return;
      if (isCommandEnabled(command)) {
        event.preventDefault();
        command.run?.();
      } else if (shortcut.ctrl) {
        // Keep the browser's own action (e.g. "save page") from firing for our shortcuts.
        event.preventDefault();
      }
      return;
    }
  };

  target.addEventListener('keydown', onKeyDown);
  return () => target.removeEventListener('keydown', onKeyDown);
}
