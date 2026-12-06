import * as XLSX from 'xlsx';
import { dbStorage } from '../lib/db/storage';
import type { Advance } from '../types';
import { formatDateTime, isToday, localDateKey, localMonthKey, countCustomers } from '../lib/utils';
import { sumProductSales, sumProductPurchases } from './productService';
import { staffOf } from '../lib/staff';

export interface DashboardSummary {
  todayRevenue: number;
  todayClients: number;
  todayAdvances: number;
  todayExpenses: number;
  activeEmployees: number;
  drawerNetCash: number;
  todayProductSales: number;
  todayProductPurchases: number;
}

export interface EmployeeReportItem {
  id: string;
  name: string;
  clientsCount: number;
  totalRevenue: number;
  advancesTaken: number;
  advancesRemaining: number;
  netContribution: number;
}

export interface DailyFinancialRecord {
  date: string; // YYYY-MM-DD
  dayName: string; // الجمعة, السبت, etc.
  formattedDate: string;
  clientsCount: number;
  revenue: number;
  advancesTaken: number;
  advancesRepaid: number;
  expenses: number;
  productSales: number;
  productPurchases: number;
  /** Cash handed to employees in monthly settlements that day (out of the drawer). */
  settlementsPaid: number;
  netDrawerCash: number;
  topEmployeeName: string;
  operationsCount: number;
  employeeBreakdown: Array<{
    name: string;
    clientsCount: number;
    revenue: number;
  }>;
}

export interface PeriodReport {
  period: 'today' | 'week' | 'month' | 'all';
  totalClients: number;
  totalRevenue: number;
  totalAdvancesTaken: number;
  totalAdvancesRepaid: number;
  remainingAdvancesDebt: number;
  totalExpenses: number;
  drawerNetMovement: number;
  productSales: number;
  productPurchases: number;
  /** Cash paid out in employee settlements in this period. */
  settlementsPaid: number;
  serviceCounts: Record<string, { count: number; total: number }>;
  employeeRanking: EmployeeReportItem[];
}

type Period = 'today' | 'week' | 'month' | 'all';

/** Only advances the admin approved (or the cashier/admin handed out) count as cash out of the drawer. */
const isCounted = (a: Advance) => a.status !== 'PENDING';
/** The day the advance cash left the drawer (approval day; older data without it keeps the request day). */
const advDate = (a: Advance) => a.approvedAt || a.createdAt;

/** Every repayment with the day the cash came back. Old data with a repaid total but no events stays on the advance's own date. */
export function repaymentEvents(a: Advance): Array<{ date: string; amount: number }> {
  const h = (a.repaymentHistory || []).filter(r => r && Number.isFinite(r.amount)).map(r => ({ date: r.date, amount: r.amount }));
  const left = (a.repaidAmount || 0) - h.reduce((t, r) => t + r.amount, 0);
  return left > 0.0001 ? [...h, { date: a.createdAt, amount: left }] : h;
}

function inPeriod(iso: string, period: Period, now: Date): boolean {
  if (period === 'all') return true;
  if (period === 'today') return isToday(iso);
  if (period === 'week') return new Date(iso) >= new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  return localMonthKey(iso) === localMonthKey(now.toISOString());
}

