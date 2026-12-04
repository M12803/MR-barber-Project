import { generateId } from '../lib/utils';
import { maxSeq } from '../lib/seq';
import { dbStorage } from '../lib/db/storage';
import { Product, User } from '../types';
import { buildServiceSale } from './operationService';
import { requireCashierDesk, requireAdmin } from '../lib/permissions';
import { requireCashierMode } from './modeGuard';
import { buildSaleMovement, buildPurchaseMovement, buildNewProduct } from './productService';

export interface InvoiceLine {
  /** service = sell a service, product = SELL goods (stock down), purchase = BUY goods (stock up) */
  kind: 'service' | 'product' | 'purchase';
  itemId: string; // service or product id (purchase of a new product: leave empty and fill newProduct)
  quantity: number; // goods only; services are always 1
  price: number; // service price, sale unit price, or purchase unit cost
  newProduct?: { name: string; salePrice: number }; // purchase of a product that is not in inventory yet
}

/**
 * Record a whole invoice (services and/or goods) ALL-OR-NOTHING: every line is validated and built
 * first; if any line is invalid nothing is written, and when all are valid they are stored in one
 * single write. Admin or cashier. A cashier can never set a price: service and goods sold are at list price.
 */
export function checkoutInvoice(
  actor: Pick<User, 'id' | 'role' | 'displayName'> | null | undefined,
  employeeId: string,
  lines: InvoiceLine[],
  customerName?: string,
  notes?: string
): { total: number; lineCount: number; net: number } {
  requireCashierDesk(actor);
  requireCashierMode();
  if (!lines.length) throw new Error('أضف بنداً واحداً على الأقل');
  const db = dbStorage.getDb();
  const employee = db.employees.find(e => e.id === employeeId);
  if (!employee) throw new Error('الموظف غير موجود');

  const customer = customerName?.trim();
  const opNote = [customer && `العميل: ${customer}`, notes?.trim()].filter(Boolean).join(' - ');
  const stockNote = [`الموظف: ${employee.name}`, notes?.trim()].filter(Boolean).join(' - ');
  const mActor = { userId: actor!.id, name: actor!.displayName, role: actor!.role };

  const ops = [] as ReturnType<typeof buildServiceSale>[];
  const moves = [] as ReturnType<typeof buildSaleMovement>[];
  const newProducts: Product[] = [];
  const pending: Record<string, number> = {};
  let total = 0; // money in (services + sales)
  let spent = 0; // money out (purchases)
  for (const l of lines) {
    if (l.kind === 'service') {
      const op = buildServiceSale(db, actor, employeeId, l.itemId, opNote, l.price, ops.length);
      ops.push(op);
      total += op.amount;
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
    } else {
      const m = buildSaleMovement(db, l.itemId, l.quantity, l.price, mActor, customer, stockNote, moves.length, pending[l.itemId] || 0);
      pending[l.itemId] = (pending[l.itemId] || 0) + l.quantity;
      moves.push(m);
      total += m.total;
    }
  }

  if (ops.length) {
    const invId = generateId('inv');
    const seq = maxSeq(db.operations.map(o => o.invoiceNumber)) + 1;
    ops.forEach(o => {
      o.invoiceId = invId;
      o.invoiceNumber = `INV-${String(seq).padStart(4, '0')}`;
    });
  }

  // Everything validated: one write.
  dbStorage.updateDb(d => {
    newProducts.forEach(p => d.products.push(p));
    ops.forEach(o => d.operations.unshift(o));
    moves.forEach(m => {
      const p = d.products.find(x => x.id === m.productId)!;
      p.stock += m.signedQuantity;
      if (m.type === 'PURCHASE') p.costPrice = m.unitPrice;
      d.stockMovements.unshift(m);
    });
  });
  return { total, lineCount: lines.length, net: total - spent };
}
