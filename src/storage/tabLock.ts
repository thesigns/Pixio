/**
 * Single-editor-tab guard. Only the tab holding the Web Lock may edit and autosave;
 * other tabs show an overlay with a "Use this tab" button. Taking over asks the
 * active tab (via BroadcastChannel) to flush its autosave and release the lock;
 * if it does not answer in time (e.g. a frozen tab), the lock is stolen.
 * Browsers without Web Locks simply treat every tab as active.
 */

export type TabState = 'active' | 'inactive';

const LOCK_NAME = 'pixio-session';
const CHANNEL_NAME = 'pixio-session';
const TAKEOVER_TIMEOUT_MS = 2000;

interface Message {
  type: 'release-request';
}

export interface TabLockHooks {
  /** Called on the active tab before it hands over the lock (e.g. flush autosave). */
  beforeRelease: () => Promise<void>;
  /** Called on a tab that has just taken over, before it becomes active (e.g. reload autosave). */
  afterAcquire: () => Promise<void>;
}

export class TabLock {
  private current: TabState = 'inactive';
  private releaseLock: (() => void) | null = null;
  private readonly channel: BroadcastChannel | null;
  private readonly listeners = new Set<(state: TabState) => void>();
  private hooks: TabLockHooks = { beforeRelease: async () => {}, afterAcquire: async () => {} };

  constructor() {
    this.channel =
      typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(CHANNEL_NAME);
    this.channel?.addEventListener('message', (event: MessageEvent<Message>) => {
      if (event.data?.type === 'release-request') void this.handOver();
    });
  }

  get state(): TabState {
    return this.current;
  }

  get supported(): boolean {
    return typeof navigator !== 'undefined' && 'locks' in navigator;
  }

  setHooks(hooks: TabLockHooks): void {
    this.hooks = hooks;
  }

  subscribe(listener: (state: TabState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Tries to become the active tab without waiting. */
  async tryAcquire(): Promise<TabState> {
    if (!this.supported) {
      this.set('active');
      return this.current;
    }
    if (await this.request({ ifAvailable: true })) this.set('active');
    return this.current;
  }

  /** Makes this tab the active one, asking the current active tab to hand over. */
  async takeOver(): Promise<void> {
    if (this.current === 'active') return;
    this.channel?.postMessage({ type: 'release-request' } satisfies Message);
    let acquired = await this.request({ signal: AbortSignal.timeout(TAKEOVER_TIMEOUT_MS) });
    if (!acquired) acquired = await this.request({ steal: true });
    if (!acquired) return;
    await this.hooks.afterAcquire();
    this.set('active');
  }

  private async handOver(): Promise<void> {
    if (this.current !== 'active' || !this.releaseLock) return;
    try {
      await this.hooks.beforeRelease();
    } finally {
      this.releaseLock?.();
      this.releaseLock = null;
      this.set('inactive');
    }
  }

  /** Resolves true once the lock is held (it stays held until released), false otherwise. */
  private request(options: LockOptions): Promise<boolean> {
    return new Promise((resolve) => {
      navigator.locks
        .request(LOCK_NAME, options, (lock) => {
          if (!lock) {
            resolve(false);
            return undefined;
          }
          resolve(true);
          return new Promise<void>((release) => {
            this.releaseLock = release;
          });
        })
        .catch(() => {
          // Waiting timed out, or the held lock was stolen by another tab.
          resolve(false);
          if (this.current === 'active' && this.releaseLock) {
            this.releaseLock = null;
            this.set('inactive');
          }
        });
    });
  }

  private set(state: TabState): void {
    if (state === this.current) return;
    this.current = state;
    for (const listener of this.listeners) listener(state);
  }
}
