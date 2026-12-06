import { DatabaseSchema } from '../../types';
import { INITIAL_DATABASE } from './mockData';
import { requireAdmin, isValidRole, RoleActor } from '../permissions';
import { generateId } from '../utils';
import { serverStore } from './serverStore';

type ResetActor = (RoleActor & { id?: string; displayName?: string }) | null | undefined;

const DB_STORAGE_KEY = 'MR_BARBERS_SIMPLE_DB_V3';
const CORRUPT_KEY = 'MR_BARBERS_CORRUPT_BACKUP';

export class StorageEngine {
  private static instance: StorageEngine;
  private memoryDb: DatabaseSchema | null = null;
  private listeners: Array<(db: DatabaseSchema) => void> = [];

  private constructor() {
    // Nothing is loaded here: hydrate() reads the data file first and decides which copy wins.
    // If hydrate() never runs (no browser), getDb() falls back to init().
  }

  public static getInstance(): StorageEngine {
    if (!StorageEngine.instance) {
      StorageEngine.instance = new StorageEngine();
    }
    return StorageEngine.instance;
  }

  /**
   * Load the data file from this machine before the first screen is drawn.
   * The file on disk is the source of truth; the browser copy is a crash journal and the offline fallback.
   */
  public async hydrate(): Promise<void> {
    if (typeof window === 'undefined') return;
    const serverJson = await serverStore.load();
    serverStore.onAdopt = json => this.adoptServerDoc(json);

    const local = this.parseUsable(this.readLocalRaw());
    const server = this.parseUsable(serverJson);
    const serverIsSeed = server ? this.looksLikeSeed(server) : false;
    const localIsReal = local ? !this.looksLikeSeed(local) : false;
    // A freshly seeded file must never win over the shop's real data that is still in this browser
    // from the previous version (the migration case: same browser, the file was just created).
    const serverWins =
      !!server && (server.rev || 0) >= (local ? local.rev || 0 : 0) && !(serverIsSeed && localIsReal);

    if (serverWins) {
      this.memoryDb = server as DatabaseSchema;
      this.wasCorrupt = false;
      this.startedFresh = false;
      this.startedWithSeed = serverIsSeed;
      try {
        localStorage.setItem(DB_STORAGE_KEY, serverJson as string);
      } catch {
        /* ignore */
      }
    } else if (local) {
      // No file yet (first run of this version) or the browser holds a write the file never received.
      this.memoryDb = local;
      this.wasCorrupt = false;
      this.startedFresh = false;
      this.migratedFromBrowser = !this.looksLikeSeed(local);
      // We are overriding whatever the file holds: make sure the file accepts this write.
      if (server && (local.rev || 0) <= (server.rev || 0)) local.rev = server.rev || 0;
      this.persist();
    } else if (serverStore.state === 'local') {
      // No data API at all (npm run dev, file://): keep the browser-only behaviour.
      this.init();
      return;
    } else {
      // Very first run on this machine: default data, and say so loudly so nobody starts trading on it.
      this.memoryDb = JSON.parse(JSON.stringify(INITIAL_DATABASE));
      this.markSeeded();
      this.startedWithSeed = true;
      this.persist();
    }
    this.setupTabSync();
    this.notifyListeners();
  }

  /** Another window wrote a newer document to the file: show it instead of overwriting it. */
  private adoptServerDoc(json: string): void {
    const parsed = this.parseUsable(json);
    if (!parsed) return;
    this.memoryDb = parsed;
    this.otherTabOpen = true;
    try {
      localStorage.setItem(DB_STORAGE_KEY, json);
    } catch {
      /* ignore */
    }
    this.notifyListeners(json);
  }

  private readLocalRaw(): string | null {
    try {
      return localStorage.getItem(DB_STORAGE_KEY);
    } catch {
      return null;
    }
  }

