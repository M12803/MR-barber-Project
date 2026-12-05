import { DatabaseSchema } from '../types';
import { isToday } from '../lib/utils';
import { invoiceDiscounts, repaymentEvents } from './reportService';
import { listInvoices } from './invoiceService';

/** Today's figures for the cashier dashboard. Cash in/out follow the same rules as the drawer in the reports. */
export function todayFigures(db: DatabaseSchema) {
  const ops = db.operations.filter(o => isToday(o.createdAt));
  const moves = (db.stockMovements || []).filter(m => !m.isVoided && isToday(m.createdAt));
  const servicesSales = ops.reduce((s, o) => s + o.amount, 0);
  const goodsSales = moves.reduce((s, m) => s + (m.type === 'SALE' ? m.total : m.type === 'RETURN' ? -m.total : 0), 0); // returns come off the day's sales
  const purchases = moves.filter(m => m.type === 'PURCHASE').reduce((s, m) => s + m.total, 0);
  const discounts = invoiceDiscounts(db, isToday);
  const repaid = db.advances.filter(a => a.status !== 'PENDING').reduce((t, a) => t + repaymentEvents(a).filter(r => isToday(r.date)).reduce((x, r) => x + r.amount, 0), 0);
  const advances = db.advances.filter(a => a.status !== 'PENDING' && isToday(a.approvedAt || a.createdAt)).reduce((s, a) => s + a.amount, 0);
  const expenses = (db.expenses || []).filter(e => isToday(e.createdAt)).reduce((s, e) => s + e.amount, 0);
  const sales = servicesSales + goodsSales;
  const cashIn = sales - discounts + repaid;
  const cashOut = purchases + advances + expenses;
  return {
    sales,
    servicesSales,
    goodsSales,
    discounts,
    invoiceCount: listInvoices(db).filter(i => isToday(i.createdAt)).length,
    cashIn,
    cashOut,
    expenses,
    advances,
    purchases,
    repaid,
    net: cashIn - cashOut,
  };
}
