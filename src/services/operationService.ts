import { ownerProfileOn } from '../lib/staff';
import { dbStorage } from '../lib/db/storage';
import { CustomerOperation, DatabaseSchema, User } from '../types';
import { maxSeq } from '../lib/seq';
import { generateId, isToday, getServicePrice } from '../lib/utils';
import { requireAdmin } from '../lib/permissions';
import { requireCashierRoleOpen, requireEmployeeEntryOpen } from './modeGuard';
import { writeAudit } from './trashService';

type Actor = (Pick<User, 'role'> & Partial<Pick<User, 'employeeId' | 'displayName'>>) | null | undefined;

/**
 * Build (validate, but do not store) the record for a sale of a LISTED service. The price comes from
 * the list (the employee's own price if the admin set one, otherwise the base price) and is copied
 * into the record as a snapshot. Only an admin may pass a different amount. This is the single
 * place that enforces the price rule; nothing else creates an operation.
 * `index` is how many operations are being added in the same write (for numbering).
 */
export function buildServiceSale(
  db: DatabaseSchema,
  actor: Actor,
  employeeId: string,
  serviceId: string,
  notes?: string,
  amountOverride?: number,
  index = 0
): CustomerOperation {
  if (!actor) throw new Error('غير مسموح');
  requireCashierRoleOpen(actor);
  requireEmployeeEntryOpen(actor);
  // A barber can only record his own work; admin and cashier record it for the barber who served.
  if (actor.role === 'EMPLOYEE' && actor.employeeId !== employeeId) throw new Error('يمكنك تسجيل عملياتك أنت فقط');
  if (actor.role !== 'ADMIN' && actor.role !== 'EMPLOYEE' && actor.role !== 'CASHIER') throw new Error('غير مسموح');
  const employee = db.employees.find(e => e.id === employeeId);
  if (!employee || (employee.isOwner && !ownerProfileOn(db))) throw new Error('الموظف غير موجود');
  const service = db.services.find(s => s.id === serviceId);
  if (!service || service.isActive === false) throw new Error('الخدمة غير متاحة');
  const listPrice = getServicePrice(service, employeeId);
  let amount = listPrice;
  if (amountOverride !== undefined && amountOverride !== listPrice) {
    if (!Number.isFinite(amountOverride) || amountOverride <= 0) throw new Error('السعر غير صحيح');
    if (actor.role === 'ADMIN') {
      amount = amountOverride;
    } else if (actor.role === 'CASHIER') {
      // The cashier may charge more than the listed price, never less (no discounts).
      if (amountOverride < listPrice) throw new Error('الكاشير يقدر يزوّد السعر عن المسجل بس. التقليل للأدمن فقط');
      amount = amountOverride;
    } else {
      throw new Error('السعر يحدده الأدمن فقط');
    }
  }
  if (!(amount > 0)) throw new Error('سعر الخدمة غير محدد');
  return {
    id: generateId('op'),
    operationNumber: `OP-${Math.max(1000, maxSeq([...db.operations.map(o => o.operationNumber), ...db.trash.filter(t => t.kind === 'operation').map(t => t.record.operationNumber)])) + index + 1}`,
    employeeId: employee.id,
    employeeName: employee.name,
    serviceName: service.name,
    serviceId: service.id,
    listPrice,
    amount,
    priceOverriddenBy: amount !== listPrice ? actor.displayName || 'الأدمن' : undefined,
    notes: notes?.trim() || undefined,
    createdAt: new Date().toISOString(),
  };
}

export const operationService = {
  /** Record one listed-service sale in a single write. */
  addServiceSale(
    actor: Actor,
    employeeId: string,
    serviceId: string,
    notes?: string,
    amountOverride?: number
  ): CustomerOperation {
    const op = buildServiceSale(dbStorage.getDb(), actor, employeeId, serviceId, notes, amountOverride);
    dbStorage.updateDb(d => {
      d.operations.unshift(op);
    });
    return op;
  },

  getAll(): CustomerOperation[] {
    return dbStorage.getDb().operations;
  },

  getByEmployee(employeeId: string): CustomerOperation[] {
    return dbStorage.getDb().operations.filter(op => op.employeeId === employeeId);
  },

  getTodayByEmployee(employeeId: string): CustomerOperation[] {
    return dbStorage.getDb().operations.filter(
      op => op.employeeId === employeeId && isToday(op.createdAt)
    );
  },

  /** Admin edit. The old values are kept in the audit log (who, when, old and new); nothing is silently overwritten. */
  updateOperationByAdmin(
    actor: Actor,
    id: string,
    serviceName: string,
    amount: number,
    adminNote: string,
    employeeId?: string
  ): void {
    requireAdmin(actor);
    if (employeeId && !dbStorage.getDb().employees.some(e => e.id === employeeId && e.isActive && (!e.isOwner || ownerProfileOn(dbStorage.getDb())))) throw new Error('الموظف غير موجود');
    if (!Number.isFinite(amount) || amount <= 0) throw new Error('المبلغ غير صحيح');
    if (!serviceName.trim()) throw new Error('اسم الخدمة مطلوب');
    if (!dbStorage.getDb().operations.some(o => o.id === id)) throw new Error('العملية غير موجودة');
    dbStorage.updateDb(d => {
      const op = d.operations.find(o => o.id === id)!;
      writeAudit(
        d,
        { role: 'ADMIN', id: (actor as any)?.id, displayName: actor?.displayName },
        'EDIT_OPERATION',
        `${op.operationNumber}: ${op.serviceName} ${op.amount} -> ${serviceName.trim()} ${amount}${adminNote ? ` (${adminNote})` : ''}`
      );
      // a renamed sale no longer belongs to the listed service: reports then group it by its saved name
      if (op.serviceName !== serviceName.trim()) op.serviceId = undefined;
      const newEmp = employeeId ? d.employees.find(e => e.id === employeeId) : undefined;
      if (newEmp && newEmp.id !== op.employeeId) {
        writeAudit(d, { role: 'ADMIN', id: (actor as any)?.id, displayName: actor?.displayName }, 'EDIT_OPERATION', `${op.operationNumber}: الموظف ${op.employeeName} -> ${newEmp.name}`);
        op.employeeId = newEmp.id;
        op.employeeName = newEmp.name;
      }
      // keep the invoice snapshot in step with the corrected service line
      const inv = op.invoiceId ? (d.invoices || []).find(i => i.id === op.invoiceId) : undefined;
      const line = inv?.lines.find(l => l.operationId === op.id);
      if (inv && line) {
        inv.servicesTotal += amount - line.amount;
        inv.net += amount - line.amount;
        line.name = serviceName.trim();
        line.unitPrice = amount;
        line.amount = amount;
        line.employeeId = op.employeeId;
        line.employeeName = op.employeeName;
      }
      op.serviceName = serviceName.trim();
      op.amount = amount;
      op.isModifiedByAdmin = true;
      op.adminModificationNote = adminNote || `تعديل بواسطة الإدارة في ${new Date().toLocaleTimeString('ar-EG')}`;
    });
  },
};
