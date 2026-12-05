import { dbStorage } from '../lib/db/storage';
import { UserRole } from '../types';

type A = { role?: UserRole } | null | undefined;

export const isCashierMode = (): boolean => dbStorage.getDb().settings?.cashierMode === true;

/** Cashier mode OFF (old mode): the cashier role is closed. */
export function requireCashierRoleOpen(a: A): void {
  if (a?.role === 'CASHIER' && !isCashierMode()) throw new Error('وضع الكاشير مغلق حالياً. الأدمن يفتحه من الإعدادات.');
}

/** Cashier mode ON: the barbers' own entry of work and advances is closed (the cashier records them). */
export function requireEmployeeEntryOpen(a: A): void {
  if (a?.role === 'EMPLOYEE' && isCashierMode()) throw new Error('وضع الكاشير مفعّل: يسجل الكاشير الخدمات والسلف. لا يمكنك التسجيل بنفسك.');
}

/** The cashier desk itself exists only while cashier mode is ON. */
export function requireCashierMode(): void {
  if (!isCashierMode()) throw new Error('وضع الكاشير مغلق. فعّله من الإعدادات أولاً.');
}

/**
 * Product sales and purchases (goods only, never services): the admin always; a barber only in employee mode
 * (the sale goes into the drawer and is never credited to him); the cashier only in cashier mode.
 */
export function requireStockDesk(a: A): void {
  if (a?.role === 'ADMIN') return;
  if (a?.role === 'EMPLOYEE') {
    if (isCashierMode()) throw new Error('وضع الكاشير مفعّل: يسجل الكاشير البيع والشراء. لا يمكنك التسجيل بنفسك.');
    return;
  }
  if (a?.role === 'CASHIER') {
    requireCashierRoleOpen(a);
    return;
  }
  throw new Error('غير مسموح لك بهذه العملية');
}
