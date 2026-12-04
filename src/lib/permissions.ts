import { UserRole } from '../types';

/** Anyone who can act in the app: only the role matters to the service layer. */
export interface RoleActor {
  role?: UserRole;
}

export const isAdmin = (a: RoleActor | null | undefined): boolean => a?.role === 'ADMIN';

/** The cashier desk (invoices, inventory buy/sell) is for the admin and the cashier. */
export const canUseCashier = (a: RoleActor | null | undefined): boolean => a?.role === 'ADMIN' || a?.role === 'CASHIER';

export function requireAdmin(a: RoleActor | null | undefined): void {
  if (!isAdmin(a)) throw new Error('هذه العملية للأدمن فقط');
}

export function requireCashierDesk(a: RoleActor | null | undefined): void {
  if (!canUseCashier(a)) throw new Error('غير مسموح لك بهذه العملية');
}

/** Views each role may open (the admin may open all of them). */
export const CASHIER_VIEWS = ['cashier', 'inventory'];
