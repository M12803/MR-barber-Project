// ============================================================================
// تصفية حساب الموظف (Monthly employee settlement)
// ----------------------------------------------------------------------------
// كل شهر: نصيب الموظف من شغله (نسبة من مبيعات خدماته) + الرصيد اللي اتنقل من
// الشهر اللي قبله − السلف اللي عليه − الخصومات = الصافي اللي يقبضه.
// اللي يفضل unpaid (أو اللي يفضل عليه) هو رصيد بداية الشهر الجديد.
// الشهر المقفول يتكتب مرة واحدة وما يتعدلش، والشهور بتتقفل بالترتيب.
// ============================================================================

import { dbStorage } from '../lib/db/storage';
import { maxSeq } from '../lib/seq';
import { generateId } from '../lib/utils';
import {
  Advance,
  DatabaseSchema,
  Employee,
  EmployeeSettlement,
  SettlementDeduction,
  SettledAdvanceLine,
  SettledSaleLine,
  User,
} from '../types';
import { isAdmin, requireAdmin, requireCashierDesk, requireKnownActor, RoleActor } from '../lib/permissions';
import { requireCashierRoleOpen } from './modeGuard';
import { writeAudit } from './trashService';

type Actor = (RoleActor & Partial<Pick<User, 'id' | 'displayName'>>) | null | undefined;

/** Fractions of a pound are noise: anything under this is zero. */
export const MONEY_EPS = 0.005;
export const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

// ---------------------------------------------------------------------------
// Months (local calendar months: the same day boundary the rest of the app uses)
// ---------------------------------------------------------------------------

const pad2 = (n: number) => String(n).padStart(2, '0');

export const MONTH_KEY_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
export const isMonthKey = (v: unknown): v is string => typeof v === 'string' && MONTH_KEY_RE.test(v);

export function monthKeyOf(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
}

export const currentMonthKey = (now: Date = new Date()): string => monthKeyOf(now.toISOString());

/** First and last moment of a month, as ISO timestamps. */
export function monthBounds(key: string): { start: string; end: string } {
  const [y, m] = key.split('-').map(Number);
  const start = new Date(y, m - 1, 1, 0, 0, 0, 0);
  const end = new Date(y, m, 0, 23, 59, 59, 999);
  return { start: start.toISOString(), end: end.toISOString() };
}

export function addMonths(key: string, n: number): string {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
}

/** 'ديسمبر ٢٠٢٦' */
export function monthLabel(key: string): string {
  if (!isMonthKey(key)) return key;
  const [y, m] = key.split('-').map(Number);
  return new Intl.DateTimeFormat('ar-EG', { month: 'long', year: 'numeric' }).format(new Date(y, m - 1, 15));
}

// ---------------------------------------------------------------------------
// Reading the data
// ---------------------------------------------------------------------------

export const allSettlements = (db: DatabaseSchema): EmployeeSettlement[] =>
  Array.isArray(db.settlements) ? db.settlements : [];

/** Closed accounts that still count (a voided one stays in the archive but is ignored). */
export const activeSettlements = (db: DatabaseSchema, employeeId?: string): EmployeeSettlement[] =>
  allSettlements(db).filter(s => !s.voided && (!employeeId || s.employeeId === employeeId));

/** The employee's newest closed month (by period, not by the day it was settled). */
export function lastSettlement(db: DatabaseSchema, employeeId: string): EmployeeSettlement | null {
  const list = activeSettlements(db, employeeId);
  if (list.length === 0) return null;
  // Two settlements can now share a month (an extra one mid-month), so the newest close wins.
  return list.reduce((a, b) =>
    b.periodKey > a.periodKey || (b.periodKey === a.periodKey && Date.parse(b.settledAt) > Date.parse(a.settledAt)) ? b : a
  );
}

/** Advances already taken into a closed month: they must never be deducted twice. */
export function settledAdvanceIds(db: DatabaseSchema, employeeId: string): Set<string> {
  const used = new Set<string>();
  activeSettlements(db, employeeId).forEach(s => (s.advanceIds || []).forEach(id => used.add(id)));
  return used;
}

