/**
 * WOFF2 via Google's woff2 encoder compiled to WebAssembly (the `wawoff2`
 * package). It is large (~930 kB, the wasm is inlined), so it loads on first use.
 *
 * The package's Emscripten binding only exports its `Module` under Node; bundled
 * for the browser, its wrapper never sees the runtime start. So in the browser the
 * binding's source is evaluated with our own `Module` object, and under Node
 * (tests, CLI) the package is used as is.
 */
type Compress = (ttf: Uint8Array) => Promise<Uint8Array>;

interface EmscriptenModule {
  onRuntimeInitialized?: () => void;
  onAbort?: (reason: unknown) => void;
  compress?: (ttf: Uint8Array) => Uint8Array | false;
}

let encoder: Promise<Compress> | null = null;

async function loadInBrowser(): Promise<Compress> {
  const { default: source } = await import('wawoff2/build/compress_binding.js?raw');
  const module: EmscriptenModule = {};
  const ready = new Promise<void>((resolve, reject) => {
    module.onRuntimeInitialized = resolve;
    module.onAbort = (reason) =>
      reject(new Error(`WOFF2 encoder failed to start: ${String(reason)}`));
  });
  // The binding starts with `var Module = typeof Module !== 'undefined' ? Module : {}`.
  new Function('Module', source)(module);
  await ready;
  return async (ttf) => {
    const result = module.compress?.(ttf);
    if (!result) throw new Error('WOFF2 conversion failed');
    return result;
  };
}

async function loadInNode(): Promise<Compress> {
  // A variable specifier keeps this Node-only path out of the browser bundle.
  const specifier = 'wawoff2/compress.js';
  const module = (await import(/* @vite-ignore */ specifier)) as { default?: unknown };
  const compress = (module.default ?? module) as Compress;
  if (typeof compress !== 'function') throw new Error('WOFF2 encoder failed to load');
  return compress;
}

function loadEncoder(): Promise<Compress> {
  // `import.meta.env.SSR` is true in the CLI build, which drops the browser path.
  encoder ??= import.meta.env.SSR || typeof window === 'undefined' ? loadInNode() : loadInBrowser();
  // Allow a retry after a failed load (e.g. offline).
  encoder.catch(() => {
    encoder = null;
  });
  return encoder;
}

export async function buildWoff2(ttf: Uint8Array): Promise<Uint8Array> {
  const compress = await loadEncoder();
  return new Uint8Array(await compress(ttf));
}