  /** Parse a stored document and fill what an older one lacks; null when it is not usable data. */
  private parseUsable(raw: string | null | undefined): DatabaseSchema | null {
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw);
      if (!this.normalize(parsed)) return null;
      if (!Array.isArray(parsed.users)) return null;
      if (!parsed.users.some((u: any) => u && u.role === 'ADMIN' && u.isActive !== false)) return null;
      return parsed as DatabaseSchema;
    } catch {
      return null;
    }
  }

  /** True when this document is the default first-run data, with no shop activity in it yet. */
  private looksLikeSeed(db: DatabaseSchema): boolean {
    // Only a document this version created itself as a first-run install is a seed, and only while
    // it holds nothing more than the default data. Anything written by the previous version has no
    // seededAt, so the shop's real data always beats a freshly created file.
    if (!(db as any).seededAt) return false;
    const seed = INITIAL_DATABASE as any;
    const notMore = (a: any, b: any) => (Array.isArray(a) ? a.length : 0) <= (Array.isArray(b) ? b.length : 0);
    const lists = ['invoices', 'products', 'advances', 'expenses', 'stockMovements', 'operations', 'employees', 'users', 'trash'];
    for (const key of lists) {
      if (!notMore((db as any)[key], seed[key])) return false;
    }
    return true;
  }

  /** Mark a document as the first-run default data. */
  private markSeeded(): void {
    if (this.memoryDb) (this.memoryDb as any).seededAt = new Date().toISOString();
  }

  /** True when the app started on default data and found no shop data anywhere (says so on screen). */
  public startedWithSeed = false;
  /** True when this start moved the shop's data from the browser copy into the file on the machine. */
  public migratedFromBrowser = false;

  /** Bump the revision, then serialize: the file and the browser copy carry the same number. */
  private nextRev(): string {
    const db = this.memoryDb!;
    db.rev = (typeof db.rev === 'number' ? db.rev : 0) + 1;
    db.savedAt = new Date().toISOString();
    return JSON.stringify(db);
  }

  /** A replacement document keeps the revision of the data it replaces, so it is never rejected as older. */
  private keepRev(prev: number): void {
    if (!this.memoryDb) return;
    this.memoryDb.rev = Math.max(prev || 0, this.memoryDb.rev || 0);
  }

  private init(): void {
    if (typeof window === 'undefined') {
      this.memoryDb = JSON.parse(JSON.stringify(INITIAL_DATABASE));
      return;
    }

    try {
      const stored = localStorage.getItem(DB_STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored) as DatabaseSchema;
        // usable = readable lists AND at least one active admin to log in with (a hollow key is treated as damaged)
        if (this.normalize(parsed) && Array.isArray((parsed as any).users) && (parsed as any).users.some((u: any) => u && u.role === 'ADMIN' && u.isActive !== false)) {
          this.memoryDb = parsed;
          this.setupTabSync();
          return;
        }
      }
      if (stored === null) this.startedFresh = true;
      // Stored value exists but is not a usable database: keep the raw text, do NOT overwrite it.
      if (stored) this.quarantineCorrupt(stored);
    } catch (e) {
      console.error('Stored DB unreadable:', e);
      try {
        const raw = localStorage.getItem(DB_STORAGE_KEY);
        if (raw) this.quarantineCorrupt(raw);
      } catch {
        /* ignore */
      }
    }

    // Default init — fresh data with correct credentials and shiftLogs
    this.memoryDb = JSON.parse(JSON.stringify(INITIAL_DATABASE));
    this.markSeeded();
    if (!this.wasCorrupt) this.persist();
    this.setupTabSync();
  }

  /** Fill missing collections (older data); false when this is not a usable database. */
  private normalize(parsed: any): parsed is DatabaseSchema {
    if (!parsed || !Array.isArray(parsed.employees) || !Array.isArray(parsed.operations)) return false;
    if (!Array.isArray(parsed.shiftLogs)) parsed.shiftLogs = [];
    if (!Array.isArray(parsed.expenses)) parsed.expenses = JSON.parse(JSON.stringify(INITIAL_DATABASE.expenses || []));
    if (!Array.isArray(parsed.products)) parsed.products = [];
    if (!Array.isArray(parsed.stockMovements)) parsed.stockMovements = [];
    if (!Array.isArray(parsed.trash)) parsed.trash = [];
    if (!Array.isArray(parsed.auditLog)) parsed.auditLog = [];
    if (!Array.isArray(parsed.invoices)) parsed.invoices = [];
    stripLegacyDiscount(parsed.invoices);
    // Employee settlements (closed months) arrived later: older data simply has none.
    // Safe to run on every load: an existing list is never touched, only created once.
    if (!Array.isArray(parsed.settlements)) parsed.settlements = [];
    if (!Array.isArray(parsed.advances)) parsed.advances = [];
    if (!Array.isArray(parsed.services)) parsed.services = JSON.parse(JSON.stringify(INITIAL_DATABASE.services));
    return true;
  }

  /** True once another browser tab of the app was seen: two tabs must not silently overwrite each other. */
  public otherTabOpen = false;
  private tabSyncStarted = false;

  private setupTabSync(): void {
    if (typeof window === 'undefined' || this.tabSyncStarted) return;
    this.tabSyncStarted = true;
    // Another tab saved: take its data (so our next save cannot wipe it) and tell the screen.
    window.addEventListener('storage', ev => {
      if (ev.key !== DB_STORAGE_KEY || !ev.newValue) return;
      try {
        const parsed = JSON.parse(ev.newValue);
        if (this.normalize(parsed)) {
          this.memoryDb = parsed;
          this.otherTabOpen = true;
          this.notifyListeners(ev.newValue);
        }
      } catch {
        /* ignore an unreadable write from the other tab */
      }
    });
    try {
      const ch = new BroadcastChannel('mr-barbers-tabs');
      ch.onmessage = e => {
        if (e.data === 'hello') {
          this.otherTabOpen = true;
          ch.postMessage('here');
        } else if (e.data === 'here') {
          this.otherTabOpen = true;
        }
      };
      ch.postMessage('hello');
    } catch {
      /* BroadcastChannel not available: the storage event still protects the data */
    }
  }

  /** True when there was no saved data at all at startup (first run, or the saved data went missing). */
  public startedFresh = false;

  /** True when the main key was unreadable at startup (the raw text was kept in CORRUPT_KEY). */
  public wasCorrupt = false;

  private quarantineCorrupt(raw: string): void {
    this.wasCorrupt = true;
    try {
      localStorage.setItem(CORRUPT_KEY, raw);
    } catch {
      /* ignore */
    }
  }

  /** Called after every write and before destructive actions; the backup service sets it. */
  public snapshotHook: ((reason: 'auto' | 'pre-reset' | 'pre-restore', json: string) => void) | null = null;

  public getDb(): DatabaseSchema {
    if (!this.memoryDb) {
      this.init();
    }
    return this.memoryDb!;
  }

  public updateDb(updater: (draft: DatabaseSchema) => void): DatabaseSchema {
    if (!this.memoryDb) {
      this.init();
    }
    updater(this.memoryDb!);
    this.prune(this.memoryDb!);
    // Serialize ONCE and share it with the save, the snapshot and the screen refresh.
    const json = this.nextRev();
    this.persist(json);
    this.notifyListeners(json);
    this.snapshotHook?.('auto', json);
    return this.memoryDb!;
  }

  /** Keeps trash/audit from growing forever: only entries older than 180 days, and only past a generous count. */
  private prune(db: DatabaseSchema): void {
    const cutoff = Date.now() - 180 * 24 * 3600 * 1000;
    if (db.trash && db.trash.length > 1000) {
      db.trash = db.trash.filter((t, i) => i < 1000 || new Date(t.voidedAt).getTime() > cutoff);
    }
    if (db.auditLog && db.auditLog.length > 5000) {
      db.auditLog = db.auditLog.filter((a, i) => i < 5000 || new Date(a.at).getTime() > cutoff);
    }
  }

  /** True when the last attempt to save to the device failed (storage full, blocked or the data is locked). */
  public saveFailed = false;
  public saveError = '';

  private persist(json?: string): void {
    if (typeof window === 'undefined' || !this.memoryDb) return;
    if (this.wasCorrupt) {
      // Never overwrite the unreadable copy before the admin chose how to recover.
      this.saveFailed = true;
      this.saveError = 'بيانات الجهاز تالفة ولم تُستعد بعد؛ لا يتم الحفظ حتى تختار طريقة الاستعادة.';
      return;
    }
    const payload = json ?? this.nextRev();
    let localOk = true;
    try {
      localStorage.setItem(DB_STORAGE_KEY, payload);
    } catch (e) {
      console.error('Failed to persist database to localStorage:', e);
      localOk = false;
    }
    // The real store: the JSON file on this machine (no-op when there is no data API).
    serverStore.save(payload);
    const onDisk = serverStore.state !== 'local';
    this.saveFailed = !localOk && !onDisk;
    this.saveError = this.saveFailed
      ? 'تعذر حفظ البيانات على الجهاز (المساحة ممتلئة أو التخزين محظور). التغييرات الأخيرة غير محفوظة.'
      : '';
  }

  public subscribe(listener: (db: DatabaseSchema) => void): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter(l => l !== listener);
    };
  }

  private notifyListeners(json?: string): void {
    if (!this.memoryDb) return;
    const snapshot = JSON.parse(json ?? JSON.stringify(this.memoryDb));
    this.listeners.forEach(l => l(snapshot));
  }

  public exportBackup(): string {
    const db = this.getDb();
    return JSON.stringify({
      ...db,
      exportedAt: new Date().toISOString(),
    }, null, 2);
  }

  /**
   * Validate a backup file and fill defaults for anything an older backup lacks.
   * Returns an Arabic error message when the file cannot be trusted; never touches the live data.
   */
  private validateBackup(parsed: any): { db?: DatabaseSchema; error?: string } {
    const bad = (m: string) => ({ error: `ملف النسخة الاحتياطية غير صالح: ${m}` });
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return bad('الملف ليس نسخة احتياطية');
    if (!parsed.version) return bad('رقم الإصدار مفقود');

    // Collections that must exist as lists in any real backup
    for (const key of ['users', 'employees', 'operations'] as const) {
      if (!Array.isArray(parsed[key])) return bad(`القائمة (${key}) مفقودة`);
    }
    // Optional lists (added in later versions): default to empty when missing, reject if wrong type
    const optional = ['services', 'advances', 'shiftLogs', 'expenses', 'products', 'stockMovements', 'settlements'] as const;
    for (const key of optional) {
      if (parsed[key] !== undefined && !Array.isArray(parsed[key])) return bad(`القائمة (${key}) تالفة`);
    }
    // Each row must at least be an object with an id
    for (const key of ['users', 'employees', 'operations', ...optional] as const) {
      const list = parsed[key] as unknown[] | undefined;
      if (list && list.some(r => !r || typeof r !== 'object' || (key !== 'shiftLogs' && !(r as any).id))) {
        return bad(`بيانات تالفة في (${key})`);
      }
    }
    if (parsed.users.some((u: any) => typeof u.pinCode !== 'string' || !u.pinCode.trim() || typeof u.displayName !== 'string' || !u.displayName.trim() || typeof u.username !== 'string' || !u.username.trim())) {
      return bad('يوجد مستخدم بدون اسم أو بدون رمز دخول');
    }
    if (parsed.users.some((u: any) => !isValidRole(u.role))) return bad('يوجد مستخدم بدور غير معروف');
    if (!parsed.users.some((u: any) => u.role === 'ADMIN' && u.isActive !== false)) {
      return bad('لا يوجد حساب أدمن مفعل، لن يمكنك الدخول بعد الاستعادة');
    }
    if (parsed.operations.some((o: any) => !Number.isFinite(Number(o.amount)))) return bad('مبلغ غير صحيح في العمليات');
    if ((parsed.products || []).some((p: any) => !Number.isFinite(Number(p.stock)) || Number(p.stock) < 0)) {
      return bad('كمية مخزون غير صحيحة');
    }

    const defaults = JSON.parse(JSON.stringify(INITIAL_DATABASE)) as DatabaseSchema;
    const db = { ...parsed } as DatabaseSchema;
    db.settings = { ...defaults.settings, ...(parsed.settings && typeof parsed.settings === 'object' ? parsed.settings : {}) };
    db.services = Array.isArray(parsed.services) ? parsed.services : defaults.services;
    db.advances = parsed.advances || [];
    db.shiftLogs = parsed.shiftLogs || [];
    db.expenses = parsed.expenses || [];
    db.products = parsed.products || [];
    db.stockMovements = parsed.stockMovements || [];
    db.trash = Array.isArray(parsed.trash) ? parsed.trash : [];
    db.auditLog = Array.isArray(parsed.auditLog) ? parsed.auditLog : [];
    db.invoices = Array.isArray(parsed.invoices) ? parsed.invoices : [];
    db.settlements = Array.isArray(parsed.settlements) ? parsed.settlements : [];
    stripLegacyDiscount(db.invoices || []);
    delete (db as any).exportedAt;
    return { db };
  }

  /** `'SYSTEM'` is only for the automatic recovery of unreadable data at startup. */
  public restoreBackup(jsonString: string, actor: ResetActor | 'SYSTEM'): { success: boolean; message: string } {
    if (actor !== 'SYSTEM') requireAdmin(actor);
    let parsed: unknown;
    try {
      parsed = JSON.parse(jsonString);
    } catch (e) {
      return { success: false, message: 'فشل في قراءة ملف النسخة الاحتياطية.' };
    }
    const checked = this.validateBackup(parsed);
    if (!checked.db) return { success: false, message: checked.error! };
    if (!this.wasCorrupt) this.snapshotHook?.('pre-restore', JSON.stringify(this.getDb()));
    const keepAudit = !this.wasCorrupt ? this.getDb().auditLog : [];
    const prevRev = this.getDb().rev || 0;
    this.memoryDb = checked.db;
    this.keepRev(prevRev);
    // Data has been restored: the "started empty" warning must not stay on screen.
    this.startedWithSeed = false;
    this.migratedFromBrowser = false;
    this.wasCorrupt = false;
    if (actor !== 'SYSTEM') {
      this.memoryDb.auditLog = [{ id: generateId('aud'), at: new Date().toISOString(), byUserId: actor?.id || '', byName: actor?.displayName || 'الأدمن', action: 'RESTORE_BACKUP' as const, label: 'استعادة نسخة احتياطية' }, ...(this.memoryDb.auditLog || []), ...keepAudit.filter(k => !(this.memoryDb!.auditLog || []).some(x => x.id === k.id))];
    }
    const json = this.nextRev();
    this.persist(json);
    this.notifyListeners(json);
    return { success: !this.saveFailed, message: this.saveFailed ? this.saveError : 'تم استعادة قاعدة البيانات بنجاح.' };
  }

  /** The admin chose to start with fresh data after unreadable data (the raw copy stays in CORRUPT_KEY). */
  public startFreshAfterCorruption(actor: 'SYSTEM'): void {
    if (actor !== 'SYSTEM') return;
    const prevRev = this.memoryDb ? this.memoryDb.rev || 0 : 0;
    this.wasCorrupt = false;
    this.memoryDb = JSON.parse(JSON.stringify(INITIAL_DATABASE));
    this.keepRev(prevRev);
    this.persist();
    this.notifyListeners();
  }

  public getQuarantinedRaw(): string | null {
    try {
      return typeof window === 'undefined' ? null : localStorage.getItem(CORRUPT_KEY);
    } catch {
      return null;
    }
  }

  private resetAudit(actor: ResetActor, label: string, keep: DatabaseSchema | null): void {
    const entry = { id: generateId('aud'), at: new Date().toISOString(), byUserId: actor?.id || '', byName: actor?.displayName || 'الأدمن', action: 'RESET' as const, label };
    this.memoryDb!.auditLog = [entry, ...(keep?.auditLog || [])];
    if (keep) this.memoryDb!.trash = keep.trash || [];
  }

  public resetToFactory(actor: ResetActor): void {
    requireAdmin(actor);
    const before = this.getDb();
    this.snapshotHook?.('pre-reset', JSON.stringify(before));
    const keep = { auditLog: before.auditLog, trash: before.trash } as DatabaseSchema;
    this.memoryDb = JSON.parse(JSON.stringify(INITIAL_DATABASE));
    this.keepRev(before.rev || 0);
    this.resetAudit(actor, 'ضبط المصنع (كل البيانات)', keep);
    const json = this.nextRev();
    this.persist(json);
    this.notifyListeners(json);
  }

  /**
   * Resets transactions (operations, advances, expenses, shift logs, sequence) to zero
   * so the salon can start fresh on Day 1, while preserving shop info, services,
   * employees, and user login credentials.
   */
  public resetToFreshInstallation(actor: ResetActor): void {
    requireAdmin(actor);
    if (!this.memoryDb) {
      this.init();
    }
    this.snapshotHook?.('pre-reset', JSON.stringify(this.memoryDb));
    const current = this.memoryDb!;
    current.operations = [];
    current.advances = [];
    current.expenses = [];
    current.shiftLogs = [];
    current.products = [];
    current.stockMovements = [];
    current.invoices = [];
    current.settlements = [];
    current.trash = current.trash || [];
    this.resetAudit(actor, 'بدء اليوم الأول (تصفير العمليات والسلف والمصروفات والمخزون)', { auditLog: current.auditLog, trash: current.trash } as DatabaseSchema);
    const json = this.nextRev();
    this.persist(json);
    this.notifyListeners(json);
  }
}

export const dbStorage = StorageEngine.getInstance();

/** Discounts no longer exist. An older invoice that carried one is shown at the sum of its lines, with no discount left behind. */
function stripLegacyDiscount(list: any[]): void {
  for (const inv of list) {
    if (inv && typeof inv === 'object' && 'discount' in inv) {
      if (Number(inv.discount) > 0 && Number.isFinite(inv.net)) inv.net += Number(inv.discount);
      delete inv.discount;
    }
  }
}
