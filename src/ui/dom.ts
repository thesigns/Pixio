type Attrs = Record<string, string | number | boolean | undefined>;
type Child = Node | string | null | undefined | false;

/**
 * Minimal element factory: `h('button', { class: 'btn', disabled: true }, 'Save')`.
 * Boolean `true` sets an empty attribute, `false`/`undefined` omits it.
 */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (value === undefined || value === false) continue;
    el.setAttribute(name, value === true ? '' : String(value));
  }
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child);
  }
  return el;
}

/**
 * Splits a translated string on `{name}` placeholders and puts nodes in their
 * place (e.g. `<kbd>` elements), keeping the surrounding text.
 */
export function withNodes(text: string, nodes: Record<string, Node>): (Node | string)[] {
  return text.split(/(\{\w+\})/).map((part) => {
    const match = /^\{(\w+)\}$/.exec(part);
    return match && nodes[match[1]!] ? nodes[match[1]!]! : part;
  });
}
