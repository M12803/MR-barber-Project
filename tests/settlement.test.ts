import { dbStorage } from '../src/lib/db/storage';
import { beforeEach, describe, expect, it } from 'vitest';
import { advanceService } from '../src/services/advanceService';
import { generateId } from '../src/lib/utils';
import { Advance, CustomerOperation, Employee, EmployeeSettlement, User } from '../src/types';
import {
  addMonths,
  allSettlements,
  buildPreview,
  currentMonthKey,
  isMonthKey,
  lastSettlement,
  monthBounds,
  monthLabel,
  openAdvancesFor,
  salesIn,
  settle,
  settlementNeeds,
  settlementStats,
  settlementsOf,
  voidSettlement,
} from '../src/services/settlementService';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const THIS = currentMonthKey();
const PREV = addMonths(THIS, -1);
const PREV2 = addMonths(THIS, -2);

/** A local midday timestamp inside a month, `day` days after its first day. */
const inMonth = (monthKey: string, day = 5) => {
  const { start } = monthBounds(monthKey);
  return new Date(Date.parse(start) + (day - 1) * 24 * 3600 * 1000 + 12 * 3600 * 1000).toISOString();
};

const ADMIN = { role: 'ADMIN' as const, id: 'u_admin', displayName: 'المالك' };
const CASHIER = { role: 'CASHIER' as const, id: 'u_cash', displayName: 'الكاشير' };
const BARBER = { role: 'EMPLOYEE' as const, id: 'u_emp', displayName: 'أحمد', employeeId: 'emp_a' };

const EMPLOYEE: Employee = {
  id: 'emp_a',
  name: 'أحمد',
  pinCode: '1111',
  isActive: true,
  joinDate: '2026-01-01',
  jobRole: 'BARBER',
  commissionPercent: 50,
};

const ADMIN_USER: User = {
  id: 'u_admin',
  username: 'Admin',
  displayName: 'المالك',
  role: 'ADMIN',
  pinCode: 'Mr3770',
  isActive: true,
};

function resetDb(employee: Partial<Employee> = {}) {
  dbStorage.updateDb(d => {
    d.settings.cashierMode = true;
    d.employees = [{ ...EMPLOYEE, ...employee }];
    d.users = [ADMIN_USER];
    d.operations = [];
    d.advances = [];
    d.settlements = [];
    d.expenses = [];
    d.stockMovements = [];
    d.invoices = [];
    d.trash = [];
    d.auditLog = [];
  });
}

function addSale(monthKey: string, amount: number, day = 5, employeeId = 'emp_a'): CustomerOperation {
  const op: CustomerOperation = {
    id: generateId('op'),
    operationNumber: `OP-${Math.floor(Math.random() * 100000)}`,
    employeeId,
    employeeName: 'أحمد',
    serviceName: 'حلاقة',
    amount,
    createdAt: inMonth(monthKey, day),
  };
  dbStorage.updateDb(d => {
    d.operations.push(op);
  });
  return op;
}

function addAdvance(monthKey: string, amount: number, employeeId = 'emp_a', day = 5): Advance {
  const adv: Advance = {
    id: generateId('adv'),
    advanceNumber: 'ADV-01',
    employeeId,
    employeeName: 'أحمد',
    amount,
    reason: 'سلفة شخصية',
    status: 'APPROVED',
    repaidAmount: 0,
    remainingAmount: amount,
    createdAt: inMonth(monthKey, day),
    approvedAt: inMonth(monthKey, day),
  };
  dbStorage.updateDb(d => {
    d.advances.push(adv);
  });
  return adv;
}

const db = () => dbStorage.getDb();

beforeEach(() => resetDb());

// ---------------------------------------------------------------------------

describe('months', () => {
  it('builds the first and last moment of a month and steps months correctly', () => {
    const b = monthBounds('2026-02');
    expect(new Date(b.start).getDate()).toBe(1);
    expect(new Date(b.end).getDate()).toBe(28);
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2026-01', -1)).toBe('2025-12');
    expect(isMonthKey('2026-12')).toBe(true);
    expect(isMonthKey('2026-13')).toBe(false);
    expect(isMonthKey('2026-1')).toBe(false);
    expect(monthLabel('2026-12')).toContain('٢٠٢٦');
  });
});

