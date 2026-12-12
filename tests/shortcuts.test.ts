import { describe, expect, it } from 'vitest';
import { matchesShortcut, parseShortcut } from '../src/ui/shortcuts';

const key = (k: string, mods: Partial<Record<'ctrl' | 'shift' | 'alt' | 'meta', boolean>> = {}) =>
  ({
    key: k,
    ctrlKey: mods.ctrl ?? false,
    shiftKey: mods.shift ?? false,
    altKey: mods.alt ?? false,
    metaKey: mods.meta ?? false,
  }) as KeyboardEvent;

describe('parseShortcut', () => {
  it('parses modifiers and keys', () => {
    expect(parseShortcut('Ctrl+Shift+S')).toEqual({
      ctrl: true,
      alt: false,
      shift: true,
      key: 's',
      symbol: false,
    });
    expect(parseShortcut('Del')).toMatchObject({ key: 'delete', symbol: false });
    expect(parseShortcut('+')).toMatchObject({ key: '+', symbol: true, ctrl: false });
    expect(parseShortcut('Ctrl++')).toMatchObject({ key: '+', ctrl: true });
    expect(parseShortcut('−')).toMatchObject({ key: '-', symbol: true });
    expect(parseShortcut(',')).toMatchObject({ key: ',', symbol: true });
  });
});

describe('matchesShortcut', () => {
  it('matches letters case-insensitively with exact Shift', () => {
    const save = parseShortcut('Ctrl+S');
    expect(matchesShortcut(key('s', { ctrl: true }), save)).toBe(true);
    expect(matchesShortcut(key('S', { ctrl: true, shift: true }), save)).toBe(false);
    expect(
      matchesShortcut(key('S', { ctrl: true, shift: true }), parseShortcut('Ctrl+Shift+S')),
    ).toBe(true);
  });

  it('treats Cmd as Ctrl', () => {
    expect(matchesShortcut(key('z', { meta: true }), parseShortcut('Ctrl+Z'))).toBe(true);
  });

  it('ignores AltGr text input (reported as Ctrl+Alt)', () => {
    // AltGr+S on a Polish layout types "ś".
    expect(matchesShortcut(key('ś', { ctrl: true, alt: true }), parseShortcut('Ctrl+S'))).toBe(
      false,
    );
    expect(matchesShortcut(key('s', { ctrl: true, alt: true }), parseShortcut('Ctrl+S'))).toBe(
      false,
    );
  });

  it('ignores Shift for symbol keys', () => {
    expect(matchesShortcut(key('+', { shift: true }), parseShortcut('+'))).toBe(true);
    expect(matchesShortcut(key('#', { shift: true }), parseShortcut('#'))).toBe(true);
  });

  it('requires plain keys to have no Ctrl', () => {
    expect(matchesShortcut(key('b'), parseShortcut('B'))).toBe(true);
    expect(matchesShortcut(key('b', { ctrl: true }), parseShortcut('B'))).toBe(false);
    expect(matchesShortcut(key('B', { shift: true }), parseShortcut('B'))).toBe(false);
  });
});
