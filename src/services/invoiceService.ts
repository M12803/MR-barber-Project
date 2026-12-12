import { generateId } from '../lib/utils';
import { maxSeq } from '../lib/seq';
import { dbStorage } from '../lib/db/storage';
import { DatabaseSchema, Invoice, InvoiceLineRecord, Product, StockMovement, User } from '../types';
import { buildServiceSale } from './operationService';
import { requireCashierDesk, requireAdmin } from '../lib/permissions';
import { requireCashierMode, requireStockDesk, requireCashierRoleOpen } from './modeGuard';
import { ownerProfileOn } from '../lib/staff';
import { writeAudit } from './trashService';
import { buildSaleMovement, buildPurchaseMovement, buildNewProduct } from './productService';

export interface InvoiceLine {
  /** service = sell a service, product = SELL goods (stock down), purchase = BUY goods (stock up) */
  kind: 'service' | 'product' | 'purchase';
  itemId: string; // service or product id (purchase of a new product: leave empty and fill newProduct)
  quantity: number; // goods only; services are always 1
  price: number; // service price, sale unit price, or purchase unit cost
  newProduct?: { name: string; salePrice: number }; // purchase of a product that is not in inventory yet
  /** Employee credited with this line (defaults to the invoice's responsible employee). */
  employeeId?: string;
}

/**
 * Record a whole invoice (services and/or goods) ALL-OR-NOTHING: every line is validated and built
 * first; if any line is invalid nothing is written, and when all are valid they are stored in one
 * single write. Admin or cashier. A cashier sells goods at list price; on a service he may raise the price
 * above the listed one, never below it (only the admin can go lower).
 */
