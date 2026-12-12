// ============================================================================
// MOHAMED RAMSHAN - BARBER SHOP MANAGEMENT SYSTEM
// Simple, Focused & Robust Data Models (Core Salon Essentials)
// ============================================================================

export type UserRole = 'ADMIN' | 'EMPLOYEE' | 'CASHIER';

export interface User {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  employeeId?: string;
  pinCode: string;
  isActive: boolean;
}

export interface Employee {
  id: string;
  name: string;
  phone?: string;
  pinCode: string;
  isActive: boolean;
  joinDate: string;
  /** Missing = barber. A CASHIER employee has a CASHIER login and does not serve customers. */
  jobRole?: 'BARBER' | 'CASHIER';
  /** The admin's own employee profile (optional). It has no login of its own and counts as staff only while settings.adminAsEmployee is on. */
  isOwner?: boolean;
  /**
   * His share of the services he sells, in percent (50 = he takes half).
   * Missing = not agreed yet: the settlement page asks for it once and saves it here.
   * Changing it never changes a closed settlement: each settlement stores the percent it used.
   */
  commissionPercent?: number;
}

export interface ServiceType {
  id: string;
  name: string;
  defaultPrice: number;
  /** Hidden services stay in the admin list but are not shown to customers or offered in sales. */
  isActive?: boolean;
  /** Optional per-employee price override: employeeId -> price. Falls back to defaultPrice. */
  employeePrices?: Record<string, number>;
}

export interface CustomerOperation {
  id: string;
  /** Lines of one cashier invoice share these; one invoice = one customer. Missing on older sales (each counts as one customer). */
  invoiceId?: string;
  invoiceNumber?: string;
  operationNumber: string; // e.g. OP-1001
  employeeId: string;
  employeeName: string;
  serviceName: string;
  amount: number;
  notes?: string;
  createdAt: string; // ISO string
  /** Price snapshot taken at the moment of sale; later price edits never touch it. */
  serviceId?: string;
  priceOverriddenBy?: string; // set only when the amount differs from the list price: who changed it
  listPrice?: number; // the list price at sale time (amount equals it unless the admin overrode it)
  isModifiedByAdmin?: boolean;
  adminModificationNote?: string;
}

export type AdvanceStatus = 'PENDING' | 'APPROVED' | 'PARTIALLY_REPAID' | 'REPAID';

export interface Advance {
  id: string;
  advanceNumber: string; // e.g. ADV-01
  employeeId: string;
  employeeName: string;
  amount: number;
  reason: string;
  status: AdvanceStatus;
  repaidAmount: number;
  remainingAmount: number;
  createdAt: string;
  decisionNote?: string;
  /** When the advance cash left the drawer (approval day). Missing on older data: createdAt is used. */
  approvedAt?: string;
  /** Who recorded the advance. Missing on older data. */
  recordedByUserId?: string;
  recordedByRole?: UserRole;
  recordedByName?: string;
  repaymentHistory?: Array<{
    amount: number;
    date: string;
    note?: string;
  }>;
}

export interface ShopSettings {
  shopName: string;
  shopSubtitle: string;
  phone: string;
  currency: string;
  /** false/missing = old mode (barbers record their own work). true = the cashier records services, sales, advances and repayments. */
  cashierMode?: boolean;
  /** Missing/false = the admin is only a user. true = his owner profile (Employee.isOwner) is a normal employee in pickers and reports. */
  adminAsEmployee?: boolean;
  /** The shop-wide percentage used for any barber who has no percentage of his own. Admin only. */
  staffCommissionPercent?: number;
}

export interface ShiftLog {
  id: string; // uuid
  employeeId: string;
  employeeName: string;
  startTime: string; // ISO timestamp
  endTime?: string; // ISO timestamp, optional until logout
}

