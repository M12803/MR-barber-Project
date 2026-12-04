import { DatabaseSchema } from '../../types';
import { INITIAL_DATABASE } from './mockData';

const DB_STORAGE_KEY = 'MR_BARBERS_SIMPLE_DB_V3';
const CORRUPT_KEY = 'MR_BARBERS_CORRUPT_BACKUP';

export class StorageEngine {
  private static instance: StorageEngine;
  private memoryDb: DatabaseSchema | null = null;
  private listeners: Array<(db: DatabaseSchema) => void> = [];

  private constructor() {
    this.init();
  }

  public static getInstance(): StorageEngine {
    if (!StorageEngine.instance) {
      StorageEngine.instance = new StorageEngine();
    }
    return StorageEngine.instance;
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
        if (parsed && Array.isArray(parsed.employees) && Array.isArray(parsed.operations)) {
          // Defensive: add missing collections if not present (migration guard)
          if (!Array.isArray(parsed.shiftLogs)) {
            parsed.shiftLogs = [];
          }
          if (!Array.isArray(parsed.expenses)) {
            parsed.expenses = JSON.parse(JSON.stringify(INITIAL_DATABASE.expenses || []));
          }
          if (!Array.isArray(parsed.products)) parsed.products = [];
          if (!Array.isArray(parsed.stockMovements)) parsed.stockMovements = [];
          if (!Array.isArray(parsed.trash)) parsed.trash = [];
          if (!Array.isArray(parsed.auditLog)) parsed.auditLog = [];
          if (!Array.isArray(parsed.services)) parsed.services = JSON.parse(JSON.stringify(INITIAL_DATABASE.services));
          this.memoryDb = parsed;
          return;
        }
      }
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
    if (!this.wasCorrupt) this.persist();
  }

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
    this.persist();
    this.notifyListeners();
    this.snapshotHook?.('auto', JSON.stringify(this.memoryDb));
    return this.memoryDb!;
  }

  private persist(): void {
    if (typeof window === 'undefined' || !this.memoryDb) return;
    try {
      localStorage.setItem(DB_STORAGE_KEY, JSON.stringify(this.memoryDb));
    } catch (e) {
      console.error('Failed to persist database to localStorage:', e);
    }
  }

  public subscribe(listener: (db: DatabaseSchema) => void): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter(l => l !== listener);
    };
  }

  private notifyListeners(): void {
    if (!this.memoryDb) return;
    const snapshot = JSON.parse(JSON.stringify(this.memoryDb));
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
    const optional = ['services', 'advances', 'shiftLogs', 'expenses', 'products', 'stockMovements'] as const;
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
    delete (db as any).exportedAt;
    return { db };
  }

  public restoreBackup(jsonString: string): { success: boolean; message: string } {
    let parsed: unknown;
    try {
      parsed = JSON.parse(jsonString);
    } catch (e) {
      return { success: false, message: 'فشل في قراءة ملف النسخة الاحتياطية.' };
    }
    const checked = this.validateBackup(parsed);
    if (!checked.db) return { success: false, message: checked.error! };
    this.snapshotHook?.('pre-restore', JSON.stringify(this.getDb()));
    this.memoryDb = checked.db;
    this.persist();
    this.notifyListeners();
    return { success: true, message: 'تم استعادة قاعدة البيانات بنجاح.' };
  }

  public resetToFactory(): void {
    this.snapshotHook?.('pre-reset', JSON.stringify(this.getDb()));
    this.memoryDb = JSON.parse(JSON.stringify(INITIAL_DATABASE));
    this.persist();
    this.notifyListeners();
  }

  /**
   * Resets transactions (operations, advances, expenses, shift logs, sequence) to zero
   * so the salon can start fresh on Day 1, while preserving shop info, services,
   * employees, and user login credentials.
   */
  public resetToFreshInstallation(): void {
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
    current.trash = current.trash || [];
    this.persist();
    this.notifyListeners();
  }
}

export const dbStorage = StorageEngine.getInstance();
