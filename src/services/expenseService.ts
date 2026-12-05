import { dbStorage } from '../lib/db/storage';
import { ShopExpense } from '../types';
import { generateId, isToday } from '../lib/utils';
import { maxSeq } from '../lib/seq';
import { requireKnownActor, RoleActor } from '../lib/permissions';
import { requireCashierRoleOpen, requireEmployeeEntryOpen } from './modeGuard';

export const expenseService = {
  recordExpense(
    actor: (RoleActor & { id?: string; displayName?: string }) | null | undefined,
    recordedByName: string,
    itemName: string,
    amount: number,
    quantity?: string,
    category?: string,
    notes?: string,
    receiptImage?: string
  ): ShopExpense {
    requireKnownActor(actor);
    requireCashierRoleOpen(actor);
    requireEmployeeEntryOpen(actor);
    if (!Number.isFinite(amount) || amount === 0) throw new Error('مبلغ المصروف غير صحيح');
    if (!itemName.trim()) throw new Error('اسم المصروف مطلوب');
    const recordedByUserId = actor!.id || '';
    const db = dbStorage.getDb();
    if (!Array.isArray(db.expenses)) {
      dbStorage.updateDb(d => {
        d.expenses = [];
      });
    }

    const currentExpenses = dbStorage.getDb().expenses || [];
    const nextSeq = maxSeq([...currentExpenses.map(e => e.expenseNumber), ...(dbStorage.getDb().trash || []).filter(t => t.kind === 'expense').map(t => t.record.expenseNumber)]) + 1;
    const expenseNumber = `EXP-${String(nextSeq).padStart(2, '0')}`;

    const newExpense: ShopExpense = {
      id: generateId('exp'),
      expenseNumber,
      itemName: itemName.trim(),
      amount: Math.abs(amount),
      quantity: quantity?.trim() || '1',
      category: category?.trim() || 'مستلزمات عامة',
      recordedByUserId,
      recordedByName: recordedByName.trim() || 'غير محدد',
      notes: notes?.trim() || '',
      receiptImage: receiptImage || undefined,
      createdAt: new Date().toISOString(),
    };

    dbStorage.updateDb(d => {
      if (!Array.isArray(d.expenses)) d.expenses = [];
      d.expenses.unshift(newExpense);
    });

    return newExpense;
  },

  getAll(): ShopExpense[] {
    const db = dbStorage.getDb();
    return db.expenses || [];
  },

  getToday(): ShopExpense[] {
    const db = dbStorage.getDb();
    return (db.expenses || []).filter(e => isToday(e.createdAt));
  },

};