export interface ShopExpense {
  id: string;
  expenseNumber: string; // e.g. EXP-01
  itemName: string; // اسم الصنف أو المستلزمات
  amount: number; // المبلغ المدفوع
  quantity?: string; // الكمية أو العدد (علبة، كرتونة، عدد 5...)
  category?: string; // تصنيف المصروف (مستلزمات حلاقة، ضيافة ونظافة، صيانة وفواتير، أخرى)
  recordedByUserId: string;
  recordedByName: string; // اسم الموظف أو الأدمن اللي اشترى وسجل
  notes?: string;
  createdAt: string; // ISO timestamp
  /** Optional photo of the paper receipt (small JPEG data URL). Missing on older expenses. */
  receiptImage?: string;
}

export interface Product {
  id: string;
  name: string;
  salePrice: number; // default selling price per unit
  costPrice: number; // last purchase price per unit
  stock: number; // current quantity on hand (changed ONLY through stock movements)
  lowStockThreshold: number;
  isActive: boolean;
  createdAt: string;
}

export type StockMovementType = 'SALE' | 'PURCHASE' | 'ADJUSTMENT' | 'RETURN';

/** Immutable ledger row. Stock and drawer cash are both derived from these. */
export interface StockMovement {
  id: string;
  movementNumber: string; // e.g. STK-0001
  type: StockMovementType;
  productId: string;
  productName: string;
  quantity: number; // always positive; ADJUSTMENT uses signedQuantity
  signedQuantity: number; // +N added to stock, -N removed from stock
  unitPrice: number; // sale price or purchase cost per unit
  total: number; // quantity * unitPrice (cash in for SALE, cash out for PURCHASE, 0 for ADJUSTMENT)
  partyName?: string; // customer (SALE) or supplier (PURCHASE)
  notes?: string;
  recordedByUserId: string;
  recordedByName: string;
  createdAt: string;
  isVoided?: boolean;
  voidedAt?: string;
  voidNote?: string;
  /** Invoice this goods line belongs to (missing on older rows and on standalone sales/purchases). */
  invoiceId?: string;
  /** Employee credited with a goods line sold on an invoice (missing on older rows). */
  employeeId?: string;
  employeeName?: string;
  /** RETURN rows: the SALE row this return gives back (cash out, stock back in). */
  returnOfMovementId?: string;
}

/** Nothing is ever hard-deleted: a "deleted" record moves here with who/when, and can be restored. */
export type TrashKind = 'operation' | 'advance' | 'expense' | 'service' | 'product';
export interface TrashItem {
  id: string;
  kind: TrashKind;
  label: string; // human readable summary
  record: any; // the original record, untouched
  voidedAt: string;
  voidedByUserId: string;
  voidedByName: string;
  note?: string;
}

export interface AuditEntry {
  id: string;
  at: string;
  byUserId: string;
  byName: string;
  action: 'VOID' | 'RESTORE' | 'VOID_STOCK' | 'RETURN_PRODUCT' | 'RESTORE_STOCK' | 'RESTORE_BACKUP' | 'RESET' | 'EDIT_OPERATION' | 'SETTINGS' | 'USER' | 'SETTLE' | 'SETTLE_VOID';
  label: string;
}

/** One line of a saved invoice, copied at the moment of sale (never recalculated). */
export interface InvoiceLineRecord {
  kind: 'service' | 'product' | 'purchase';
  name: string;
  quantity: number;
  unitPrice: number;
  amount: number;
  employeeId?: string;
  employeeName?: string;
  /** Service lines: the operation row this line created (lets an admin edit show on the invoice). */
  operationId?: string;
  /** Product lines: the stock movement this line created (lets a return point back to it). */
  movementId?: string;
}

/**
 * Snapshot of a recorded invoice, written in the SAME single write as its sales and stock rows.
 * Receipts and the invoice history read from it. Missing on older data: the history rebuilds
 * service-only invoices from their operations.
 */
export interface Invoice {
  id: string;
  invoiceNumber: string;
  createdAt: string;
  employeeId: string; // responsible employee
  employeeName: string;
  cashierName: string; // who recorded it
  cashierUserId: string;
  customerName?: string;
  notes?: string;
  lines: InvoiceLineRecord[];
  servicesTotal: number;
  goodsTotal: number;
  purchasesTotal: number;
  /** Cash that entered (or, if negative, left) the drawer for this invoice. */
  net: number;
  /** Always cash today: every drawer entry is cash. */
  paymentMethod: 'CASH';
}

