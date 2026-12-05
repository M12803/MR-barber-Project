import { dbStorage } from '../lib/db/storage';
import { AuditEntry, DatabaseSchema, TrashItem, TrashKind, User } from '../types';
import { generateId } from '../lib/utils';
import { requireAdmin } from '../lib/permissions';

type Actor = (Pick<User, 'role'> & Partial<Pick<User, 'id' | 'displayName'>>) | null | undefined;

function audit(d: DatabaseSchema, actor: NonNullable<Actor>, action: AuditEntry['action'], label: string): void {
  d.auditLog.unshift({
    id: generateId('aud'),
    at: new Date().toISOString(),
    byUserId: actor.id || '',
    byName: actor.displayName || 'الأدمن',
    action,
    label,
  });
}
export const writeAudit = audit;

const lists: Record<TrashKind, keyof DatabaseSchema> = {
  operation: 'operations',
  advance: 'advances',
  expense: 'expenses',
  service: 'services',
  product: 'products',
};

function labelOf(kind: TrashKind, r: any): string {
  if (kind === 'operation') return `${r.operationNumber} - ${r.serviceName} - ${r.employeeName} - ${r.amount}`;
  if (kind === 'advance') return `${r.advanceNumber} - ${r.employeeName} - ${r.amount}`;
  if (kind === 'expense') return `${r.expenseNumber} - ${r.itemName} - ${r.amount}`;
  if (kind === 'product') return `${r.name} (الكمية ${r.stock} · البيع ${r.salePrice})`;
  return `${r.name} - ${r.defaultPrice}`;
}

export const trashService = {
  /** Replaces every hard delete: the record leaves the live list (so reports and the drawer ignore it) but is kept. */
  void(actor: Actor, kind: TrashKind, id: string, note?: string): void {
    requireAdmin(actor);
    const db = dbStorage.getDb();
    const list = db[lists[kind]] as any[];
    const rec = list.find(r => r.id === id);
    if (!rec) throw new Error('السجل غير موجود');
    const item: TrashItem = {
      id: generateId('trs'),
      kind,
      label: labelOf(kind, rec),
      record: JSON.parse(JSON.stringify(rec)),
      voidedAt: new Date().toISOString(),
      voidedByUserId: actor!.id || '',
      voidedByName: actor!.displayName || 'الأدمن',
      note: note?.trim() || undefined,
    };
    dbStorage.updateDb(d => {
      const l = d[lists[kind]] as any[];
      const idx = l.findIndex(r => r.id === id);
      if (idx >= 0) l.splice(idx, 1);
      d.trash.unshift(item);
      audit(d, actor!, 'VOID', `${kind}: ${item.label}`);
    });
  },

  restore(actor: Actor, trashId: string): void {
    requireAdmin(actor);
    const db = dbStorage.getDb();
    const item = db.trash.find(t => t.id === trashId);
    if (!item) throw new Error('العنصر غير موجود في السلة');
    const live = db[lists[item.kind]] as any[];
    if (live.some(r => r.id === item.record.id)) throw new Error('هذا السجل موجود بالفعل');
    if (item.kind === 'product' && live.some(p => p.isActive && p.name.trim() === String(item.record.name).trim())) {
      throw new Error('يوجد منتج بنفس الاسم بالفعل');
    }
    dbStorage.updateDb(d => {
      const l = d[lists[item.kind]] as any[];
      l.push(item.record);
      if (item.kind !== 'service') l.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      d.trash = d.trash.filter(t => t.id !== trashId);
      audit(d, actor!, 'RESTORE', `${item.kind}: ${item.label}`);
    });
  },

  list(): TrashItem[] {
    return dbStorage.getDb().trash || [];
  },
};