/** Jobs already paid in a closed month: a sale must never be counted in two settlements. */
export function settledOperationIds(db: DatabaseSchema, employeeId: string): Set<string> {
  const used = new Set<string>();
  activeSettlements(db, employeeId).forEach(s => (s.salesLines || []).forEach(l => used.add(l.id)));
  return used;
}

/** Advances the employee still owes that were handed out on or before `upToIso` and are not in a closed month. */
export function openAdvancesFor(db: DatabaseSchema, employeeId: string, upToIso: string, exclude?: Iterable<string>): Advance[] {
  const upTo = Date.parse(upToIso);
  const used = settledAdvanceIds(db, employeeId);
  const skip = new Set(exclude || []);
  return (db.advances || [])
    .filter(a =>
      a.employeeId === employeeId &&
      a.status !== 'PENDING' &&
      Number(a.remainingAmount) > MONEY_EPS &&
      Date.parse(a.approvedAt || a.createdAt) <= upTo &&
      !used.has(a.id) &&
      !skip.has(a.id))
    .sort((a, b) => Date.parse(a.approvedAt || a.createdAt) - Date.parse(b.approvedAt || b.createdAt));
}

export interface PeriodSales {
  total: number;
  clientsCount: number;
  linesCount: number;
  /** Every job of the period, oldest first: the itemised proof behind the total. */
  lines: SettledSaleLine[];
}

/** The services he recorded in the period (the sale price is the snapshot saved with the sale). */
export function salesIn(db: DatabaseSchema, employeeId: string, start: string, end: string): PeriodSales {
  const from = Date.parse(start);
  const to = Date.parse(end);
  // A job already paid in a closed settlement is never counted again, whatever the date range says.
  const paid = settledOperationIds(db, employeeId);
  const ops = (db.operations || [])
    .filter(o => o.employeeId === employeeId && o.createdAt && !paid.has(o.id) && Date.parse(o.createdAt) >= from && Date.parse(o.createdAt) <= to)
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  return {
    total: round2(ops.reduce((s, o) => s + (Number(o.amount) || 0), 0)),
    clientsCount: new Set(ops.map(o => o.invoiceId || o.id)).size,
    linesCount: ops.length,
    lines: ops.map(o => ({ id: o.id, date: o.createdAt, name: o.serviceName, amount: round2(Number(o.amount) || 0) })),
  };
}

/** Earliest month with any activity for the employee (sales or advances), or null. */
export function firstActivityMonth(db: DatabaseSchema, employeeId: string): string | null {
  const keys: string[] = [];
  (db.operations || []).forEach(o => {
    if (o.employeeId === employeeId && o.createdAt) {
      const k = monthKeyOf(o.createdAt);
      if (k) keys.push(k);
    }
  });
  (db.advances || []).forEach(a => {
    if (a.employeeId === employeeId) {
      const k = monthKeyOf(a.approvedAt || a.createdAt);
      if (k) keys.push(k);
    }
  });
  if (keys.length === 0) return null;
  return keys.sort()[0];
}

/** The month that comes next in the chain: the one after the last closed month, or this month for a first settlement. */
export function nextMonthFor(db: DatabaseSchema, employeeId: string, now: Date = new Date()): string {
  const last = lastSettlement(db, employeeId);
  return last ? addMonths(last.periodKey, 1) : currentMonthKey(now);
}

/** Months that can be picked for an employee's FIRST settlement: from his first activity up to this month. */
export function firstSettlementMonths(db: DatabaseSchema, employeeId: string, now: Date = new Date()): string[] {
  const nowKey = currentMonthKey(now);
  const first = firstActivityMonth(db, employeeId) || nowKey;
  const out: string[] = [];
  let k = first > nowKey ? nowKey : first;
  let guard = 0;
  while (k <= nowKey && guard++ < 240) {
    out.push(k);
    k = addMonths(k, 1);
  }
  return out;
}

