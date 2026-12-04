import { dbStorage } from '../lib/db/storage';
import { AuditEntry, User } from '../types';
import { requireAdmin } from '../lib/permissions';
import { generateId } from '../lib/utils';

/**
 * Automatic rolling snapshots, stored OUTSIDE the main localStorage key (in IndexedDB, with an
 * in-memory fallback when IndexedDB is not available) so a bad write to the main key cannot wipe them.
 */
export interface Snapshot {
  id: string;
  at: string; // ISO
  reason: 'auto' | 'pre-reset' | 'pre-restore' | 'manual';
  size: number;
  json: string;
}
export type SnapshotMeta = Omit<Snapshot, 'json'>;

interface SnapStore {
  all(): Promise<Snapshot[]>;
  put(s: Snapshot): Promise<void>;
  remove(id: string): Promise<void>;
}

// ---- retention (pure, tested) ----
export const KEEP_NEWEST = 40;
export const KEEP_DAYS = 14;
export const KEEP_SPECIAL = 10;
export const MAX_TOTAL_BYTES = 40 * 1024 * 1024;

/** Which snapshot ids to delete: keep newest 40, newest of each of the last 14 days, newest 10 special (reset/restore/manual). */
export function idsToDelete(metas: SnapshotMeta[], now = Date.now()): string[] {
  const sorted = [...metas].sort((a, b) => b.at.localeCompare(a.at));
  const keep = new Set<string>();
  sorted.slice(0, KEEP_NEWEST).forEach(m => keep.add(m.id));
  const days = new Set<string>();
  for (const m of sorted) {
    const day = m.at.slice(0, 10);
    if (now - new Date(m.at).getTime() <= KEEP_DAYS * 86400000 && !days.has(day)) {
      days.add(day);
      keep.add(m.id);
    }
  }
  sorted.filter(m => m.reason !== 'auto').slice(0, KEEP_SPECIAL).forEach(m => keep.add(m.id));
  const del = sorted.filter(m => !keep.has(m.id)).map(m => m.id);
  // hard size cap: drop oldest first, but never the newest 5
  let total = sorted.filter(m => !del.includes(m.id)).reduce((s, m) => s + m.size, 0);
  const rest = [...sorted].reverse().filter(m => !del.includes(m.id));
  for (const m of rest) {
    if (total <= MAX_TOTAL_BYTES) break;
    if (sorted.findIndex(x => x.id === m.id) < 5) continue;
    del.push(m.id);
    total -= m.size;
  }
  return del;
}

// ---- stores ----
class MemoryStore implements SnapStore {
  private rows = new Map<string, Snapshot>();
  async all() { return [...this.rows.values()]; }
  async put(s: Snapshot) { this.rows.set(s.id, s); }
  async remove(id: string) { this.rows.delete(id); }
}

