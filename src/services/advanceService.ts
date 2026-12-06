import { dbStorage } from '../lib/db/storage';
import { Advance, AdvanceStatus } from '../types';
import { maxSeq } from '../lib/seq';
import { generateId } from '../lib/utils';
import { requireCashierRoleOpen, requireEmployeeEntryOpen } from './modeGuard';
import { requireAdmin, requireCashierDesk, requireKnownActor, RoleActor } from '../lib/permissions';
import { settledAdvanceIds } from './settlementService';

type Actor = (RoleActor & { employeeId?: string }) | null | undefined;

export const advanceService = {
  recordAdvance(
    actor: (RoleActor & { employeeId?: string; displayName?: string }) | null | undefined,
    employeeId: string,
    amount: number,
    reason: string
  ): Advance {
    requireKnownActor(actor);
    requireCashierRoleOpen(actor);
    requireEmployeeEntryOpen(actor);
    // A barber asks for his own advance (waits for the admin). The admin or the cashier records one handed out from the drawer.
    if (actor!.role === 'CASHIER' && actor!.employeeId === employeeId) throw new Error('لا يمكن للكاشير تسجيل سلفة لنفسه');
    if (actor!.role === 'EMPLOYEE' && actor!.employeeId !== employeeId) throw new Error('يمكنك طلب سلفة لنفسك فقط');
    if (!Number.isFinite(amount) || amount <= 0) throw new Error('مبلغ السلفة غير صحيح');
    const db = dbStorage.getDb();
    const employee = db.employees.find(e => e.id === employeeId);
    if (!employee) throw new Error('الموظف غير موجود');

    const nextSeq = maxSeq([...db.advances.map(a => a.advanceNumber), ...db.trash.filter(t => t.kind === 'advance').map(t => t.record.advanceNumber)]) + 1;
    const advanceNumber = `ADV-${String(nextSeq).padStart(2, '0')}`;

    const newAdvance: Advance = {
      id: generateId('adv'),
      advanceNumber,
      employeeId: employee.id,
      employeeName: employee.name,
      amount,
      reason: reason.trim() || 'ظرف شخصي',
      status: actor!.role === 'EMPLOYEE' ? 'PENDING' : 'APPROVED',
      decisionNote: actor!.role === 'EMPLOYEE' ? undefined : `سجّلها ${(actor as any).displayName || (actor!.role === 'ADMIN' ? 'الأدمن' : 'الكاشير')}`,
      repaidAmount: 0,
      remainingAmount: amount,
      createdAt: new Date().toISOString(),
      approvedAt: actor!.role === 'EMPLOYEE' ? undefined : new Date().toISOString(),
      recordedByUserId: (actor as { id?: string }).id,
      recordedByRole: actor!.role,
      recordedByName: (actor as { displayName?: string }).displayName,
      repaymentHistory: [],
    };

    dbStorage.updateDb(d => {
      d.advances.unshift(newAdvance);
    });

    return newAdvance;
  },

  approveAdvance(actor: Actor, id: string, note?: string): void {
    requireAdmin(actor);
    const cur = dbStorage.getDb().advances.find(a => a.id === id);
    if (!cur) throw new Error('السلفة غير موجودة');
    if (cur.status !== 'PENDING') throw new Error('هذه السلفة تمت معالجتها بالفعل');
    dbStorage.updateDb(d => {
      const adv = d.advances.find(a => a.id === id);
      if (adv) {
        adv.status = 'APPROVED';
        adv.approvedAt = new Date().toISOString();
        adv.decisionNote = note;
      }
    });
  },

  recordRepayment(actor: Actor, id: string, repayAmount: number, note?: string): void {
    requireCashierDesk(actor);
    requireCashierRoleOpen(actor);
    const db = dbStorage.getDb();
    const cur = db.advances.find(a => a.id === id);
    if (!cur) throw new Error('السلفة غير موجودة');
    // اتدفعت من نصيبه في شهر مقفول: ما تتسددش تاني ولا تتحسب مرتين
    if (settledAdvanceIds(db, cur.employeeId).has(id)) {
      throw new Error('السلفة دي اتخصمت في تصفية مقفولة. ما ينفعش تتسدد تاني. لو فيه غلط، الأدمن يلغي التصفية الأول.');
    }
    if (cur.status !== 'APPROVED' && cur.status !== 'PARTIALLY_REPAID') throw new Error('السلفة غير معتمدة أو تم سدادها بالفعل');
    if (!Number.isFinite(repayAmount) || repayAmount <= 0) throw new Error('مبلغ السداد غير صحيح');
    if (repayAmount > cur.remainingAmount) throw new Error(`مبلغ السداد أكبر من المتبقي (${cur.remainingAmount})`);
    dbStorage.updateDb(d => {
      const adv = d.advances.find(a => a.id === id);
      if (!adv) return;

      const newRepaid = adv.repaidAmount + repayAmount;
      const newRemaining = Math.max(0, adv.amount - newRepaid);

      adv.repaidAmount = newRepaid;
      adv.remainingAmount = newRemaining;
      adv.status = newRemaining === 0 ? 'REPAID' : 'PARTIALLY_REPAID';

      if (!adv.repaymentHistory) adv.repaymentHistory = [];
      adv.repaymentHistory.push({
        amount: repayAmount,
        date: new Date().toISOString(),
        note: note || 'سداد نقدي في الدرج',
      });
    });
  },

  getAll(): Advance[] {
    return dbStorage.getDb().advances;
  },

  getByEmployee(employeeId: string): Advance[] {
    return dbStorage.getDb().advances.filter(a => a.employeeId === employeeId);
  },

};