export const reportService = {
  getDashboardSummary(): DashboardSummary {
    const db = dbStorage.getDb();

    const todayOps = db.operations.filter(o => isToday(o.createdAt));
    const todayRevenue = todayOps.reduce((sum, o) => sum + o.amount, 0);
    const todayClients = countCustomers(todayOps);

    const todayAdvancesList = db.advances.filter(a => isCounted(a) && isToday(advDate(a)));
    const todayAdvances = todayAdvancesList.reduce((sum, a) => sum + a.amount, 0);

    const todayExpensesList = (db.expenses || []).filter(e => isToday(e.createdAt));
    const todayExpenses = todayExpensesList.reduce((sum, e) => sum + e.amount, 0);

    const activeEmployees = staffOf(db).filter(e => e.isActive && e.jobRole !== 'CASHIER').length;

    // Drawer net cash: Revenue from haircuts - advances taken + advances repaid - shop expenses
    const allRevenue = db.operations.reduce((s, o) => s + o.amount, 0);
    const allAdvancesTaken = db.advances.filter(isCounted).reduce((s, a) => s + a.amount, 0);
    const allAdvancesRepaid = db.advances.filter(isCounted).reduce((s, a) => s + a.repaidAmount, 0);
    const allExpenses = (db.expenses || []).reduce((s, e) => s + e.amount, 0);
    const allMovements = db.stockMovements || [];
    // Product sales go IN the same drawer, product purchases come OUT of it
    const allSettlementsPaid = (db.settlements || [])
      .filter(s => !s.voided)
      .reduce((t, s) => t + (Number(s.paidAmount) || 0), 0);
    // Monthly employee settlements are cash out of the same drawer.
    const drawerNetCash =
      allRevenue - allAdvancesTaken + allAdvancesRepaid - allExpenses +
      sumProductSales(allMovements) - sumProductPurchases(allMovements) - allSettlementsPaid;
    const todayMovements = allMovements.filter(m => isToday(m.createdAt));

    return {
      todayRevenue,
      todayClients,
      todayAdvances,
      todayExpenses,
      activeEmployees,
      drawerNetCash,
      todayProductSales: sumProductSales(todayMovements),
      todayProductPurchases: sumProductPurchases(todayMovements),
    };
  },

  getPeriodReport(period: 'today' | 'week' | 'month' | 'all'): PeriodReport {
    const db = dbStorage.getDb();
    const now = new Date();
    const filteredOps = db.operations.filter(op => inPeriod(op.createdAt, period, now));

    const totalClients = countCustomers(filteredOps);
    const totalRevenue = filteredOps.reduce((s, o) => s + o.amount, 0);

    // Service breakdown
    // Grouped by serviceId when the sale has one (so a renamed service stays one row, labelled with
    // its current name); older sales without an id are grouped by their saved name.
    const byKey: Record<string, { label: string; count: number; total: number }> = {};
    filteredOps.forEach(op => {
      const key = op.serviceId ? `id:${op.serviceId}` : `name:${op.serviceName}`;
      const label = (op.serviceId && db.services.find(s => s.id === op.serviceId)?.name) || op.serviceName;
      if (!byKey[key]) byKey[key] = { label, count: 0, total: 0 };
      byKey[key].count += 1;
      byKey[key].total += op.amount;
    });
    const serviceCounts: Record<string, { count: number; total: number }> = {};
    Object.values(byKey).forEach(v => {
      const cur = serviceCounts[v.label] || { count: 0, total: 0 };
      serviceCounts[v.label] = { count: cur.count + v.count, total: cur.total + v.total };
    });

    const filteredAdvances = db.advances.filter(adv => isCounted(adv) && inPeriod(advDate(adv), period, now));

    const totalAdvancesTaken = filteredAdvances.reduce((s, a) => s + a.amount, 0);
    // repayments count on the day the cash came back, not on the day the advance was given
    const totalAdvancesRepaid = db.advances.filter(isCounted).reduce((t, a) => t + repaymentEvents(a).filter(r => inPeriod(r.date, period, now)).reduce((x, r) => x + r.amount, 0), 0);
    const remainingAdvancesDebt = filteredAdvances.reduce((s, a) => s + a.remainingAmount, 0);

    const filteredExpenses = (db.expenses || []).filter(exp => inPeriod(exp.createdAt, period, now));

    const totalExpenses = filteredExpenses.reduce((s, e) => s + e.amount, 0);
    const filteredMovements = (db.stockMovements || []).filter(m => inPeriod(m.createdAt, period, now));
    const productSales = sumProductSales(filteredMovements);
    const productPurchases = sumProductPurchases(filteredMovements);
    const settlementsPaid = (db.settlements || [])
      .filter(s => !s.voided && inPeriod(s.settledAt, period, now))
      .reduce((t, s) => t + (Number(s.paidAmount) || 0), 0);
    const drawerNetMovement =
      totalRevenue - totalAdvancesTaken + totalAdvancesRepaid - totalExpenses + productSales - productPurchases - settlementsPaid;

    // Employee ranking & performance
    const employeeRanking: EmployeeReportItem[] = staffOf(db).filter(e => e.jobRole !== 'CASHIER').map(emp => {
      const empOps = filteredOps.filter(o => o.employeeId === emp.id);
      const clientsCount = countCustomers(empOps);
      const empRev = empOps.reduce((s, o) => s + o.amount, 0);

      const empAdvs = filteredAdvances.filter(a => a.employeeId === emp.id);
      const advTaken = empAdvs.reduce((s, a) => s + a.amount, 0);
      const advRemaining = empAdvs.reduce((s, a) => s + a.remainingAmount, 0);

      return {
        id: emp.id,
        name: emp.name,
        clientsCount,
        totalRevenue: empRev,
        advancesTaken: advTaken,
        advancesRemaining: advRemaining,
        netContribution: empRev - advRemaining,
      };
    });

    // Sort by revenue & client count descending
    employeeRanking.sort((a, b) => b.totalRevenue - a.totalRevenue || b.clientsCount - a.clientsCount);

    return {
      period,
      totalClients,
      totalRevenue,
      totalAdvancesTaken,
      totalAdvancesRepaid,
      remainingAdvancesDebt,
      totalExpenses,
      drawerNetMovement,
      productSales,
      productPurchases,
      settlementsPaid,
      serviceCounts,
      employeeRanking,
    };
  },

  exportToExcel(period: 'today' | 'week' | 'month' | 'all'): void {
    const report = this.getPeriodReport(period);
    const db = dbStorage.getDb();
    const wb = XLSX.utils.book_new();

    // 1. Summary Sheet
    const summaryData = [
      { 'البيان': 'اسم الصالون', 'القيمة': db.settings.shopName },
      { 'البيان': 'تاريخ التقرير', 'القيمة': formatDateTime(new Date().toISOString()) },
      { 'البيان': 'الفترة المحددة', 'القيمة': period === 'today' ? 'اليوم' : period === 'week' ? 'هذا الأسبوع' : period === 'month' ? 'هذا الشهر' : 'الكل' },
      { 'البيان': 'إجمالي العملاء', 'القيمة': report.totalClients },
      { 'البيان': 'إجمالي إيراد الحلاقة (جنيه)', 'القيمة': report.totalRevenue },
      { 'البيان': 'إجمالي السلف المأخوذة من الدرج (جنيه)', 'القيمة': report.totalAdvancesTaken },
      { 'البيان': 'إجمالي السلف المستردة للدرج (جنيه)', 'القيمة': report.totalAdvancesRepaid },
      { 'البيان': 'متبقي السلف كمديونية (جنيه)', 'القيمة': report.remainingAdvancesDebt },
      { 'البيان': 'إجمالي مصاريف ومستلزمات المحل (جنيه)', 'القيمة': report.totalExpenses },
      { 'البيان': 'مبيعات المنتجات للزبائن (جنيه)', 'القيمة': report.productSales },
      { 'البيان': 'مشتريات المنتجات للمخزن (جنيه)', 'القيمة': report.productPurchases },
      { 'البيان': 'صافي حركة درج المحل (جنيه)', 'القيمة': report.drawerNetMovement },
      { 'البيان': 'المدفوع في تصفيات الموظفين (جنيه)', 'القيمة': report.settlementsPaid },
    ];
    const wsSummary = XLSX.utils.json_to_sheet(summaryData);
    XLSX.utils.book_append_sheet(wb, wsSummary, 'ملخص_الحسابات');

    // 2. Barbers Performance Sheet
    const staffData = report.employeeRanking.map((emp, idx) => ({
      'الترتيب': idx + 1,
      'اسم الموظف': emp.name,
      'عدد العملاء': emp.clientsCount,
      'إجمالي الدخل المحصل': emp.totalRevenue,
      'السلف المأخوذة': emp.advancesTaken,
      'المتبقي من السلف': emp.advancesRemaining,
    }));
    const wsStaff = XLSX.utils.json_to_sheet(staffData);
    XLSX.utils.book_append_sheet(wb, wsStaff, 'أداء_الموظفين');

    // 3. Operations Sheet
    const opsData = db.operations.map(o => ({
      'رقم العملية': o.operationNumber,
      'التاريخ': formatDateTime(o.createdAt),
      'الموظف': o.employeeName,
      'نوع الحلاقة': o.serviceName,
      'المبلغ': o.amount,
      'ملاحظات': o.notes || '',
      'تعديل بواسطة الأدمن': o.isModifiedByAdmin ? `نعم (${o.adminModificationNote || ''})` : 'لا',
    }));
    const wsOps = XLSX.utils.json_to_sheet(opsData);
    XLSX.utils.book_append_sheet(wb, wsOps, 'سجل_الحلاقة');

    // 4. Advances Sheet
    const advData = db.advances.map(a => ({
      'كود السلفة': a.advanceNumber,
      'تاريخ السلفة': formatDateTime(a.createdAt),
      'الموظف': a.employeeName,
      'المبلغ الأصلي': a.amount,
      'المبلغ المسترد': a.repaidAmount,
      'المتبقي': a.remainingAmount,
      'سبب السلفة': a.reason,
      'الحالة': a.status === 'PENDING' ? 'بانتظار المراجعة' : a.status === 'APPROVED' ? 'معتمدة' : a.status === 'PARTIALLY_REPAID' ? 'سداد جزئي' : 'مسددة بالكامل',
    }));
    const wsAdv = XLSX.utils.json_to_sheet(advData);
    XLSX.utils.book_append_sheet(wb, wsAdv, 'سجل_السلف');

    // 5. Expenses Sheet
    const expData = (db.expenses || []).map(e => ({
      'كود المصروف': e.expenseNumber,
      'التاريخ والوقت': formatDateTime(e.createdAt),
      'اسم الصنف / المستلزمات': e.itemName,
      'المبلغ (جنيه)': e.amount,
      'الكمية': e.quantity || '',
      'التصنيف': e.category || '',
      'المشتري / المسجل': e.recordedByName,
      'ملاحظات': e.notes || '',
    }));
    const wsExp = XLSX.utils.json_to_sheet(expData);
    XLSX.utils.book_append_sheet(wb, wsExp, 'سجل_المصاريف_والمستلزمات');

    // 6. Daily Financial Breakdown Sheet (الإيراد اليومي بالتاريخ)
    const dailyRecords = this.getDailyFinancialRecords(period);
    const dailyData = dailyRecords.map(d => ({
      'التاريخ': d.date,
      'اليوم': d.dayName,
      'عدد الزبائن': d.clientsCount,
      'إيراد الحلاقة (جنيه)': d.revenue,
      'السلف المسحوبة (جنيه)': d.advancesTaken,
      'السلف المستردة (جنيه)': d.advancesRepaid,
      'مصاريف ومستلزمات (جنيه)': d.expenses,
      'مبيعات منتجات (جنيه)': d.productSales,
      'مشتريات منتجات (جنيه)': d.productPurchases,
      'تصفيات موظفين مدفوعة (جنيه)': d.settlementsPaid,
      'صافي حركة الدرج (جنيه)': d.netDrawerCash,
      'أعلى حلاق إيراداً': d.topEmployeeName,
    }));
    const wsDaily = XLSX.utils.json_to_sheet(dailyData);
    XLSX.utils.book_append_sheet(wb, wsDaily, 'الإيراد_اليومي_بالتاريخ');

    // 7. Inventory sheets
    const stockData = (db.products || []).map(p => ({
      'المنتج': p.name,
      'الكمية الحالية': p.stock,
      'سعر البيع': p.salePrice,
      'آخر سعر شراء': p.costPrice,
      'قيمة المخزون بسعر الشراء': p.stock * p.costPrice,
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(stockData), 'المخزون');
    const moveData = (db.stockMovements || []).map(m => ({
      'الكود': m.movementNumber,
      'التاريخ': formatDateTime(m.createdAt),
      'النوع': m.type === 'SALE' ? 'بيع' : m.type === 'PURCHASE' ? 'شراء' : m.type === 'RETURN' ? 'مرتجع' : 'تسوية',
      'المنتج': m.productName,
      'الكمية': m.signedQuantity,
      'سعر الوحدة': m.unitPrice,
      'الإجمالي': m.total,
      'العميل / المورد': m.partyName || '',
      'المسجل': m.recordedByName,
      'ملغاة': m.isVoided ? 'نعم' : 'لا',
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(moveData), 'حركة_المخزون');

    // 8. Employee settlements (closed months)
    const settleData = (db.settlements || [])
      .slice()
      .sort((a, b) => b.periodKey.localeCompare(a.periodKey) || b.settledAt.localeCompare(a.settledAt))
      .map(s => ({
        'الكود': s.settlementNumber,
        'الموظف': s.employeeName,
        'الشهر': s.periodKey,
        'من': s.periodStart.slice(0, 10),
        'إلى': s.periodEnd.slice(0, 10),
        'إجمالي شغله': s.salesTotal,
        'النسبة %': s.commissionPercent,
        'مستحقاته': s.earnings,
        'رصيد مرحّل': s.openingCarry,
        'السلف المخصومة': s.advancesTotal,
        'الخصومات': s.deductionsTotal,
        'الصافي': s.netPayable,
        'المدفوع': s.paidAmount,
        'المتنقل للشهر الجديد': s.carryForward,
        'الحالة': s.voided ? 'ملغاة' : 'مقفولة',
        'نفّذها': s.settledByName,
        'تاريخ التصفية': formatDateTime(s.settledAt),
      }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(settleData), 'تصفيات_الموظفين');

    const dateStr = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(wb, `تقرير_الصالون_${period}_${dateStr}.xlsx`);
  },

  getDailyFinancialRecords(
    period: 'today' | 'week' | 'month' | 'all' | 'custom' = 'all',
    customDate?: string
  ): DailyFinancialRecord[] {
    const db = dbStorage.getDb();
    const now = new Date();
    const todayStr = localDateKey(now.toISOString());
    const currentMonthStr = todayStr.slice(0, 7);
    const oneWeekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

    // Collect all distinct dates from operations, advances, expenses + today
    const dateSet = new Set<string>();
    dateSet.add(todayStr);
    db.operations.forEach(o => {
      if (o.createdAt) dateSet.add(localDateKey(o.createdAt));
    });
    db.advances.forEach(a => {
      if (advDate(a)) dateSet.add(localDateKey(advDate(a)));
    });
    db.advances.filter(isCounted).forEach(a => repaymentEvents(a).forEach(r => { if (r.date) dateSet.add(localDateKey(r.date)); }));
    (db.expenses || []).forEach(e => {
      if (e.createdAt) dateSet.add(localDateKey(e.createdAt));
    });
    (db.stockMovements || []).forEach(m => {
      if (m.createdAt) dateSet.add(localDateKey(m.createdAt));
    });
    (db.settlements || []).forEach(s => {
      if (!s.voided && s.settledAt) dateSet.add(localDateKey(s.settledAt));
    });

    const dayNamesArabic = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

    const sortedDates = Array.from(dateSet).sort().reverse();

    const filteredDates = sortedDates.filter(dStr => {
      if (period === 'today') return dStr === todayStr;
      if (period === 'custom' && customDate) return dStr === customDate;
      if (period === 'week') {
        const d = new Date(dStr + 'T12:00:00');
        return d >= oneWeekAgo;
      }
      if (period === 'month') {
        return dStr.startsWith(currentMonthStr);
      }
      return true; // 'all'
    });

    return filteredDates.map(dStr => {
      const d = new Date(dStr + 'T12:00:00');
      const dayName = isNaN(d.getTime()) ? '' : dayNamesArabic[d.getDay()];

      const ops = db.operations.filter(o => o.createdAt && localDateKey(o.createdAt) === dStr);
      const advs = db.advances.filter(a => isCounted(a) && advDate(a) && localDateKey(advDate(a)) === dStr);
      const exps = (db.expenses || []).filter(e => e.createdAt && localDateKey(e.createdAt) === dStr);

      const revenue = ops.reduce((sum, o) => sum + o.amount, 0);
      const clientsCount = countCustomers(ops);
      const advancesTaken = advs.reduce((sum, a) => sum + a.amount, 0);
      const advancesRepaid = db.advances.filter(isCounted).reduce((t, a) => t + repaymentEvents(a).filter(r => r.date && localDateKey(r.date) === dStr).reduce((x, r) => x + r.amount, 0), 0);
      const expenses = exps.reduce((sum, e) => sum + e.amount, 0);
      const dayMoves = (db.stockMovements || []).filter(m => m.createdAt && localDateKey(m.createdAt) === dStr);
      const productSales = sumProductSales(dayMoves);
      const productPurchases = sumProductPurchases(dayMoves);
      const settlementsPaid = (db.settlements || [])
        .filter(s => !s.voided && s.settledAt && localDateKey(s.settledAt) === dStr)
        .reduce((t, s) => t + (Number(s.paidAmount) || 0), 0);
      const netDrawerCash = revenue - advancesTaken + advancesRepaid - expenses + productSales - productPurchases - settlementsPaid;

      // Group by employee for this date
      const empMap: Record<string, { name: string; clientsCount: number; revenue: number; seen: Set<string> }> = {};
      ops.forEach(o => {
        const key = o.employeeId || `name:${o.employeeName}`;
        if (!empMap[key]) {
          empMap[key] = { name: db.employees.find(e => e.id === o.employeeId)?.name || o.employeeName, clientsCount: 0, revenue: 0, seen: new Set() };
        }
        if (!empMap[key].seen.has(o.invoiceId || o.id)) {
          empMap[key].seen.add(o.invoiceId || o.id);
          empMap[key].clientsCount += 1;
        }
        empMap[key].revenue += o.amount;
      });

      const employeeBreakdown = Object.values(empMap)
        .map(data => ({
          name: data.name,
          clientsCount: data.clientsCount,
          revenue: data.revenue,
        }))
        .sort((a, b) => b.revenue - a.revenue);

      const topEmployeeName = employeeBreakdown.length > 0 ? employeeBreakdown[0].name : '-';

      return {
        date: dStr,
        dayName,
        formattedDate: dStr,
        clientsCount,
        revenue,
        advancesTaken,
        advancesRepaid,
        expenses,
        productSales,
        productPurchases,
        settlementsPaid,
        netDrawerCash,
        topEmployeeName,
        operationsCount: ops.length,
        employeeBreakdown,
      };
    });
  },
};
