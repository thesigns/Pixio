declare module 'opentype.js' {
  // Minimal typing for tests: opentype.js 2.x ships no type declarations.
  export function parse(buffer: ArrayBuffer): any;
}