describe('what the employee earned', () => {
  it('counts only his own sales inside the month', () => {
    addSale(PREV, 100, 3);
    addSale(PREV, 250, 20);
    addSale(PREV2, 999, 10); // month before: not part of PREV
    addSale(PREV, 500, 10, 'emp_other'); // another barber
    const { start, end } = monthBounds(PREV);
    const s = salesIn(db(), 'emp_a', start, end);
    expect(s.total).toBe(350);
    expect(s.linesCount).toBe(2);
    expect(s.lines).toHaveLength(2);
    expect(s.lines[0].amount).toBe(100);
  });

  it('gives him his percentage and the shop the rest', () => {
    addSale(PREV, 1000);
    const p = buildPreview(db(), { employeeId: 'emp_a', monthKey: PREV });
    expect(p.sales.total).toBe(1000);
    expect(p.earnings).toBe(500);
    expect(1000 - p.earnings).toBe(500); // نصيب الصالون
    expect(p.netPayable).toBe(500);
    expect(p.paidAmount).toBe(500);
    expect(p.carryForward).toBe(0);
  });

  it('deducts advances from his share, never from the shop total', () => {
    addSale(PREV, 1000);
    addAdvance(PREV, 200);
    const p = buildPreview(db(), { employeeId: 'emp_a', monthKey: PREV });
    expect(p.earnings).toBe(500);
    expect(p.advancesTotal).toBe(200);
    expect(p.netPayable).toBe(300);
  });

  it('subtracts every open advance and every deduction', () => {
    addSale(PREV, 1000);
    addAdvance(PREV, 200, 'emp_a', 2);
    addAdvance(PREV, 100, 'emp_a', 9);
    const p = buildPreview(db(), {
      employeeId: 'emp_a',
      monthKey: PREV,
      deductions: [{ label: 'بضاعة', amount: 50 }],
    });
    expect(p.advancesTotal).toBe(300);
    expect(p.deductionsTotal).toBe(50);
    expect(p.netPayable).toBe(150);
  });

  it('ignores a pending advance (not approved yet) and one handed out after the month ended', () => {
    addSale(PREV, 1000);
    const pending = addAdvance(PREV, 300);
    dbStorage.updateDb(d => {
      const a = d.advances.find(x => x.id === pending.id)!;
      a.status = 'PENDING';
    });
    addAdvance(THIS, 400); // next month's advance
    const p = buildPreview(db(), { employeeId: 'emp_a', monthKey: PREV });
    expect(p.advancesTotal).toBe(0);
    expect(p.netPayable).toBe(500);
  });

  it('can leave an advance out on purpose and keep it owed', () => {
    addSale(PREV, 1000);
    const adv = addAdvance(PREV, 200);
    const p = buildPreview(db(), { employeeId: 'emp_a', monthKey: PREV, excludeAdvanceIds: [adv.id] });
    expect(p.advancesTotal).toBe(0);
    expect(p.netPayable).toBe(500);
  });

  it('blocks a settlement when the employee has no percentage and nothing is typed', () => {
    resetDb({ commissionPercent: undefined });
    addSale(PREV, 1000);
    const p = buildPreview(db(), { employeeId: 'emp_a', monthKey: PREV });
    expect(p.blocked).toContain('نسبة');
    expect(() => settle(ADMIN, { employeeId: 'emp_a', monthKey: PREV })).toThrow();
  });
});