/** Months between two keys (exclusive of both ends), used to warn about skipped work. */
function monthsBetween(fromKey: string, toKey: string): string[] {
  const out: string[] = [];
  let k = addMonths(fromKey, 1);
  let guard = 0;
  while (k < toKey && guard++ < 240) {
    out.push(k);
    k = addMonths(k, 1);
  }
  return out;
}

// ---------------------------------------------------------------------------
// The numbers of one month (nothing is written here)
// ---------------------------------------------------------------------------

export interface SettlementInput {
  employeeId: string;
  monthKey: string;
  /** The percent to use this time. Missing = the employee's saved percent. */
  commissionPercent?: number | null;
  /** The cashier typed the earnings himself instead of the percent being applied. */
  earningsOverride?: number | null;
  /** Advances left out of this settlement on purpose (they stay owed). */
  excludeAdvanceIds?: string[];
  deductions?: Array<{ label: string; amount: number }>;
  /** What was actually handed over. Missing = the full net. */
  paidAmount?: number | null;
}

export interface SettlementPreview {
  employee: Employee;
  monthKey: string;
  periodStart: string;
  periodEnd: string;
  isFirst: boolean;
  sales: PeriodSales;
  /** Part of sales.total that was recorded after the previous month was closed (late entries). */
  lateSalesTotal: number;
  /** null = no percent agreed for this employee yet. */
  commissionPercent: number | null;
  /** Where that percent came from: the employee's own, the shop-wide one, or typed for this settlement. */
  commissionSource: 'EMPLOYEE' | 'GLOBAL' | 'TYPED' | null;
  earnings: number;
  earningsSource: 'SALES' | 'TYPED';
  openingCarry: number;
  advances: Advance[];
  advancesTotal: number;
  deductions: SettlementDeduction[];
  deductionsTotal: number;
  netPayable: number;
  paidAmount: number;
  carryForward: number;
  /** First settlement: months before the chosen one that already have work in them. */
  skippedMonths: string[];
  /** Set when this month cannot be settled as it stands. */
  blocked?: string;
}

