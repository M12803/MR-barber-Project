import { maxSeq } from '../lib/seq';
import { dbStorage } from '../lib/db/storage';
import { DatabaseSchema, Product, StockMovement, StockMovementType, UserRole } from '../types';
import { generateId, isToday } from '../lib/utils';
import { trashService, writeAudit } from './trashService';
import { requireAdmin, requireCashierDesk } from '../lib/permissions';
import { requireCashierRoleOpen, requireStockDesk } from './modeGuard';

interface Actor {
  userId: string;
  name: string;
  role: UserRole;
}

const live = (m: StockMovement) => !m.isVoided;

/** Cash that entered the shared drawer from product sales (non-voided). */
export function sumProductSales(list: StockMovement[]): number {
  // returns give the money back: cash in from sales minus cash out for returns
  return list.filter(m => live(m)).reduce((s, m) => s + (m.type === 'SALE' ? m.total : m.type === 'RETURN' ? -m.total : 0), 0);
}

/** Cash that left the shared drawer for product purchases (non-voided). */
export function sumProductPurchases(list: StockMovement[]): number {
  return list.filter(m => live(m) && m.type === 'PURCHASE').reduce((s, m) => s + m.total, 0);
}

/**
 * Build (validate, but do not store) a product SALE movement. `pendingQty` is the quantity of this
 * product already sold earlier in the same write, so several lines cannot oversell together.
 */
export function buildSaleMovement(
  db: DatabaseSchema,
  productId: string,
  quantity: number,
  unitPrice: number,
  actor: Actor,
  partyName: string | undefined,
  notes: string | undefined,
  index = 0,
  pendingQty = 0
): StockMovement {
  if (!Number.isFinite(quantity) || quantity <= 0 || !Number.isInteger(quantity)) {
    throw new Error('الكمية يجب أن تكون عدداً صحيحاً أكبر من صفر');
  }
  if (!Number.isFinite(unitPrice) || unitPrice <= 0) throw new Error('سعر البضاعة يجب أن يكون أكبر من صفر');
  requireStockDesk(actor);
  const product = db.products.find(p => p.id === productId);
  if (!product) throw new Error('المنتج غير موجود');
  if (actor.role !== 'ADMIN' && unitPrice !== product.salePrice) {
    // The cashier may charge more than the shelf price, never less (no discounts); a barber may not change it.
    if (actor.role !== 'CASHIER') throw new Error('السعر يحدده الأدمن فقط');
    if (unitPrice < product.salePrice) throw new Error('الكاشير يقدر يزوّد السعر عن المسجل بس. التقليل للأدمن فقط');
  }
  if (!product.isActive) throw new Error('هذا المنتج متوقف');
  if (product.stock - pendingQty - quantity < 0) {
    throw new Error(`الكمية المتاحة من (${product.name}) هي ${product.stock - pendingQty} فقط`);
  }
  return {
    id: generateId('stk'),
    movementNumber: `STK-${String(maxSeq((db.stockMovements || []).map(m => m.movementNumber)) + index + 1).padStart(4, '0')}`,
    type: 'SALE',
    productId: product.id,
    productName: product.name,
    quantity,
    signedQuantity: -quantity,
    unitPrice,
    total: quantity * unitPrice,
    partyName: partyName?.trim() || undefined,
    notes: notes?.trim() || undefined,
    recordedByUserId: actor.userId,
    recordedByName: actor.name,
    createdAt: new Date().toISOString(),
  };
}

/** Build (validate, but do not store) a product PURCHASE movement: stock goes up, cash goes out. */
export function buildPurchaseMovement(
  product: { id: string; name: string },
  quantity: number,
  unitCost: number,
  actor: Actor,
  supplierName: string | undefined,
  notes: string | undefined,
  index = 0,
  db?: DatabaseSchema
): StockMovement {
  if (!Number.isFinite(quantity) || quantity <= 0 || !Number.isInteger(quantity)) {
    throw new Error('الكمية يجب أن تكون عدداً صحيحاً أكبر من صفر');
  }
  if (!Number.isFinite(unitCost) || unitCost <= 0) throw new Error('سعر الشراء يجب أن يكون أكبر من صفر');
  requireStockDesk(actor);
  return {
    id: generateId('stk'),
    movementNumber: `STK-${String(maxSeq(((db ?? dbStorage.getDb()).stockMovements || []).map(m => m.movementNumber)) + index + 1).padStart(4, '0')}`,
    type: 'PURCHASE',
    productId: product.id,
    productName: product.name,
    quantity,
    signedQuantity: quantity,
    unitPrice: unitCost,
    total: quantity * unitCost,
    partyName: supplierName?.trim() || undefined,
    notes: notes?.trim() || undefined,
    recordedByUserId: actor.userId,
    recordedByName: actor.name,
    createdAt: new Date().toISOString(),
  };
}