export interface SettlementDeduction {
  id: string;
  label: string; // سبب الخصم (بضاعة، تالف، مديونية قديمة...)
  amount: number; // always positive: the amount taken off the employee
}

/** One advance line inside a settlement, frozen at the moment of settlement. */
export interface SettledAdvanceLine {
  id: string;
  advanceNumber: string;
  date: string;
  amount: number; // what was still owed on it when the period was closed
}

/** One job (service sale) inside a closed month, frozen at the moment of settlement. */
export interface SettledSaleLine {
  id: string;
  date: string;
  name: string;
  amount: number;
}

/**
 * A closed monthly account for one employee. Written once, never edited:
 * earnings (his percent of the month's services) + what was carried from the month before
 * - the advances he still owes - deductions = the net he is paid. Whatever is left unpaid
 * (or still owed by him) is the next period's opening balance.
 * A mistake is fixed by the admin voiding the settlement (it stays in the archive, marked) and settling again.
 */
export interface EmployeeSettlement {
  id: string;
  settlementNumber: string; // SET-0001
  employeeId: string;
  employeeName: string;
  periodKey: string; // YYYY-MM
  periodStart: string; // ISO, first moment of the month
  periodEnd: string; // ISO, last moment of the month
  salesTotal: number; // his services revenue in the period
  clientsCount: number;
  /** Every job that makes up salesTotal, so the cashier can answer "ليه رصيدي كده؟". */
  salesLines: SettledSaleLine[];
  /** Part of salesTotal that was recorded after the previous month was closed (late entries). */
  lateSalesTotal?: number;
  commissionPercent: number;
  /** Where the percent came from: the employee's own deal, the shop-wide percent, or typed for this settlement. */
  commissionSource?: 'EMPLOYEE' | 'GLOBAL' | 'TYPED';
  earnings: number; // his share of salesTotal
  /** SALES = computed from the recorded sales; TYPED = the cashier entered the amount himself. */
  earningsSource: 'SALES' | 'TYPED';
  openingCarry: number; // + still owed to him from before, - he still owed the shop
  advances: SettledAdvanceLine[];
  advanceIds: string[];
  advancesTotal: number;
  deductions: SettlementDeduction[];
  deductionsTotal: number;
  netPayable: number; // earnings + openingCarry - advancesTotal - deductionsTotal
  paidAmount: number; // cash handed to him out of the drawer
  carryForward: number; // netPayable - paidAmount: the next period's opening balance
  settledAt: string;
  settledByUserId: string;
  settledByName: string;
  settledByRole: UserRole;
  note?: string;
  /** Voided by the admin (audited). Stays in the archive; never counted again. */
  voided?: boolean;
  voidedAt?: string;
  voidedByUserId?: string;
  voidedByName?: string;
  voidNote?: string;
}

export interface DatabaseSchema {
  version: number;
  settings: ShopSettings;
  users: User[];
  employees: Employee[];
  services: ServiceType[];
  operations: CustomerOperation[];
  advances: Advance[];
  /** New collection for shift tracking */
  shiftLogs: ShiftLog[];
  /** New collection for shop expenses and supplies */
  expenses: ShopExpense[];
  /** Inventory products (stock is tied to the movements ledger) */
  products: Product[];
  /** Sales / purchases / adjustments ledger */
  stockMovements: StockMovement[];
  /** Removed-but-kept records (restorable) */
  trash: TrashItem[];
  /** Who voided / restored what, and when */
  auditLog: AuditEntry[];
  /** Invoice snapshots for receipts and history (optional: missing on older data) */
  invoices?: Invoice[];
  /** Closed monthly employee accounts (missing on older data: filled with an empty list on load) */
  settlements: EmployeeSettlement[];
  /** Revision number, bumped on every save. Decides which copy is newer: the data file or the browser copy. */
  rev?: number;
  /** When this revision was saved (ISO) */
  savedAt?: string;
}