export function buildPreview(db: DatabaseSchema, input: SettlementInput, now: Date = new Date()): SettlementPreview {
  const employee = (db.employees || []).find(e => e.id === input.employeeId);
  if (!employee) throw new Error('الموظف غير موجود');
  if (!isMonthKey(input.monthKey)) throw new Error('الشهر غير صحيح');

  const { start, end } = monthBounds(input.monthKey);
  const last = lastSettlement(db, employee.id);
  const isFirst = !last;
  // An extra settlement inside the month that is still open covers the days since the last close, up to now.
  const isRepeat = !!last && last.periodKey === input.monthKey;
  const periodStart = isRepeat ? last!.settledAt : start;
  const periodEnd = isRepeat ? now.toISOString() : end;
  // شغل اتسجل بعد ما الشهر اللي فات اتقفل وقبل ما يخلص: يتنقل للتصفية اللي جاية بدل ما يضيع
  // A repeat reads from the start of the month and relies on the paid-jobs exclusion, so nothing recorded
  // before the last close can be missed and nothing already paid can be counted twice.
  let sales = salesIn(db, employee.id, isRepeat ? start : periodStart, periodEnd);
  let lateSales: { total: number; lines: SettledSaleLine[] } = { total: 0, lines: [] };
  if (last && !isRepeat && Date.parse(last.settledAt) < Date.parse(last.periodEnd)) {
    const late = salesIn(db, employee.id, last.settledAt, last.periodEnd);
    if (late.linesCount > 0) {
      lateSales = { total: late.total, lines: late.lines };
      sales = {
        total: round2(sales.total + late.total),
        clientsCount: sales.clientsCount + late.clientsCount,
        linesCount: sales.linesCount + late.linesCount,
        lines: [...late.lines, ...sales.lines],
      };
    }
  }
  const openingCarry = last ? round2(Number(last.carryForward) || 0) : 0;

  // Order: the percent typed for this settlement (admin only) > the employee's own deal > the shop-wide percent.
  const typedPercent = input.commissionPercent === null || input.commissionPercent === undefined ? null : Number(input.commissionPercent);
  const globalPercent = typeof db.settings?.staffCommissionPercent === 'number' ? db.settings.staffCommissionPercent : null;
  const percent = typedPercent !== null
    ? typedPercent
    : typeof employee.commissionPercent === 'number'
      ? employee.commissionPercent
      : globalPercent;
  const percentSource: 'EMPLOYEE' | 'GLOBAL' | 'TYPED' | null =
    percent === null ? null : typedPercent !== null ? 'TYPED' : typeof employee.commissionPercent === 'number' ? 'EMPLOYEE' : 'GLOBAL';

  const typed = input.earningsOverride !== null && input.earningsOverride !== undefined;
  const earnings = typed
    ? round2(Number(input.earningsOverride))
    : percent === null
      ? 0
      : round2((sales.total * percent) / 100);

  const advances = openAdvancesFor(db, employee.id, end, input.excludeAdvanceIds);
  const advancesTotal = round2(advances.reduce((s, a) => s + (Number(a.remainingAmount) || 0), 0));

  const deductions: SettlementDeduction[] = (input.deductions || [])
    .map(d => ({ id: generateId('ded'), label: (d.label || '').trim() || 'خصم', amount: round2(Number(d.amount)) }))
    .filter(d => Number.isFinite(d.amount) && d.amount > MONEY_EPS);
  const deductionsTotal = round2(deductions.reduce((s, d) => s + d.amount, 0));

  const netPayable = round2(earnings + openingCarry - advancesTotal - deductionsTotal);
  const paidAmount =
    input.paidAmount === null || input.paidAmount === undefined
      ? Math.max(0, netPayable)
      : round2(Number(input.paidAmount));
  const carryForward = round2(netPayable - (Number.isFinite(paidAmount) ? paidAmount : 0));

  const nowKey = currentMonthKey(now);
  let blocked: string | undefined;
  if (input.monthKey > nowKey) blocked = 'مينفعش تصفّي شهر لسه ما جاش';
  else if (isRepeat && sales.total <= MONEY_EPS && advances.length === 0 && deductions.length === 0) blocked = 'مفيش شغل جديد للموظف من آخر تصفية، فمفيش حاجة تتصفّى';
  else if (typed && !Number.isFinite(Number(input.earningsOverride))) blocked = 'المستحقات المكتوبة غير صحيحة';
  else if (!typed && percent === null) blocked = 'الموظف ملوش نسبة محفوظة، والأدمن ماحددش نسبة عامة للموظفين. حدد نسبة من الإعدادات أو من حساب الموظف';
  else if (percent !== null && (percent < 0 || percent > 100)) blocked = 'النسبة لازم تكون بين 0 و 100';
  else if (!Number.isFinite(paidAmount) || paidAmount < 0) blocked = 'المبلغ المدفوع غير صحيح';
  else if (netPayable < -MONEY_EPS && paidAmount > MONEY_EPS) blocked = 'مفيش مستحقات له الشهر ده، اللي عليه بيتنقل للشهر الجديد';
  else if (netPayable >= -MONEY_EPS && paidAmount > netPayable + MONEY_EPS) blocked = `المدفوع أكبر من الصافي المستحق (${netPayable})`;

  const skippedMonths = isFirst ? monthsBetween(firstActivityMonth(db, employee.id) || input.monthKey, input.monthKey) : [];

  return {
    employee,
    monthKey: input.monthKey,
    periodStart,
    periodEnd,
    isFirst,
    sales,
    lateSalesTotal: lateSales.total,
    commissionPercent: percent,
    commissionSource: percentSource,
    earnings,
    earningsSource: typed ? 'TYPED' : 'SALES',
    openingCarry,
    advances,
    advancesTotal,
    deductions,
    deductionsTotal,
    netPayable,
    paidAmount: Number.isFinite(paidAmount) ? paidAmount : 0,
    carryForward,
    skippedMonths,
    blocked,
  };
}