/** Build (validate, but do not store) a brand-new product with zero stock. */
export function buildNewProduct(db: DatabaseSchema, name: string, salePrice: number, costPrice: number): Product {
  const clean = name.trim();
  if (!clean) throw new Error('اسم المنتج مطلوب');
  if (!Number.isFinite(salePrice) || salePrice <= 0) throw new Error('سعر بيع المنتج الجديد يجب أن يكون أكبر من صفر');
  if (!Number.isFinite(costPrice) || costPrice <= 0) throw new Error('سعر الشراء يجب أن يكون أكبر من صفر');
  if (db.products.some(p => p.isActive && p.name.trim() === clean)) throw new Error('يوجد منتج بنفس الاسم بالفعل');
  return {
    id: generateId('prd'),
    name: clean,
    salePrice,
    costPrice,
    stock: 0,
    lowStockThreshold: 3,
    isActive: true,
    createdAt: new Date().toISOString(),
  };
}

export const productService = {
  getProducts(): Product[] {
    return dbStorage.getDb().products || [];
  },

  getMovements(): StockMovement[] {
    return dbStorage.getDb().stockMovements || [];
  },

  getTodayMovements(): StockMovement[] {
    return this.getMovements().filter(m => isToday(m.createdAt));
  },

  addProduct(
    role: { role?: UserRole; id?: string; displayName?: string } | null | undefined,
    name: string,
    salePrice: number,
    costPrice: number,
    lowStockThreshold = 3,
    openingStock = 0
  ): Product {
    // The cashier adds a new product too (same form); a barber cannot. Only the admin edits an existing one.
    requireCashierDesk(role);
    requireCashierRoleOpen(role);
    const clean = name.trim();
    if (!clean) throw new Error('اسم المنتج مطلوب');
    if (salePrice < 0 || costPrice < 0) throw new Error('السعر لا يمكن أن يكون سالباً');
    if (!Number.isFinite(openingStock) || openingStock < 0 || !Number.isInteger(openingStock)) {
      throw new Error('الكمية الافتتاحية لازم تكون عدداً صحيحاً صفر أو أكبر');
    }
    const exists = this.getProducts().some(p => p.isActive && p.name.trim() === clean);
    if (exists) throw new Error('يوجد منتج بنفس الاسم بالفعل');

    const product: Product = {
      id: generateId('prd'),
      name: clean,
      salePrice,
      costPrice,
      // The quantity typed at creation IS the stock: one number, used by the inventory screen and the sale.
      stock: openingStock,
      lowStockThreshold,
      isActive: true,
      createdAt: new Date().toISOString(),
    };
    dbStorage.updateDb(d => {
      d.products.push(product);
      if (openingStock > 0) {
        // Same ledger the sales and purchases write to, so the stock always reconciles.
        if (!Array.isArray(d.stockMovements)) d.stockMovements = [];
        const seq = maxSeq(d.stockMovements.map(m => m.movementNumber)) + 1;
        d.stockMovements.unshift({
          id: generateId('stk'),
          movementNumber: `STK-${String(seq).padStart(4, '0')}`,
          type: 'ADJUSTMENT',
          productId: product.id,
          productName: product.name,
          quantity: openingStock,
          signedQuantity: openingStock,
          unitPrice: 0,
          total: 0,
          notes: 'رصيد افتتاحي عند إنشاء الصنف',
          recordedByUserId: role?.id || '',
          recordedByName: role?.displayName || '',
          createdAt: new Date().toISOString(),
        } as StockMovement);
      }
    });
    return product;
  },

  updateProduct(role: { role?: UserRole } | null | undefined, id: string, patch: Partial<Pick<Product, 'name' | 'salePrice' | 'lowStockThreshold' | 'isActive'>>): void {
    requireAdmin(role);
    const db = dbStorage.getDb();
    const target = db.products.find(x => x.id === id);
    if (!target) throw new Error('المنتج غير موجود');
    if (patch.name !== undefined) {
      const clean = patch.name.trim();
      if (!clean) throw new Error('اسم المنتج مطلوب');
      if (db.products.some(x => x.id !== id && x.isActive && x.name.trim() === clean)) {
        throw new Error('يوجد منتج بنفس الاسم بالفعل');
      }
    }
    if (patch.salePrice !== undefined && (!Number.isFinite(patch.salePrice) || patch.salePrice < 0)) {
      throw new Error('سعر البيع غير صحيح');
    }
    if (patch.lowStockThreshold !== undefined && (!Number.isFinite(patch.lowStockThreshold) || patch.lowStockThreshold < 0)) {
      throw new Error('حد التنبيه غير صحيح');
    }
    dbStorage.updateDb(d => {
      const p = d.products.find(x => x.id === id);
      if (!p) return;
      if (patch.name !== undefined) p.name = patch.name.trim();
      if (patch.salePrice !== undefined) p.salePrice = patch.salePrice;
      if (patch.lowStockThreshold !== undefined) p.lowStockThreshold = patch.lowStockThreshold;
      if (patch.isActive !== undefined) p.isActive = patch.isActive;
    });
  },

  /** Admin-only: soft-delete a product by moving it to the trash (restorable from Safety). */
  deleteProduct(role: { role?: UserRole; id?: string; displayName?: string } | null | undefined, id: string, note?: string): void {
    requireAdmin(role);
    trashService.void({ role: role!.role!, id: role?.id, displayName: role?.displayName }, 'product', id, note);
  },

  /** Single entry point that changes stock. Validates, then writes stock + ledger row atomically. */
  record(
    type: StockMovementType,
    productId: string,
    quantity: number,
    unitPrice: number,
    actor: Actor,
    partyName?: string,
    notes?: string,
    adjustmentSign: 1 | -1 = 1
  ): StockMovement {
    if (type === 'ADJUSTMENT') requireAdmin(actor);
    else requireStockDesk(actor);
    if (!Number.isFinite(quantity) || quantity <= 0 || !Number.isInteger(quantity)) {
      throw new Error('الكمية يجب أن تكون عدداً صحيحاً أكبر من صفر');
    }
    if (!Number.isFinite(unitPrice) || unitPrice < 0) throw new Error('السعر غير صحيح');
    if (type === 'SALE' && unitPrice <= 0) throw new Error('سعر البيع يجب أن يكون أكبر من صفر');

    const db = dbStorage.getDb();
    const product = db.products.find(p => p.id === productId);
    if (!product) throw new Error('المنتج غير موجود');
    if (!product.isActive && type !== 'ADJUSTMENT') throw new Error('هذا المنتج متوقف');
    if (type === 'SALE' && actor.role !== 'ADMIN' && unitPrice !== product.salePrice) throw new Error('السعر يحدده الأدمن فقط');

    const signed = type === 'SALE' ? -quantity : type === 'PURCHASE' ? quantity : quantity * adjustmentSign;
    if (product.stock + signed < 0) {
      throw new Error(`الكمية المتاحة من (${product.name}) هي ${product.stock} فقط`);
    }

    const seq = maxSeq((db.stockMovements || []).map(m => m.movementNumber)) + 1;
    const movement: StockMovement = {
      id: generateId('stk'),
      movementNumber: `STK-${String(seq).padStart(4, '0')}`,
      type,
      productId: product.id,
      productName: product.name,
      quantity,
      signedQuantity: signed,
      unitPrice,
      total: type === 'ADJUSTMENT' ? 0 : quantity * unitPrice,
      partyName: partyName?.trim() || undefined,
      notes: notes?.trim() || undefined,
      recordedByUserId: actor.userId,
      recordedByName: actor.name,
      createdAt: new Date().toISOString(),
    };

    dbStorage.updateDb(d => {
      const p = d.products.find(x => x.id === productId)!;
      p.stock += signed;
      if (type === 'PURCHASE') p.costPrice = unitPrice;
      d.stockMovements.unshift(movement);
    });
    return movement;
  },

  sell(productId: string, quantity: number, unitPrice: number, actor: Actor, customerName?: string, notes?: string): StockMovement {
    return this.record('SALE', productId, quantity, unitPrice, actor, customerName, notes);
  },

  buy(productId: string, quantity: number, unitCost: number, actor: Actor, supplierName?: string, notes?: string): StockMovement {
    return this.record('PURCHASE', productId, quantity, unitCost, actor, supplierName, notes);
  },

  adjust(productId: string, quantity: number, sign: 1 | -1, actor: Actor, notes?: string): StockMovement {
    return this.record('ADJUSTMENT', productId, quantity, 0, actor, undefined, notes, sign);
  },

  /**
   * Admin-only correction. Never deletes: marks the row voided, reverses its stock effect and
   * removes its cash effect from the drawer. A voided purchase is refused if the stock was already sold.
   */
  voidMovement(role: { role?: UserRole; id?: string; displayName?: string } | null | undefined, id: string, note?: string): void {
    requireAdmin(role);
    const db = dbStorage.getDb();
    const m = db.stockMovements.find(x => x.id === id);
    if (!m) throw new Error('الحركة غير موجودة');
    if (m.isVoided) throw new Error('الحركة ملغاة بالفعل');
    const product = db.products.find(p => p.id === m.productId);
    if (!product) throw new Error('المنتج غير موجود');
    if (m.type === 'SALE' && db.stockMovements.some(r => r.type === 'RETURN' && !r.isVoided && r.returnOfMovementId === m.id)) {
      throw new Error('لهذا البيع مرتجع. ألغِ المرتجع أولاً.');
    }
    if (product.stock - m.signedQuantity < 0) {
      throw new Error('لا يمكن إلغاء هذه الحركة لأن الكمية الحالية لا تكفي لعكسها');
    }
    dbStorage.updateDb(d => {
      const mv = d.stockMovements.find(x => x.id === id)!;
      const p = d.products.find(x => x.id === mv.productId)!;
      p.stock -= mv.signedQuantity;
      mv.isVoided = true;
      mv.voidedAt = new Date().toISOString();
      mv.voidNote = note?.trim() || 'إلغاء بواسطة الأدمن';
      writeAudit(d, { role: role!.role!, id: role?.id, displayName: role?.displayName }, 'VOID_STOCK', `${mv.movementNumber} ${mv.productName} x${mv.quantity}`);
    });
  },

  /** Admin-only: undo a void. Re-applies the stock effect (refused if a sale would make stock negative). */
  restoreMovement(role: { role?: UserRole; id?: string; displayName?: string } | null | undefined, id: string): void {
    requireAdmin(role);
    const db = dbStorage.getDb();
    const m = db.stockMovements.find(x => x.id === id);
    if (!m || !m.isVoided) throw new Error('الحركة غير ملغاة');
    const product = db.products.find(p => p.id === m.productId);
    if (!product) throw new Error('المنتج غير موجود');
    if (m.type === 'RETURN' && db.stockMovements.some(s => s.id === m.returnOfMovementId && s.isVoided)) throw new Error('البيع الأصلي ملغي');
    if (product.stock + m.signedQuantity < 0) throw new Error('المخزون الحالي لا يكفي لاسترجاع هذه الحركة');
    dbStorage.updateDb(d => {
      const mv = d.stockMovements.find(x => x.id === id)!;
      const p = d.products.find(x => x.id === mv.productId)!;
      p.stock += mv.signedQuantity;
      mv.isVoided = false;
      mv.voidedAt = undefined;
      mv.voidNote = undefined;
      writeAudit(d, { role: role!.role!, id: role?.id, displayName: role?.displayName }, 'RESTORE_STOCK', `${mv.movementNumber} ${mv.productName} x${mv.quantity}`);
    });
  },
};
