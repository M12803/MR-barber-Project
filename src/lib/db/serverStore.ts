/**
 * The salon data lives in ONE JSON file on this machine, written by scripts\server.ps1
 * (default: %LOCALAPPDATA%\MRBarbers\mr-barbers-db.json). This module is the bridge to that file.
 *
 * The browser copy (localStorage) is only a crash journal and the offline fallback:
 * - every change is written to localStorage immediately, then sent to the server;
 * - if the app dies before the server got the write, the next start compares the two copies
 *   and pushes the newer one, so a change is never lost;
 * - if the server cannot be reached the writes stay queued and are retried.
 */

const API = '/api/db';
const RETRY_MS = 3000;

export type SyncState = 'server' | 'local' | 'offline';

class ServerStore {
  /** 'server' = data is on disk, 'local' = no data API (dev server), 'offline' = server not answering */
  public state: SyncState = 'local';
  public lastSavedAt = '';
  public lastError = '';
  /** Called when the file on disk holds a newer document than this window (two windows open). */
  public onAdopt: ((json: string) => void) | null = null;

  private pending: string | null = null;
  private inflight = false;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => this.pump());
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') this.pump();
      });
    }
  }

  /** Read the document on disk. Returns null when there is no data yet or no API at all. */
  public async load(): Promise<string | null> {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 4000);
      const res = await fetch(API, { cache: 'no-store', signal: ctrl.signal });
      clearTimeout(timer);
      if (res.status === 204) {
        this.state = 'server';
        return null;
      }
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const text = await res.text();
      this.state = 'server';
      return text.trim() ? text : null;
    } catch {
      // No data API (npm run dev, file://) or the server is not up: localStorage only.
      this.state = 'local';
      return null;
    }
  }

  /** Queue a save. The newest document always wins; nothing is dropped. */
  public save(json: string): void {
    if (this.state === 'local') return;
    this.pending = json;
    void this.pump();
  }

  private async pump(): Promise<void> {
    if (this.inflight || this.state === 'local') return;
    this.inflight = true;
    try {
      while (this.pending) {
        const body = this.pending;
        this.pending = null;
        try {
          const res = await fetch(API, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body,
          });
          if (res.status === 409) {
            // Another window wrote a newer document. Take it so nothing is overwritten.
            const text = await res.text();
            this.state = 'server';
            this.lastError = '';
            if (text.trim()) this.onAdopt?.(text);
            continue;
          }
          if (!res.ok) throw new Error('HTTP ' + res.status);
          const info = (await res.json().catch(() => ({}))) as { savedAt?: string };
          this.state = 'server';
          this.lastError = '';
          this.lastSavedAt = info.savedAt || new Date().toISOString();
          this.clearRetry();
        } catch (e) {
          this.state = 'offline';
          this.lastError = 'تعذر الوصول لملف البيانات على الجهاز.';
          if (this.pending === null) this.pending = body; // keep the newest document for the retry
          this.scheduleRetry();
          break;
        }
      }
    } finally {
      this.inflight = false;
    }
  }

  private scheduleRetry(): void {
    if (this.retryTimer !== null) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.pump();
    }, RETRY_MS);
  }

  private clearRetry(): void {
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }

  /** Push anything still queued right now (used before a reload or a destructive action). */
  public flush(): void {
    void this.pump();
  }
}

export const serverStore = new ServerStore();
