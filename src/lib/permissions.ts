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
export const CASHIER_VIEWS = ['cashier', 'pos', 'sell', 'invoices', 'advances', 'expenses', 'inventory', 'purchases', 'settlement'];

export const VALID_ROLES: UserRole[] = ['ADMIN', 'EMPLOYEE', 'CASHIER'];
export const isValidRole = (r: unknown): r is UserRole => typeof r === 'string' && (VALID_ROLES as string[]).includes(r);

/** Any logged-in person (admin, barber or cashier). Rejects a missing actor or an unknown role. */
export function requireKnownActor(a: RoleActor | null | undefined): void {
  if (!a || !isValidRole(a.role)) throw new Error('غير مسموح');
}