class IdbStore implements SnapStore {
  private dbp: Promise<IDBDatabase> | null = null;
  private open(): Promise<IDBDatabase> {
    if (!this.dbp) {
      this.dbp = new Promise((resolve, reject) => {
        const req = indexedDB.open('mr-barbers-backups', 1);
        req.onupgradeneeded = () => req.result.createObjectStore('snaps', { keyPath: 'id' });
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }
    return this.dbp;
  }
  private async tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const r = fn(db.transaction('snaps', mode).objectStore('snaps'));
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  }
  all() { return this.tx<Snapshot[]>('readonly', s => s.getAll() as IDBRequest<Snapshot[]>); }
  async put(s: Snapshot) { await this.tx('readwrite', st => st.put(s)); }
  async remove(id: string) { await this.tx('readwrite', st => st.delete(id)); }
}

let store: SnapStore = typeof indexedDB !== 'undefined' ? new IdbStore() : new MemoryStore();
/** Tests can swap the store. */
export function _setStoreForTests(s: SnapStore | null): void {
  store = s ?? new MemoryStore();
}
export const _MemoryStore = MemoryStore;

const LAST_EXPORT_KEY = 'MR_BARBERS_LAST_EXPORT_AT';
let debounce: ReturnType<typeof setTimeout> | null = null;
let lastJson = '';
let latestPending: string | null = null;

/** Whether the automatic snapshots are really being written (shown on the Safety screen and as a banner). */
export const snapshotStatus = { ok: true, error: '', lastOkAt: '' };

async function saveSnapshot(json: string, reason: Snapshot['reason']): Promise<void> {
  try {
    await saveSnapshotRaw(json, reason);
    snapshotStatus.ok = true;
    snapshotStatus.error = '';
    snapshotStatus.lastOkAt = new Date().toISOString();
  } catch (e) {
    snapshotStatus.ok = false;
    snapshotStatus.error = 'تعذر حفظ النسخ التلقائية (قاعدة IndexedDB غير متاحة أو ممتلئة). حمّل نسخة ملف الآن.';
    throw e;
  }
}

async function saveSnapshotRaw(json: string, reason: Snapshot['reason']): Promise<void> {
  if (reason === 'auto' && json === lastJson) return; // nothing changed
  const snap: Snapshot = { id: generateId('snap'), at: new Date().toISOString(), reason, size: json.length, json };
  await store.put(snap);
  lastJson = json;
  const metas = (await store.all()).map(({ json: _j, ...m }) => m);
  for (const id of idsToDelete(metas)) await store.remove(id);
}

export const backupService = {
  /** Start automatic snapshots: a few seconds after any change, and before any reset/restore. */
  start(debounceMs = 3000): void {
    dbStorage.snapshotHook = (reason, json) => {
      // never snapshot the placeholder state shown while the real data is unreadable
      if (dbStorage.wasCorrupt) return;
      if (reason !== 'auto') {
        // destructive action about to happen: save the current state right now
        void saveSnapshot(json, reason).catch(e => console.error('snapshot failed', e));
        return;
      }
      latestPending = json;
      if (debounce) clearTimeout(debounce);
      debounce = setTimeout(() => {
        const j = latestPending;
        latestPending = null;
        if (j) void saveSnapshot(j, 'auto').catch(e => console.error('snapshot failed', e));
      }, debounceMs);
    };
    // closing the tab must not lose the last few seconds of changes: write the pending snapshot right away
    if (typeof window !== 'undefined') {
      const flush = () => {
        if (debounce) clearTimeout(debounce);
        const j = latestPending;
        latestPending = null;
        if (j && !dbStorage.wasCorrupt) void saveSnapshot(j, 'auto').catch(() => undefined);
      };
      window.addEventListener('pagehide', flush);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') flush();
      });
    }
    // one snapshot of the starting state, and ask the browser not to evict our storage
    if (!dbStorage.wasCorrupt) void saveSnapshot(JSON.stringify(dbStorage.getDb()), 'auto').catch(() => undefined);
    try {
      void navigator.storage?.persist?.();
    } catch {
      /* not supported */
    }
  },

  async list(): Promise<SnapshotMeta[]> {
    return (await store.all()).map(({ json: _j, ...m }) => m).sort((a, b) => b.at.localeCompare(a.at));
  },

  async manualSnapshot(actor: Pick<User, 'role'> | null | undefined): Promise<void> {
    requireAdmin(actor);
    await saveSnapshot(JSON.stringify(dbStorage.getDb()), 'manual');
  },

  /** Restore a snapshot through the validated restore path. The current state is snapshotted first. */
  async restore(actor: (Pick<User, 'role'> & Partial<Pick<User, 'id' | 'displayName'>>) | null | undefined, id: string): Promise<{ success: boolean; message: string }> {
    requireAdmin(actor);
    const snap = (await store.all()).find(s => s.id === id);
    if (!snap) return { success: false, message: 'النسخة غير موجودة' };
    return dbStorage.restoreBackup(snap.json, actor);
  },

  /** Restore from a downloaded file (admin only, same validated path). */
  restoreFromFile(actor: Pick<User, 'role'> | null | undefined, content: string): { success: boolean; message: string } {
    requireAdmin(actor);
    return dbStorage.restoreBackup(content, actor);
  },

  /** At startup, when the main key was unreadable: restore the newest snapshot that validates. */
  async recoverIfCorrupt(): Promise<{ recovered: boolean; message: string }> {
    if (!dbStorage.wasCorrupt && !dbStorage.startedFresh) return { recovered: false, message: '' };
    const fresh = !dbStorage.wasCorrupt;
    const snaps = (await store.all()).sort((a, b) => b.at.localeCompare(a.at));
    if (fresh) {
      // No saved data at all: if earlier snapshots hold real work, bring back the newest valid one.
      dbStorage.startedFresh = false;
      for (const s of snaps) {
        let parsed: any;
        try { parsed = JSON.parse(s.json); } catch { continue; }
        const hasWork = (parsed.operations?.length || 0) + (parsed.advances?.length || 0) + (parsed.expenses?.length || 0) + (parsed.stockMovements?.length || 0) > 0 || (parsed.employees?.length || 0) > 4;
        if (!hasWork) continue;
        const res = dbStorage.restoreBackup(s.json, 'SYSTEM');
        if (res.success) return { recovered: true, message: `لم تُوجد بيانات محفوظة على الجهاز، وتمت استعادة آخر نسخة تلقائية (${s.at}).` };
      }
      return { recovered: false, message: '' };
    }
    for (const s of snaps) {
      const res = dbStorage.restoreBackup(s.json, 'SYSTEM');
      if (res.success) {
        dbStorage.wasCorrupt = false;
        return { recovered: true, message: `تم اكتشاف تلف في بيانات الجهاز واستعادة آخر نسخة سليمة (${s.at}).` };
      }
    }
    return { recovered: false, message: 'بيانات الجهاز تالفة ولا توجد نسخة تلقائية سليمة. استخدم ملف نسخة احتياطية محفوظ.' };
  },

  /** Download a copy as a file (an off-device copy). Records the time so the reminder can stop nagging. */
  downloadFile(actor: Pick<User, 'role'> | null | undefined): void {
    requireAdmin(actor);
    const blob = new Blob([dbStorage.exportBackup()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mr-barbers-backup-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    try {
      localStorage.setItem(LAST_EXPORT_KEY, new Date().toISOString());
    } catch {
      /* ignore */
    }
  },

  lastDownloadAt(): string | null {
    try {
      return localStorage.getItem(LAST_EXPORT_KEY);
    } catch {
      return null;
    }
  },

  /** True when no file copy was downloaded in the last 24 hours. */
  needsFileCopy(now = Date.now()): boolean {
    const t = this.lastDownloadAt();
    return !t || now - new Date(t).getTime() > 24 * 3600 * 1000;
  },
};