export function checkoutInvoice(
  actor: Pick<User, 'id' | 'role' | 'displayName' | 'employeeId'> | null | undefined,
  employeeId: string,
  lines: InvoiceLine[],
  customerName?: string,
  notes?: string
): { total: number; lineCount: number; net: number; invoiceId: string; invoiceNumber: string } {
  if (lines.length && lines.every(l => l.kind === 'product')) {
    // product sale only: admin, cashier (cashier mode) or the barber himself (employee mode). Money goes to the drawer, not to his account.
    requireStockDesk(actor);
    if (actor?.role === 'EMPLOYEE' && actor.employeeId !== employeeId) throw new Error('يمكنك تسجيل البيع باسمك فقط');
  } else if (actor?.role === 'ADMIN' && lines.length && lines.every(l => l.kind === 'service')) {
    // admin can record service-only invoices in employee mode as well as cashier mode
    requireCashierDesk(actor);
  } else {
    requireCashierDesk(actor);
    requireCashierMode();
  }
  if (!lines.length) throw new Error('أضف بنداً واحداً على الأقل');
  const db = dbStorage.getDb();
  const selectable = (id: string) => db.employees.find(e => e.id === id && (!e.isOwner || ownerProfileOn(db)));
  const employee = selectable(employeeId);
  if (!employee) throw new Error('الموظف غير موجود');

  const customer = customerName?.trim();
  const opNote = [customer && `العميل: ${customer}`, notes?.trim()].filter(Boolean).join(' - ');
  const stockNote = [`الموظف: ${employee.name}`, notes?.trim()].filter(Boolean).join(' - ');
  const mActor = { userId: actor!.id, name: actor!.displayName, role: actor!.role };

  const lineRecords: InvoiceLineRecord[] = [];
  const ops = [] as ReturnType<typeof buildServiceSale>[];
  const moves = [] as ReturnType<typeof buildSaleMovement>[];
  const newProducts: Product[] = [];
  const pending: Record<string, number> = {};
  let total = 0; // money in (services + sales)
  let spent = 0; // money out (purchases)
  for (const l of lines) {
    if (l.kind === 'service') {
      const lineEmp = l.employeeId || employeeId;
      if (!selectable(lineEmp)) throw new Error('الموظف غير موجود');
      const op = buildServiceSale(db, actor, lineEmp, l.itemId, opNote, l.price, ops.length);
      ops.push(op);
      total += op.amount;
      lineRecords.push({ kind: 'service', name: op.serviceName, quantity: 1, unitPrice: op.amount, amount: op.amount, employeeId: op.employeeId, employeeName: op.employeeName, operationId: op.id });
    } else if (l.kind === 'purchase') {
      let target: { id: string; name: string } | undefined = db.products.find(p => p.id === l.itemId);
      if (!target) {
        requireAdmin(actor); // creating a product also sets its sale price: admin only
        if (!l.newProduct) throw new Error('اختر المنتج أو أدخل بيانات المنتج الجديد');
        const dupInInvoice = newProducts.some(p => p.name === l.newProduct!.name.trim());
        if (dupInInvoice) throw new Error('يوجد منتج بنفس الاسم بالفعل');
        const np = buildNewProduct(db, l.newProduct.name, l.newProduct.salePrice, l.price);
        newProducts.push(np);
        target = np;
      } else if (!(target as Product).isActive) {
        throw new Error('هذا المنتج متوقف');
      }
      const m = buildPurchaseMovement(target, l.quantity, l.price, mActor, customer, stockNote, moves.length, db);
      // goods bought earlier in this same invoice are available to sell on later lines
      pending[target.id] = (pending[target.id] || 0) - l.quantity;
      moves.push(m);
      spent += m.total;
      lineRecords.push({ kind: 'purchase', name: m.productName, quantity: m.quantity, unitPrice: m.unitPrice, amount: m.total });
    } else {
      const m = buildSaleMovement(db, l.itemId, l.quantity, l.price, mActor, customer, stockNote, moves.length, pending[l.itemId] || 0);
      pending[l.itemId] = (pending[l.itemId] || 0) + l.quantity;
      const lineEmp = selectable(l.employeeId || employeeId);
      if (!lineEmp) throw new Error('الموظف غير موجود');
      m.employeeId = lineEmp.id;
      m.employeeName = lineEmp.name;
      moves.push(m);
      total += m.total;
      lineRecords.push({ kind: 'product', name: m.productName, quantity: m.quantity, unitPrice: m.unitPrice, amount: m.total, employeeId: lineEmp.id, employeeName: lineEmp.name, movementId: m.id });
    }
  }

  const invId = generateId('inv');
  const seq = maxSeq([...db.operations.map(o => o.invoiceNumber), ...(db.invoices || []).map(i => i.invoiceNumber)]) + 1;
  const invoiceNumber = `INV-${String(seq).padStart(4, '0')}`;
  ops.forEach(o => {
    o.invoiceId = invId;
    o.invoiceNumber = invoiceNumber;
  });
  moves.forEach(m => {
    m.invoiceId = invId;
  });
  const servicesTotal = ops.reduce((t, o) => t + o.amount, 0);
  const invoice: Invoice = {
    id: invId,
    invoiceNumber,
    createdAt: new Date().toISOString(),
    employeeId: employee.id,
    employeeName: employee.name,
    cashierName: actor!.displayName,
    cashierUserId: actor!.id,
    customerName: customer || undefined,
    notes: notes?.trim() || undefined,
    lines: lineRecords,
    servicesTotal,
    goodsTotal: total - servicesTotal,
    purchasesTotal: spent,
    net: total - spent,
    paymentMethod: 'CASH',
  };

  // Everything validated: one write.
  dbStorage.updateDb(d => {
    if (!Array.isArray(d.invoices)) d.invoices = [];
    d.invoices.unshift(invoice);
    newProducts.forEach(p => d.products.push(p));
    ops.forEach(o => d.operations.unshift(o));
    moves.forEach(m => {
      const p = d.products.find(x => x.id === m.productId)!;
      p.stock += m.signedQuantity;
      if (m.type === 'PURCHASE') p.costPrice = m.unitPrice;
      d.stockMovements.unshift(m);
    });
  });
  return { total, lineCount: lines.length, net: total - spent, invoiceId: invId, invoiceNumber };
}

export interface PurchaseLine {
  productId: string; // '' = a product not in inventory yet (admin only), fill newProduct
  quantity: number;
  unitCost: number;
  newProduct?: { name: string; salePrice: number };
}

/**
 * Record goods bought from a supplier ALL-OR-NOTHING: stock goes up and cash leaves the drawer, in one write.
 * Same guards as a purchase line on an invoice (cashier desk, cashier mode, new product = admin only).
 */
export function recordPurchase(
  actor: Pick<User, 'id' | 'role' | 'displayName'> | null | undefined,
  lines: PurchaseLine[],
  supplierName?: string,
  notes?: string
): { total: number; lineCount: number } {
  requireStockDesk(actor);
  if (!lines.length) throw new Error('أضف صنفاً واحداً على الأقل');
  const db = dbStorage.getDb();
  const supplier = supplierName?.trim();
  const mActor = { userId: actor!.id, name: actor!.displayName, role: actor!.role };
  const moves: StockMovement[] = [];
  const newProducts: Product[] = [];
  let total = 0;
  for (const l of lines) {
    let target: { id: string; name: string } | undefined = db.products.find(p => p.id === l.productId);
    if (!target) {
      requireAdmin(actor);
      if (!l.newProduct) throw new Error('اختر المنتج أو أدخل بيانات المنتج الجديد');
      if (newProducts.some(p => p.name === l.newProduct!.name.trim())) throw new Error('يوجد منتج بنفس الاسم بالفعل');
      const np = buildNewProduct(db, l.newProduct.name, l.newProduct.salePrice, l.unitCost);
      newProducts.push(np);
      target = np;
    } else if (!(target as Product).isActive) {
      throw new Error('هذا المنتج متوقف');
    }
    const m = buildPurchaseMovement(target, l.quantity, l.unitCost, mActor, supplier, notes?.trim(), moves.length, db);
    moves.push(m);
    total += m.total;
  }
  dbStorage.updateDb(d => {
    newProducts.forEach(p => d.products.push(p));
    moves.forEach(m => {
      const p = d.products.find(x => x.id === m.productId)!;
      p.stock += m.signedQuantity;
      p.costPrice = m.unitPrice;
      d.stockMovements.unshift(m);
    });
  });
  return { total, lineCount: lines.length };
}

