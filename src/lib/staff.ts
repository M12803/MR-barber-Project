import { DatabaseSchema, Employee } from '../types';

/** True while the admin's own employee profile counts as staff. */
export const ownerProfileOn = (db: Pick<DatabaseSchema, 'settings'>): boolean => db.settings.adminAsEmployee === true;

/** Employees that appear in pickers, lists and reports: the admin's own profile only while it is switched on. */
export function staffOf(db: Pick<DatabaseSchema, 'employees' | 'settings'>): Employee[] {
  return db.employees.filter(e => !e.isOwner || ownerProfileOn(db));
}
