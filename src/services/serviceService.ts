import { dbStorage } from '../lib/db/storage';
import { ServiceType, User } from '../types';
import { generateId } from '../lib/utils';

type Actor = Pick<User, 'role'> | null | undefined;

/** Only the admin may create or change services and prices. Enforced here, not just in the UI. */
function requireAdmin(actor: Actor): void {
  if (!actor || actor.role !== 'ADMIN') throw new Error('هذه العملية للأدمن فقط');
}

function validPrice(n: number): boolean {
  return Number.isFinite(n) && n >= 0;
}

export const serviceService = {
  add(actor: Actor, name: string, price: number): ServiceType {
    requireAdmin(actor);
    if (!name.trim()) throw new Error('اسم الخدمة مطلوب');
    if (!validPrice(price)) throw new Error('السعر غير صحيح');
    const s: ServiceType = { id: generateId('srv'), name: name.trim(), defaultPrice: price, isActive: true };
    dbStorage.updateDb(d => {
      d.services.push(s);
    });
    return s;
  },

  update(actor: Actor, id: string, patch: Partial<Pick<ServiceType, 'name' | 'defaultPrice' | 'isActive'>>): void {
    requireAdmin(actor);
    if (patch.name !== undefined && !patch.name.trim()) throw new Error('اسم الخدمة مطلوب');
    if (patch.defaultPrice !== undefined && !validPrice(patch.defaultPrice)) throw new Error('السعر غير صحيح');
    dbStorage.updateDb(d => {
      const s = d.services.find(x => x.id === id);
      if (!s) return;
      if (patch.name !== undefined) s.name = patch.name.trim();
      if (patch.defaultPrice !== undefined) s.defaultPrice = patch.defaultPrice;
      if (patch.isActive !== undefined) s.isActive = patch.isActive;
    });
  },

  /** Set (or clear with null) the optional price of one employee for one service. */
  setEmployeePrice(actor: Actor, id: string, employeeId: string, price: number | null): void {
    requireAdmin(actor);
    if (price !== null && !validPrice(price)) throw new Error('السعر غير صحيح');
    dbStorage.updateDb(d => {
      const s = d.services.find(x => x.id === id);
      if (!s) return;
      const map = { ...(s.employeePrices || {}) };
      if (price === null) delete map[employeeId];
      else map[employeeId] = price;
      s.employeePrices = map;
    });
  },

  remove(actor: Actor, id: string): void {
    requireAdmin(actor);
    dbStorage.updateDb(d => {
      d.services = d.services.filter(s => s.id !== id);
    });
  },
};