// ---------------------------------------------------------------------------
// Writing a closed month (one atomic save)
// ---------------------------------------------------------------------------

export interface SettleInput extends SettlementInput {
  note?: string;
  /** Save the percent used here as the employee's default (checked by default in the screen). */
  savePercentOnEmployee?: boolean;
}

export function settle(actor: Actor, input: SettleInput): EmployeeSettlement {
  requireKnownActor(actor);
  requireCashierDesk(actor);
  requireCashierRoleOpen(actor);

  const db = dbStorage.getDb();
  const employee = (db.employees || []).find(e => e.id === input.employeeId);
  if (!employee) throw new Error('الموظف غير موجود');
  if (employee.jobRole === 'CASHIER') throw new Error('التصفية لحساب الحلاقين. الكاشير ملوش شغل ولا سلف.');
  if (!isMonthKey(input.monthKey)) throw new Error('الشهر غير صحيح');

  const nowKey = currentMonthKey();
  if (input.monthKey > nowKey) throw new Error('مينفعش تصفّي شهر لسه ما جاش');

  const last = lastSettlement(db, employee.id);
  if (last) {
    const expected = addMonths(last.periodKey, 1);
    // A second settlement in the month that is still open is allowed: it pays only what came after the last close.
    const isRepeat = input.monthKey === last.periodKey && input.monthKey === nowKey;
    if (input.monthKey === last.periodKey && !isRepeat) throw new Error(`شهر ${monthLabel(last.periodKey)} متصفّي بالفعل`);
    if (!isRepeat && input.monthKey < expected) throw new Error(`${monthLabel(input.monthKey)} قبل آخر شهر مقفول (${monthLabel(last.periodKey)}).`);
    if (!isRepeat && input.monthKey > expected) throw new Error(`الشهور بتتقفل بالترتيب: صفّي ${monthLabel(expected)} الأول.`);
  }

  const preview = buildPreview(db, input);
  if (preview.blocked) throw new Error(preview.blocked);

  // الأرقام اللي بتحدد الفلوس (النسبة والمستحقات المكتوبة) للأدمن بس.
  // الكاشير بيستخدم النسبة المحفوظة على الموظف زي ما هي.
  if (!isAdmin(actor)) {
    if (input.commissionPercent !== null && input.commissionPercent !== undefined) {
      throw new Error('نسبة الموظف محفوظة من الأدمن وما تتغيرش وقت التصفية. كلم الأدمن لو محتاجة تعديل.');
    }
    if (input.earningsOverride !== null && input.earningsOverride !== undefined) {
      throw new Error('تعديل المستحقات يدوياً للأدمن فقط');
    }
    if (input.savePercentOnEmployee) {
      throw new Error('تغيير نسبة الموظف للأدمن فقط');
    }
  }

  const nextSeq =
    maxSeq([...allSettlements(db).map(s => s.settlementNumber), ...(db.trash || []).map(t => t.record && t.record.settlementNumber)]) + 1;
  const settlementNumber = `SET-${String(nextSeq).padStart(4, '0')}`;

  const advanceLines: SettledAdvanceLine[] = preview.advances.map(a => ({
    id: a.id,
    advanceNumber: a.advanceNumber,
    date: a.approvedAt || a.createdAt,
    amount: round2(Number(a.remainingAmount) || 0),
  }));

  const record: EmployeeSettlement = {
    id: generateId('set'),
    settlementNumber,
    employeeId: employee.id,
    employeeName: employee.name,
    periodKey: input.monthKey,
    periodStart: preview.periodStart,
    periodEnd: preview.periodEnd,
    salesTotal: preview.sales.total,
    clientsCount: preview.sales.clientsCount,
    salesLines: preview.sales.lines,
    lateSalesTotal: preview.lateSalesTotal,
    commissionPercent: preview.commissionPercent ?? 0,
    commissionSource: preview.commissionSource ?? undefined,
    earnings: preview.earnings,
    earningsSource: preview.earningsSource,
    openingCarry: preview.openingCarry,
    advances: advanceLines,
    advanceIds: advanceLines.map(a => a.id),
    advancesTotal: preview.advancesTotal,
    deductions: preview.deductions,
    deductionsTotal: preview.deductionsTotal,
    netPayable: preview.netPayable,
    paidAmount: preview.paidAmount,
    carryForward: preview.carryForward,
    settledAt: new Date().toISOString(),
    settledByUserId: actor?.id || '',
    settledByName: (actor as { displayName?: string })?.displayName || (actor?.role === 'ADMIN' ? 'الأدمن' : 'الكاشير'),
    settledByRole: (actor?.role || 'ADMIN') as EmployeeSettlement['settledByRole'],
    note: input.note?.trim() || undefined,
  };

  const who = { role: record.settledByRole, id: record.settledByUserId, displayName: record.settledByName };

  // ONE write: the closed month, the employee's saved percent, the audit line.
  dbStorage.updateDb(d => {
    if (!Array.isArray(d.settlements)) d.settlements = [];
    d.settlements.unshift(record);
    if (input.savePercentOnEmployee && preview.commissionPercent !== null) {
      const emp = (d.employees || []).find(e => e.id === employee.id);
      if (emp) emp.commissionPercent = preview.commissionPercent;
    }
    writeAudit(
      d,
      who,
      'SETTLE',
      `تصفية ${record.employeeName} لشهر ${monthLabel(record.periodKey)}: صافي ${record.netPayable} · مدفوع ${record.paidAmount}`
    );
  });

  return record;
}

