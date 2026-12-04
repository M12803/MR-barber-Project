import { dbStorage } from '../lib/db/storage';
import { User } from '../types';
import { buildServiceSale } from './operationService';
import { buildSaleMovement } from './productService';

export interface InvoiceLine {
  kind: 'service' | 'product';
  itemId: string;
  quantity: number; // products only; services are always 1
  price: number;
}

/**
 * Record a whole invoice (services and/or goods) ALL-OR-NOTHING: every line is validated and built
 * first; if any line is invalid nothing is written, and when all are valid they are stored in one
 * single write. Admin only (it can set prices).
 */
export function checkoutInvoice(
  actor: Pick<User, 'id' | 'role' | 'displayName'> | null | undefined,
  employeeId: string,
  lines: InvoiceLine[],
  customerName?: string,
  notes?: string
): { total: number; lineCount: number } {
  if (!actor || actor.role !== 'ADMIN') throw new Error('هذه العملية للأدمن فقط');
  if (!lines.length) throw new Error('أضف بنداً واحداً على الأقل');
  const db = dbStorage.getDb();
  const employee = db.employees.find(e => e.id === employeeId);
  if (!employee) throw new Error('الموظف غير موجود');

  const customer = customerName?.trim();
  const opNote = [customer && `العميل: ${customer}`, notes?.trim()].filter(Boolean).join(' - ');
  const stockNote = [`الموظف: ${employee.name}`, notes?.trim()].filter(Boolean).join(' - ');
  const mActor = { userId: actor.id, name: actor.displayName };

  const ops = [] as ReturnType<typeof buildServiceSale>[];
  const moves = [] as ReturnType<typeof buildSaleMovement>[];
  const pending: Record<string, number> = {};
  let total = 0;
  for (const l of lines) {
    if (l.kind === 'service') {
      const op = buildServiceSale(db, actor, employeeId, l.itemId, opNote, l.price, ops.length);
      ops.push(op);
      total += op.amount;
    } else {
      const m = buildSaleMovement(db, l.itemId, l.quantity, l.price, mActor, customer, stockNote, moves.length, pending[l.itemId] || 0);
      pending[l.itemId] = (pending[l.itemId] || 0) + l.quantity;
      moves.push(m);
      total += m.total;
    }
  }

  // Everything validated: one write.
  dbStorage.updateDb(d => {
    ops.forEach(o => d.operations.unshift(o));
    moves.forEach(m => {
      const p = d.products.find(x => x.id === m.productId)!;
      p.stock += m.signedQuantity;
      d.stockMovements.unshift(m);
    });
  });
  return { total, lineCount: lines.length };
}
