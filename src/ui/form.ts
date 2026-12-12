import { h } from './dom';

/** Small helpers for labeled form controls used in panels and dialogs. */

let idCounter = 0;
const nextId = (): string => `f${++idCounter}`;

export interface NumberFieldOptions {
  label: string;
  value: number;
  min?: number;
  max?: number;
  hint?: string;
  disabled?: boolean;
  /** Called with the new integer value on change (Enter, blur or spinner). */
  onChange?: (value: number) => void;
}

export interface Field<T extends HTMLElement> {
  row: HTMLElement;
  input: T;
}

export function numberField(options: NumberFieldOptions): Field<HTMLInputElement> {
  const id = nextId();
  const input = h('input', {
    id,
    class: 'input input-number',
    type: 'number',
    step: 1,
    min: options.min,
    max: options.max,
    disabled: options.disabled,
  });
  input.value = String(options.value);
  if (options.onChange) {
    const onChange = options.onChange;
    input.addEventListener('change', () => {
      const value = Number.parseInt(input.value, 10);
      if (Number.isFinite(value)) onChange(value);
    });
  }
  const row = h(
    'div',
    { class: 'field' },
    h('label', { class: 'field-label', for: id }, options.label),
    input,
    options.hint ? h('span', { class: 'field-hint' }, options.hint) : null,
  );
  return { row, input };
}

export interface TextFieldOptions {
  label: string;
  value: string;
  placeholder?: string;
  wide?: boolean;
  onChange?: (value: string) => void;
}

export function textField(options: TextFieldOptions): Field<HTMLInputElement> {
  const id = nextId();
  const input = h('input', {
    id,
    class: 'input',
    type: 'text',
    placeholder: options.placeholder,
    spellcheck: false,
    autocomplete: 'off',
  });
  input.value = options.value;
  if (options.onChange) {
    const onChange = options.onChange;
    input.addEventListener('change', () => onChange(input.value));
  }
  const row = h(
    'div',
    { class: `field${options.wide ? ' field-wide' : ''}` },
    h('label', { class: 'field-label', for: id }, options.label),
    input,
  );
  return { row, input };
}

export interface SelectFieldOptions<V extends string> {
  label: string;
  value: V;
  options: readonly { value: V; label: string }[];
  onChange?: (value: V) => void;
}

export function selectField<V extends string>(
  options: SelectFieldOptions<V>,
): Field<HTMLSelectElement> {
  const id = nextId();
  const select = h('select', { id, class: 'input' });
  for (const option of options.options) {
    const el = h('option', { value: option.value }, option.label);
    el.selected = option.value === options.value;
    select.append(el);
  }
  if (options.onChange) {
    const onChange = options.onChange;
    select.addEventListener('change', () => onChange(select.value as V));
  }
  const row = h(
    'div',
    { class: 'field' },
    h('label', { class: 'field-label', for: id }, options.label),
    select,
  );
  return { row, input: select };
}

export function checkboxField(
  label: string,
  checked: boolean,
  hint?: string,
): Field<HTMLInputElement> {
  const id = nextId();
  const input = h('input', { id, type: 'checkbox', class: 'checkbox' });
  input.checked = checked;
  const row = h(
    'div',
    { class: 'field field-check' },
    input,
    h('label', { for: id }, label),
    hint ? h('span', { class: 'field-hint' }, hint) : null,
  );
  return { row, input };
}

/** Sets an input's value unless the user is currently editing it. */
export function syncInput(input: HTMLInputElement | HTMLSelectElement, value: string): void {
  if (document.activeElement !== input && input.value !== value) input.value = value;
}