/** The admin cancels a wrong settlement. Nothing is deleted: it stays in the archive marked as voided. */
export function voidSettlement(actor: Actor, settlementId: string, note: string): void {
  requireAdmin(actor);
  const db = dbStorage.getDb();
  const record = allSettlements(db).find(s => s.id === settlementId);
  if (!record) throw new Error('التصفية غير موجودة');
  if (record.voided) throw new Error('التصفية ملغاة بالفعل');
  const last = lastSettlement(db, record.employeeId);
  if (!last || last.id !== record.id) {
    throw new Error('مينفعش تلغي تصفية قديمة وفيه تصفيات بعدها. الصحّح في الشهر الحالي.');
  }
  const who = { role: (actor?.role || 'ADMIN') as EmployeeSettlement['settledByRole'], id: actor?.id || '', displayName: actor?.displayName || 'الأدمن' };
  dbStorage.updateDb(d => {
    const r = (d.settlements || []).find(s => s.id === settlementId);
    if (!r) return;
    r.voided = true;
    r.voidedAt = new Date().toISOString();
    r.voidedByUserId = who.id;
    r.voidedByName = who.displayName;
    r.voidNote = note?.trim() || undefined;
    writeAudit(d, who, 'SETTLE_VOID', `إلغاء تصفية ${r.employeeName} لشهر ${monthLabel(r.periodKey)}${r.voidNote ? ` (${r.voidNote})` : ''}`);
  });
}

// ---------------------------------------------------------------------------
// Who needs settling
// ---------------------------------------------------------------------------

export interface SettlementNeed {
  employee: Employee;
  lastMonth: string | null;
  nextMonth: string;
  state: 'due' | 'overdue' | 'up-to-date';
  carried: number;
  openAdvances: number;
  hasActivity: boolean;
  monthsLate: number;
}

