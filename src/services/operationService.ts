import { dbStorage } from '../lib/db/storage';
import { CustomerOperation, User } from '../types';
import { generateId, isToday, getServicePrice } from '../lib/utils';

export const operationService = {
  /**
   * Record a sale of a LISTED service. The price comes from the list (the employee's own price if
   * the admin set one, otherwise the base price) and is copied into the record as a snapshot.
   * Only an admin may pass a different amount; for anyone else a custom amount is rejected here.
   */
  addServiceSale(
    actor: Pick<User, 'role'> | null | undefined,
    employeeId: string,
    serviceId: string,
    notes?: string,
    amountOverride?: number
  ): CustomerOperation {
    if (!actor) throw new Error('غير مسموح');
    const db = dbStorage.getDb();
    const service = db.services.find(s => s.id === serviceId);
    if (!service || service.isActive === false) throw new Error('الخدمة غير متاحة');
    const listPrice = getServicePrice(service, employeeId);
    let amount = listPrice;
    if (amountOverride !== undefined && amountOverride !== listPrice) {
      if (actor.role !== 'ADMIN') throw new Error('السعر يحدده الأدمن فقط');
      if (!Number.isFinite(amountOverride) || amountOverride <= 0) throw new Error('السعر غير صحيح');
      amount = amountOverride;
    }
    if (!(amount > 0)) throw new Error('سعر الخدمة غير محدد');
    const op = this.addOperation(employeeId, service.name, amount, notes);
    dbStorage.updateDb(d => {
      const o = d.operations.find(x => x.id === op.id);
      if (o) {
        o.serviceId = service.id;
        o.listPrice = listPrice;
      }
    });
    return { ...op, serviceId: service.id, listPrice };
  },

  addOperation(
    employeeId: string,
    serviceName: string,
    amount: number,
    notes?: string
  ): CustomerOperation {
    const db = dbStorage.getDb();
    const employee = db.employees.find(e => e.id === employeeId);
    if (!employee) throw new Error('الموظف غير موجود');

    const nextNumber = db.operations.length + 1001;
    const operationNumber = `OP-${nextNumber}`;

    const newOp: CustomerOperation = {
      id: generateId('op'),
      operationNumber,
      employeeId: employee.id,
      employeeName: employee.name,
      serviceName,
      amount,
      notes: notes?.trim() || undefined,
      createdAt: new Date().toISOString(),
    };

    dbStorage.updateDb(d => {
      d.operations.unshift(newOp);
    });

    return newOp;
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

  updateOperationByAdmin(
    id: string,
    serviceName: string,
    amount: number,
    adminNote: string
  ): void {
    dbStorage.updateDb(d => {
      const op = d.operations.find(o => o.id === id);
      if (op) {
        op.serviceName = serviceName;
        op.amount = amount;
        op.isModifiedByAdmin = true;
        op.adminModificationNote = adminNote || `تعديل بواسطة الإدارة في ${new Date().toLocaleTimeString('ar-EG')}`;
      }
    });
  },

  deleteOperationByAdmin(id: string): void {
    dbStorage.updateDb(d => {
      d.operations = d.operations.filter(o => o.id !== id);
    });
  },
};