describe('closing a month', () => {
  it('writes the closed month and the audit line in one save', () => {
    addSale(PREV, 1000);
    addAdvance(PREV, 200);
    const before = db().rev || 0;
    const rec = settle(ADMIN, { employeeId: 'emp_a', monthKey: PREV, note: 'تصفية أول شهر' });
    expect(rec.settlementNumber).toBe('SET-0001');
    expect(rec.earnings).toBe(500);
    expect(rec.advancesTotal).toBe(200);
    expect(rec.netPayable).toBe(300);
    expect(rec.paidAmount).toBe(300);
    expect(rec.carryForward).toBe(0);
    expect(rec.salesLines).toHaveLength(1);
    expect(allSettlements(db())).toHaveLength(1);
    expect(db().auditLog[0].action).toBe('SETTLE');
    expect((db().rev || 0)).toBe(before + 1); // one revision = one write
  });

  it('never deducts the same advance twice', () => {
    addSale(PREV, 1000);
    const adv = addAdvance(PREV, 200);
    settle(ADMIN, { employeeId: 'emp_a', monthKey: PREV });
    addSale(THIS, 1000);
    const p = buildPreview(db(), { employeeId: 'emp_a', monthKey: THIS });
    expect(p.advancesTotal).toBe(0);
    expect(p.netPayable).toBe(500);
    expect(openAdvancesFor(db(), 'emp_a', monthBounds(THIS).end).map(a => a.id)).not.toContain(adv.id);
  });

  it('carries an unpaid remainder into the next month', () => {
    addSale(PREV, 1000);
    const rec = settle(ADMIN, { employeeId: 'emp_a', monthKey: PREV, paidAmount: 300 });
    expect(rec.carryForward).toBe(200);
    addSale(THIS, 200); // 100 his share
    const p = buildPreview(db(), { employeeId: 'emp_a', monthKey: THIS });
    expect(p.openingCarry).toBe(200);
    expect(p.netPayable).toBe(300);
  });

  it('carries a debt he could not pay, and pays nothing while he owes', () => {
    addSale(PREV, 100);
    addAdvance(PREV, 400);
    const rec = settle(ADMIN, { employeeId: 'emp_a', monthKey: PREV });
    expect(rec.earnings).toBe(50);
    expect(rec.netPayable).toBe(-350);
    expect(rec.paidAmount).toBe(0);
    expect(rec.carryForward).toBe(-350);
    addSale(THIS, 1000);
    const p = buildPreview(db(), { employeeId: 'emp_a', monthKey: THIS });
    expect(p.openingCarry).toBe(-350);
    expect(p.netPayable).toBe(150);
  });

  it('refuses to pay more than the net, or to pay anything when he owes', () => {
    addSale(PREV, 1000);
    expect(() => settle(ADMIN, { employeeId: 'emp_a', monthKey: PREV, paidAmount: 600 })).toThrow(/أكبر من الصافي/);
    expect(allSettlements(db())).toHaveLength(0);

    resetDb();
    addSale(PREV, 100);
    addAdvance(PREV, 400);
    expect(() => settle(ADMIN, { employeeId: 'emp_a', monthKey: PREV, paidAmount: 50 })).toThrow(/مفيش مستحقات/);
  });

  it('refuses a negative or missing amount', () => {
    addSale(PREV, 1000);
    expect(() => settle(ADMIN, { employeeId: 'emp_a', monthKey: PREV, paidAmount: -5 })).toThrow();
    expect(() => settle(ADMIN, { employeeId: 'emp_a', monthKey: PREV, deductions: [{ label: 'x', amount: -50 }] })).not.toThrow();
  });

  it('refuses the same month twice', () => {
    addSale(PREV, 1000);
    settle(ADMIN, { employeeId: 'emp_a', monthKey: PREV });
    expect(() => settle(ADMIN, { employeeId: 'emp_a', monthKey: PREV })).toThrow(/متصفّي بالفعل/);
    expect(allSettlements(db())).toHaveLength(1);
  });

  it('closes months in order and refuses to skip one', () => {
    addSale(PREV2, 1000);
    settle(ADMIN, { employeeId: 'emp_a', monthKey: PREV2 });
    expect(() => settle(ADMIN, { employeeId: 'emp_a', monthKey: THIS })).toThrow(/بالترتيب/);
    settle(ADMIN, { employeeId: 'emp_a', monthKey: PREV });
    settle(ADMIN, { employeeId: 'emp_a', monthKey: THIS });
    expect(settlementsOf(db(), 'emp_a')).toHaveLength(3);
  });

  it('refuses a month in the future', () => {
    addSale(THIS, 1000);
    expect(() => settle(ADMIN, { employeeId: 'emp_a', monthKey: addMonths(THIS, 1) })).toThrow(/لسه ما جاش/);
  });

  it('refuses a barber and an unknown employee', () => {
    addSale(PREV, 1000);
    expect(() => settle(BARBER, { employeeId: 'emp_a', monthKey: PREV })).toThrow();
    expect(() => settle(ADMIN, { employeeId: 'emp_ghost', monthKey: PREV })).toThrow(/غير موجود/);
  });

  it('does not let the cashier change the percentage or type the earnings', () => {
    addSale(PREV, 1000);
    expect(() => settle(CASHIER, { employeeId: 'emp_a', monthKey: PREV, commissionPercent: 90 })).toThrow(/نسبة/);
    expect(() => settle(CASHIER, { employeeId: 'emp_a', monthKey: PREV, earningsOverride: 900 })).toThrow(/للأدمن/);
    expect(() => settle(CASHIER, { employeeId: 'emp_a', monthKey: PREV, savePercentOnEmployee: true })).toThrow(/نسبة/);
    const rec = settle(CASHIER, { employeeId: 'emp_a', monthKey: PREV });
    expect(rec.commissionPercent).toBe(50);
    expect(rec.settledByRole).toBe('CASHIER');
  });

  it('lets the admin save the percentage used on the employee, and it never changes a closed month', () => {
    resetDb({ commissionPercent: undefined });
    addSale(PREV, 1000);
    const rec = settle(ADMIN, { employeeId: 'emp_a', monthKey: PREV, commissionPercent: 40, savePercentOnEmployee: true });
    expect(rec.earnings).toBe(400);
    expect(db().employees[0].commissionPercent).toBe(40);

    dbStorage.updateDb(d => {
      d.employees[0].commissionPercent = 80;
    });
    const stored = allSettlements(db()).find(s => s.id === rec.id)!;
    expect(stored.commissionPercent).toBe(40);
    expect(stored.earnings).toBe(400);
  });

  it('keeps the closed month exactly as it was even if an old sale is edited later', () => {
    const op = addSale(PREV, 1000);
    const rec = settle(ADMIN, { employeeId: 'emp_a', monthKey: PREV });
    dbStorage.updateDb(d => {
      const o = d.operations.find(x => x.id === op.id)!;
      o.amount = 9999;
    });
    const stored = allSettlements(db()).find(s => s.id === rec.id)!;
    expect(stored.salesTotal).toBe(1000);
    expect(stored.earnings).toBe(500);
  });

  it('deducts an old advance left over from before the first settlement', () => {
    addAdvance(PREV2, 300);
    addSale(THIS, 1000);
    const p = buildPreview(db(), { employeeId: 'emp_a', monthKey: THIS });
    expect(p.advancesTotal).toBe(300);
    expect(p.netPayable).toBe(200);
    expect(p.isFirst).toBe(true);
  });
});