/** Saved invoices plus older service-only invoices rebuilt from their operations (newest first). */
export function listInvoices(db: DatabaseSchema): Invoice[] {
  const saved = db.invoices || [];
  const known = new Set(saved.map(i => i.id));
  const legacy = new Map<string, Invoice>();
  for (const o of db.operations) {
    if (!o.invoiceId || known.has(o.invoiceId)) continue;
    let inv = legacy.get(o.invoiceId);
    if (!inv) {
      inv = { id: o.invoiceId, invoiceNumber: o.invoiceNumber || '', createdAt: o.createdAt, employeeId: o.employeeId, employeeName: o.employeeName, cashierName: '-', cashierUserId: '', lines: [], servicesTotal: 0, goodsTotal: 0, purchasesTotal: 0, net: 0, paymentMethod: 'CASH' };
      legacy.set(o.invoiceId, inv);
    }
    inv.lines.push({ kind: 'service', name: o.serviceName, quantity: 1, unitPrice: o.amount, amount: o.amount, employeeId: o.employeeId, employeeName: o.employeeName });
    inv.servicesTotal += o.amount;
    inv.net += o.amount;
  }
  return [...saved, ...legacy.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Quantity of a sold product row already given back (live returns only). */
export function returnedQty(db: DatabaseSchema, saleMovementId: string): number {
  return (db.stockMovements || []).filter(m => m.type === 'RETURN' && !m.isVoided && m.returnOfMovementId === saleMovementId).reduce((s, m) => s + m.quantity, 0);
}

/**
 * Product return, admin or cashier (never a barber). Gives back part or all of a sold product line: stock goes back up and the cash
 * leaves the drawer at the price the customer paid, in one write, linked to the original invoice. Services can never be returned.
 */
export function returnProduct(
  actor: Pick<User, 'id' | 'role' | 'displayName'> | null | undefined,
  saleMovementId: string,
  quantity: number,
  note?: string
): StockMovement {
  requireCashierDesk(actor); // admin or cashier; a barber can never return
  requireCashierRoleOpen(actor);
  const db = dbStorage.getDb();
  const sale = (db.stockMovements || []).find(m => m.id === saleMovementId);
  if (!sale || sale.type !== 'SALE' || !sale.invoiceId) throw new Error('هذا البند ليس بيع منتج على فاتورة');
  if (sale.isVoided) throw new Error('هذا البيع ملغي');
  if (!Number.isInteger(quantity) || quantity <= 0) throw new Error('الكمية يجب أن تكون عدداً صحيحاً أكبر من صفر');
  const left = sale.quantity - returnedQty(db, sale.id);
  if (quantity > left) throw new Error(`المتاح للإرجاع ${left} فقط`);
  if (!db.products.some(p => p.id === sale.productId)) throw new Error('المنتج غير موجود');
  const seq = maxSeq((db.stockMovements || []).map(m => m.movementNumber)) + 1;
  const mv: StockMovement = {
    id: generateId('stk'),
    movementNumber: `STK-${String(seq).padStart(4, '0')}`,
    type: 'RETURN',
    productId: sale.productId,
    productName: sale.productName,
    quantity,
    signedQuantity: quantity,
    unitPrice: sale.unitPrice,
    total: quantity * sale.unitPrice,
    partyName: sale.partyName,
    notes: note?.trim() || undefined,
    recordedByUserId: actor!.id,
    recordedByName: actor!.displayName,
    createdAt: new Date().toISOString(),
    invoiceId: sale.invoiceId,
    employeeId: sale.employeeId,
    employeeName: sale.employeeName,
    returnOfMovementId: sale.id,
  };
  dbStorage.updateDb(d => {
    d.products.find(p => p.id === sale.productId)!.stock += quantity;
    d.stockMovements.unshift(mv);
    writeAudit(d, { role: actor!.role, id: actor!.id, displayName: actor!.displayName }, 'RETURN_PRODUCT', `${mv.movementNumber} ${mv.productName} x${quantity} (${sale.movementNumber})`);
  });
  return mv;
}