/** Every barber's standing: settled up to date, due this month, or a month (or more) behind. */
export function settlementNeeds(db: DatabaseSchema, now: Date = new Date()): SettlementNeed[] {
  const nowKey = currentMonthKey(now);
  const out: SettlementNeed[] = [];
  (db.employees || [])
    .filter(e => e.jobRole !== 'CASHIER' && (!e.isOwner || db.settings?.adminAsEmployee === true))
    .forEach(employee => {
      const last = lastSettlement(db, employee.id);
      const nextMonth = last ? addMonths(last.periodKey, 1) : nowKey;
      const { start, end } = monthBounds(nextMonth);
      const sales = salesIn(db, employee.id, start, end);
      const open = openAdvancesFor(db, employee.id, end);
      const openAdvances = round2(open.reduce((s, a) => s + (Number(a.remainingAmount) || 0), 0));
      const state: SettlementNeed['state'] = nextMonth > nowKey ? 'up-to-date' : nextMonth < nowKey ? 'overdue' : 'due';
      out.push({
        employee,
        lastMonth: last ? last.periodKey : null,
        nextMonth,
        state,
        carried: last ? round2(Number(last.carryForward) || 0) : 0,
        openAdvances,
        hasActivity: sales.total > MONEY_EPS || openAdvances > MONEY_EPS,
        monthsLate: state === 'overdue' ? Math.max(1, monthsDiff(nextMonth, nowKey)) : 0,
      });
    });
  const rank = { overdue: 0, due: 1, 'up-to-date': 2 } as const;
  return out.sort((a, b) => rank[a.state] - rank[b.state] || a.nextMonth.localeCompare(b.nextMonth) || a.employee.name.localeCompare(b.employee.name));
}

function monthsDiff(fromKey: string, toKey: string): number {
  const [fy, fm] = fromKey.split('-').map(Number);
  const [ty, tm] = toKey.split('-').map(Number);
  return (ty - fy) * 12 + (tm - fm);
}

export interface SettlementStats {
  paidThisMonth: number;
  settledThisMonth: number;
  owedToEmployees: number;
  owedByEmployees: number;
  needsSettlement: number;
}

export function settlementStats(db: DatabaseSchema, now: Date = new Date()): SettlementStats {
  const monthKey = currentMonthKey(now);
  const active = activeSettlements(db);
  const thisMonth = active.filter(s => monthKeyOf(s.settledAt) === monthKey);
  const latestPerEmployee = new Map<string, EmployeeSettlement>();
  active.forEach(s => {
    const cur = latestPerEmployee.get(s.employeeId);
    if (!cur || s.periodKey > cur.periodKey || (s.periodKey === cur.periodKey && Date.parse(s.settledAt) > Date.parse(cur.settledAt))) {
      latestPerEmployee.set(s.employeeId, s);
    }
  });
  let owedToEmployees = 0;
  let owedByEmployees = 0;
  latestPerEmployee.forEach(s => {
    if (s.carryForward > MONEY_EPS) owedToEmployees += s.carryForward;
    else if (s.carryForward < -MONEY_EPS) owedByEmployees += -s.carryForward;
  });
  return {
    paidThisMonth: round2(thisMonth.reduce((t, s) => t + (Number(s.paidAmount) || 0), 0)),
    settledThisMonth: thisMonth.length,
    owedToEmployees: round2(owedToEmployees),
    owedByEmployees: round2(owedByEmployees),
    needsSettlement: settlementNeeds(db, now).filter(n => n.state !== 'up-to-date').length,
  };
}

/** Closed months of one employee, newest first (voided ones included: the archive shows everything). */
export function settlementsOf(db: DatabaseSchema, employeeId: string): EmployeeSettlement[] {
  return allSettlements(db)
    .filter(s => s.employeeId === employeeId)
    .sort((a, b) => b.periodKey.localeCompare(a.periodKey) || b.settledAt.localeCompare(a.settledAt));
}

/** Every closed month, newest period first; voided rows kept at the end of their own employee's list. */
export function allSettlementsSorted(db: DatabaseSchema): EmployeeSettlement[] {
  return [...allSettlements(db)].sort(
    (a, b) => b.periodKey.localeCompare(a.periodKey) || b.settledAt.localeCompare(a.settledAt)
  );
}