describe('voiding a wrong settlement', () => {
  it('is for the admin only and only for the newest month', () => {
    addSale(PREV2, 1000);
    addSale(PREV, 1000);
    const first = settle(ADMIN, { employeeId: 'emp_a', monthKey: PREV2 });
    expect(() => voidSettlement(CASHIER, first.id, 'غلط')).toThrow();
    const second = settle(ADMIN, { employeeId: 'emp_a', monthKey: PREV });
    expect(() => voidSettlement(ADMIN, first.id, 'غلط')).toThrow(/قديمة/);
    voidSettlement(ADMIN, second.id, 'اتعملت بالغلط');
    const stored = allSettlements(db()).find(s => s.id === second.id)!;
    expect(stored.voided).toBe(true);
    expect(stored.voidNote).toBe('اتعملت بالغلط');
    expect(db().auditLog[0].action).toBe('SETTLE_VOID');
    expect(lastSettlement(db(), 'emp_a')!.id).toBe(first.id);
  });

  it('puts the advances it had deducted back on the employee', () => {
    addSale(PREV, 1000);
    const adv = addAdvance(PREV, 200);
    const rec = settle(ADMIN, { employeeId: 'emp_a', monthKey: PREV });
    expect(buildPreview(db(), { employeeId: 'emp_a', monthKey: THIS }).advancesTotal).toBe(0);
    voidSettlement(ADMIN, rec.id, 'نسبة غلط');
    const p = buildPreview(db(), { employeeId: 'emp_a', monthKey: THIS });
    expect(p.advancesTotal).toBe(200);
    expect(openAdvancesFor(db(), 'emp_a', monthBounds(THIS).end).map(a => a.id)).toContain(adv.id);
    expect(p.openingCarry).toBe(0);
  });
});

