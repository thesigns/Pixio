import type { MessageKey } from '../i18n';

/**
 * A user-facing action. Menus, keyboard shortcuts and (later) the automation
 * API all go through commands, so behavior stays in one place.
 * A command without `run` is declared but not implemented yet: it shows up disabled.
 */
export interface Command {
  id: string;
  label: MessageKey;
  /** Display form of the shortcut, e.g. "Ctrl+Shift+S". */
  shortcut?: string;
  /** Extra shortcuts that also trigger the command (not shown in menus). */
  altShortcuts?: readonly string[];
  /** Also fires while typing in a text field (e.g. Ctrl+S). */
  global?: boolean;
  run?: () => void;
  isEnabled?: () => boolean;
  /** Present for toggle/radio items; the menu shows a check mark when it returns true. */
  isChecked?: () => boolean;
}

const registry = new Map<string, Command>();

export function registerCommands(commands: readonly Command[]): void {
  for (const command of commands) {
    if (registry.has(command.id)) throw new Error(`Duplicate command id: ${command.id}`);
    registry.set(command.id, command);
  }
}

export function allCommands(): Command[] {
  return [...registry.values()];
}

export function getCommand(id: string): Command {
  const command = registry.get(id);
  if (!command) throw new Error(`Unknown command: ${id}`);
  return command;
}

export function isCommandEnabled(command: Command): boolean {
  return command.run !== undefined && (command.isEnabled?.() ?? true);
}

export function runCommand(id: string): boolean {
  const command = getCommand(id);
  if (!isCommandEnabled(command)) return false;
  command.run?.();
  return true;
}
