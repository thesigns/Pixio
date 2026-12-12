import type { PixioApi } from './api';

declare global {
  interface Window {
    /** Pixio automation API (docs/automation.md). */
    readonly pixio: PixioApi;
  }
}