describe('late work and protected advances', () => {
  it('moves work recorded after an early close into the next settlement', () => {
    // شهر اتقفل يوم 20 وفيه شغل اتسجل يوم 25: لازم يتحسب في التصفية اللي جاية
    const b = monthBounds(PREV);
    dbStorage.updateDb(d => {
      d.settlements.push({
        id: 'set_fake',
        settlementNumber: 'SET-0001',
        employeeId: 'emp_a',
        employeeName: 'أحمد',
        periodKey: PREV,
        periodStart: b.start,
        periodEnd: b.end,
        salesTotal: 0,
        clientsCount: 0,
        salesLines: [],
        commissionPercent: 50,
        earnings: 0,
        earningsSource: 'SALES',
        openingCarry: 0,
        advances: [],
        advanceIds: [],
        advancesTotal: 0,
        deductions: [],
        deductionsTotal: 0,
        netPayable: 0,
        paidAmount: 0,
        carryForward: 0,
        settledAt: inMonth(PREV, 20),
        settledByUserId: 'u_admin',
        settledByName: 'المالك',
        settledByRole: 'ADMIN',
      } as EmployeeSettlement);
    });
    addSale(PREV, 300, 25);
    addSale(THIS, 100, 2);
    const p = buildPreview(db(), { employeeId: 'emp_a', monthKey: THIS });
    expect(p.lateSalesTotal).toBe(300);
    expect(p.sales.total).toBe(400);
    expect(p.earnings).toBe(200);
  });

  it('refuses a cash repayment on an advance already deducted in a closed month', () => {
    addSale(PREV, 1000);
    const adv = addAdvance(PREV, 200);
    settle(ADMIN, { employeeId: 'emp_a', monthKey: PREV });
    expect(() => advanceService.recordRepayment(CASHIER, adv.id, 50)).toThrow(/اتخصمت في تصفية/);
    expect(db().advances.find(a => a.id === adv.id)!.repaidAmount).toBe(0);
  });
});

describe('who needs settling', () => {  it('marks this month due, an older open month overdue, and a settled one up to date', () => {
    addSale(THIS, 1000);
    const now = new Date(inMonth(THIS, 20));
    const fresh = settlementNeeds(db(), now).find(n => n.employee.id === 'emp_a')!;
    expect(fresh.state).toBe('due');
    expect(fresh.lastMonth).toBeNull();

    settle(ADMIN, { employeeId: 'emp_a', monthKey: THIS });
    const after = settlementNeeds(db(), now).find(n => n.employee.id === 'emp_a')!;
    expect(after.state).toBe('up-to-date');
    expect(after.nextMonth).toBe(addMonths(THIS, 1));
  });

  it('counts the paid settlements of this month and the balances still open', () => {
    addSale(PREV, 1000);
    settle(ADMIN, { employeeId: 'emp_a', monthKey: PREV, paidAmount: 300 });
    const s = settlementStats(db(), new Date());
    expect(s.paidThisMonth).toBe(300);
    expect(s.settledThisMonth).toBe(1);
    expect(s.owedToEmployees).toBe(200);
    expect(s.owedByEmployees).toBe(0);
    expect(s.needsSettlement).toBe(1);
  });

  it('leaves a cashier out of the settlement list', () => {
    dbStorage.updateDb(d => {
      d.employees.push({ id: 'emp_c', name: 'كاشير', pinCode: '2222', isActive: true, joinDate: '2026-01-01', jobRole: 'CASHIER' });
    });
    const list = settlementNeeds(db(), new Date());
    expect(list.map(n => n.employee.id)).toEqual(['emp_a']);
  });
});
