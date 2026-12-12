import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { formatCurrency, formatDateTime } from '../../lib/utils';
import { productService } from '../../services/productService';
import { Product, StockMovementType } from '../../types';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Modal } from '../../components/ui/Modal';
import { Package, Plus, ShoppingCart, Truck, Ban, Pencil, Trash2 } from 'lucide-react';

type Tab = 'stock' | 'movements';
type Action = { type: StockMovementType; product: Product } | null;

const typeLabel: Record<StockMovementType, string> = {
  SALE: 'بيع لزبون',
  PURCHASE: 'شراء للمخزن',
  ADJUSTMENT: 'تسوية جرد',
  RETURN: 'مرتجع منتج',
};

export const InventoryView: React.FC = () => {
  const { db, currentUser, refreshDb } = useApp();
  const [tab, setTab] = useState<Tab>('stock');
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<'all' | 'low' | 'out'>('all');

  const [isAddOpen, setIsAddOpen] = useState(false);
  const [name, setName] = useState('');
  const [salePrice, setSalePrice] = useState('');
  const [costPrice, setCostPrice] = useState('');
  const [threshold, setThreshold] = useState('3');
  const [openingQty, setOpeningQty] = useState('0');

  const [editTarget, setEditTarget] = useState<Product | null>(null);
  const [editName, setEditName] = useState('');
  const [editSale, setEditSale] = useState('');
  const [editThreshold, setEditThreshold] = useState('3');
  const [editActive, setEditActive] = useState(true);

  const [action, setAction] = useState<Action>(null);
  const [qty, setQty] = useState('1');
  const [price, setPrice] = useState('');
  const [party, setParty] = useState('');
  const [notes, setNotes] = useState('');
  const [sign, setSign] = useState<1 | -1>(-1);

  const products = db.products || [];
  const movements = db.stockMovements || [];
  const cashierOn = db.settings.cashierMode === true; // cashier mode: sales go through the invoice screen, purchases through the purchases page
  const shown = products.filter(p => p.name.toLowerCase().includes(search.trim().toLowerCase()) && (status === 'all' || (status === 'out' ? p.stock === 0 : p.stock <= p.lowStockThreshold)));
  const lowCount = products.filter(p => p.isActive && p.stock <= p.lowStockThreshold && p.stock > 0).length;
  const outCount = products.filter(p => p.isActive && p.stock === 0).length;
  const stockValue = products.reduce((s, p) => s + p.stock * p.costPrice, 0);

  const admin = currentUser?.role === 'ADMIN';
  // Creating a new product is the cashier's job too; editing an existing one and stock adjustments stay admin-only.
  const canAddProduct = admin || currentUser?.role === 'CASHIER';
  const actor = { userId: currentUser?.id ?? 'unknown', name: currentUser?.displayName ?? 'غير محدد', role: currentUser?.role ?? ('EMPLOYEE' as const) };

  const openAction = (type: StockMovementType, product: Product) => {
    setAction({ type, product });
    setQty('1');
    setPrice(String(type === 'SALE' ? product.salePrice : product.costPrice));
    setParty('');
    setNotes('');
    setSign(-1);
    setError('');
  };

  const submitProduct = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      productService.addProduct(currentUser, name, Number(salePrice), Number(costPrice || 0), Number(threshold || 0), Number(openingQty || 0));
      setIsAddOpen(false);
      setName(''); setSalePrice(''); setCostPrice(''); setThreshold('3'); setOpeningQty('0'); setError('');
      refreshDb();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const openEdit = (p: Product) => {
    setEditTarget(p);
    setEditName(p.name);
    setEditSale(String(p.salePrice));
    setEditThreshold(String(p.lowStockThreshold));
    setEditActive(p.isActive);
    setError('');
  };

  const submitEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    try {
      productService.updateProduct(currentUser, editTarget.id, {
        name: editName,
        salePrice: Number(editSale),
        lowStockThreshold: Number(editThreshold || 0),
        isActive: editActive,
      });
      setEditTarget(null);
      setError('');
      refreshDb();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const deleteProduct = (p: Product) => {
    const stockWarn = p.stock > 0 ? `\nتنبيه: يوجد ${p.stock} قطعة في المخزون حالياً.` : '';
    if (!window.confirm(`مسح المنتج (${p.name}) من المخزون؟${stockWarn}\nسينتقل المنتج إلى سلة المحذوفات ويمكن استرجاعه من شاشة الأمان.`)) return;
    try {
      productService.deleteProduct(currentUser, p.id);
      refreshDb();
    } catch (err) {
      window.alert((err as Error).message);
    }
  };

  const submitAction = (e: React.FormEvent) => {
    e.preventDefault();
    if (!action) return;
    try {
      const q = Number(qty);
      const p = Number(price);
      if (action.type === 'SALE') productService.sell(action.product.id, q, p, actor, party, notes);
      else if (action.type === 'PURCHASE') productService.buy(action.product.id, q, p, actor, party, notes);
      else productService.adjust(action.product.id, q, sign, actor, notes);
      setAction(null);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const voidRow = (id: string) => {
    if (!window.confirm('إلغاء هذه الحركة؟ سيتم عكس أثرها على المخزن والدرج.')) return;
    try {
      productService.voidMovement(currentUser, id);
    } catch (err) {
      window.alert((err as Error).message);
    }
  };

  const inputCls =
    'w-full bg-dark-800 border border-dark-750 rounded-xl px-3 py-2 text-slate-100 focus:outline-none focus:border-gold-500/60';

  return (
    <div className="flex-1 overflow-y-auto p-6 space-y-5 text-right" dir="rtl">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-black text-slate-100 flex items-center gap-2">
            <Package className="w-5 h-5 text-gold-400" />
            المخزن والمنتجات
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            {cashierOn ? 'إدارة الأصناف والكميات. البيع من شاشة الفاتورة، وتسجيل الشراء من صفحة المشتريات.' : 'البيع يقلل الكمية والشراء يزودها. المبالغ تتحرك في نفس درج المحل وتظهر في التقارير كبنود منفصلة.'}
          </p>
        </div>
        {canAddProduct && (
          <Button size="sm" onClick={() => { setIsAddOpen(true); setError(''); }}>
            <Plus className="w-4 h-4 ml-1.5" />
            <span>منتج جديد</span>
          </Button>
        )}
      </div>

      <div className="grid grid-cols-4 gap-3 text-xs">
        <div className="bg-dark-900 border border-dark-800 rounded-2xl p-4">
          <span className="text-slate-400 font-bold">عدد الأصناف</span>
          <p className="text-2xl font-black font-mono text-slate-100 mt-1">{products.length}</p>
        </div>
        <div className="bg-dark-900 border border-dark-800 rounded-2xl p-4">
          <span className="text-slate-400 font-bold">أصناف منخفضة</span>
          <p className="text-2xl font-black font-mono text-amber-400 mt-1">{lowCount}</p>
        </div>
        <div className="bg-dark-900 border border-dark-800 rounded-2xl p-4">
          <span className="text-slate-400 font-bold">نفد المخزون</span>
          <p className="text-2xl font-black font-mono text-red-400 mt-1">{outCount}</p>
        </div>
        <div className="bg-dark-900 border border-dark-800 rounded-2xl p-4">
          <span className="text-slate-400 font-bold">قيمة المخزون (بسعر الشراء)</span>
          <p className="text-2xl font-black font-mono text-gold-400 mt-1">{formatCurrency(stockValue)}</p>
        </div>
      </div>

      <div className="flex gap-2">
        {([['stock', `المخزون (${products.length})`], ['movements', `حركة البيع والشراء (${movements.length})`]] as [Tab, string][]).map(([id, label]) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`px-4 py-2 rounded-2xl text-xs font-bold transition ${
              tab === id ? 'bg-gold-500 text-dark-950' : 'text-slate-400 hover:text-white bg-dark-800'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'stock' && (
        <div className="flex items-center gap-3">
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="ابحث باسم الصنف" className="bg-dark-850 border border-dark-700 rounded-xl px-3.5 h-11 text-sm text-slate-100 flex-1 focus:outline-none focus:border-gold-500/70" />
          <div className="flex bg-dark-850 border border-dark-700 rounded-xl p-1 text-xs font-bold">
            {([['all', 'الكل'], ['low', 'منخفض'], ['out', 'نفد']] as const).map(([id, l]) => (
              <button key={id} onClick={() => setStatus(id)} className={`px-4 h-9 rounded-lg ${status === id ? 'bg-gold-500 text-dark-950' : 'text-slate-400'}`}>{l}</button>
            ))}
          </div>
        </div>
      )}

      {tab === 'stock' && (
        <div className="bg-dark-900 border border-dark-800 rounded-3xl overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead className="bg-dark-800 text-slate-400 border-b border-dark-750">
              <tr>
                <th className="p-4">المنتج</th>
                <th className="p-4">الكمية</th>
                <th className="p-4">سعر البيع</th>
                <th className="p-4">آخر سعر شراء</th>
                <th className="p-4 text-center">إجراء</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-dark-800 text-slate-200">
              {products.length === 0 ? (
                <tr><td colSpan={5} className="p-10 text-center text-slate-500">لا توجد منتجات بعد. أضف منتج ثم سجل أول شراء له.</td></tr>
              ) : (
                shown.map(p => (
                  <tr key={p.id} className={`hover:bg-dark-850/50 ${!p.isActive ? 'opacity-50' : ''}`}>
                    <td className="p-4 font-bold text-slate-100">
                      {p.name}{' '}
                      {!p.isActive && <Badge variant="neutral">متوقف</Badge>}
                    </td>
                    <td className="p-4 font-mono">
                      {p.stock}{' '}
                      {p.stock <= p.lowStockThreshold && <Badge variant="neutral">{p.stock === 0 ? 'نفد' : 'قارب على النفاد'}</Badge>}
                    </td>
                    <td className="p-4 font-mono text-emerald-400">{formatCurrency(p.salePrice)}</td>
                    <td className="p-4 font-mono text-slate-300">{formatCurrency(p.costPrice)}</td>
                    <td className="p-4">
                      <div className="flex gap-2 justify-center flex-wrap">
                        {!cashierOn && (
                          <>
                            <Button size="sm" disabled={!p.isActive || p.stock === 0} onClick={() => openAction('SALE', p)}>
                              <ShoppingCart className="w-4 h-4 ml-1" />بيع
                            </Button>
                            <Button size="sm" variant="secondary" disabled={!p.isActive} onClick={() => openAction('PURCHASE', p)}>
                              <Truck className="w-4 h-4 ml-1" />شراء
                            </Button>
                          </>
                        )}
                        {admin && (
                          <>
                            <Button size="sm" variant="ghost" onClick={() => openAction('ADJUSTMENT', p)}>تسوية</Button>
                            <Button size="sm" variant="ghost" title="تعديل المنتج" onClick={() => openEdit(p)}>
                              <Pencil className="w-3.5 h-3.5 ml-1" />تعديل
                            </Button>
                            <Button size="sm" variant="ghost" className="text-red-400 hover:bg-red-500/10" title="مسح المنتج" onClick={() => deleteProduct(p)}>
                              <Trash2 className="w-3.5 h-3.5 ml-1" />مسح
                            </Button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'movements' && (
        <div className="bg-dark-900 border border-dark-800 rounded-3xl overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead className="bg-dark-800 text-slate-400 border-b border-dark-750">
              <tr>
                <th className="p-4">الكود</th>
                <th className="p-4">النوع</th>
                <th className="p-4">المنتج</th>
                <th className="p-4">الكمية</th>
                <th className="p-4">الإجمالي</th>
                <th className="p-4">العميل / المورد</th>
                <th className="p-4">المسجل</th>
                <th className="p-4">التاريخ</th>
                <th className="p-4 text-center">إجراء</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-dark-800 text-slate-200">
              {movements.length === 0 ? (
                <tr><td colSpan={9} className="p-10 text-center text-slate-500">لا توجد حركات بعد.</td></tr>
              ) : (
                movements.map(m => (
                  <tr key={m.id} className={m.isVoided ? 'opacity-50 line-through' : 'hover:bg-dark-850/50'}>
                    <td className="p-4 font-mono text-gold-400">{m.movementNumber}</td>
                    <td className="p-4">{typeLabel[m.type]}</td>
                    <td className="p-4 font-bold">{m.productName}</td>
                    <td className="p-4 font-mono">{m.signedQuantity > 0 ? `+${m.signedQuantity}` : m.signedQuantity}</td>
                    <td className={`p-4 font-mono ${m.type === 'SALE' ? 'text-emerald-400' : 'text-amber-400'}`}>
                      {m.type === 'ADJUSTMENT' ? '-' : formatCurrency(m.total)}
                    </td>
                    <td className="p-4">{m.partyName || '-'}</td>
                    <td className="p-4">{m.recordedByName}</td>
                    <td className="p-4 font-mono text-slate-400">{formatDateTime(m.createdAt)}</td>
                    <td className="p-4 text-center">
                      {admin && !m.isVoided && (
                        <Button size="sm" variant="ghost" className="text-red-400" onClick={() => voidRow(m.id)}>
                          <Ban className="w-4 h-4 ml-1" />إلغاء
                        </Button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {isAddOpen && (
        <Modal isOpen onClose={() => setIsAddOpen(false)} title="إضافة منتج جديد">
          <form onSubmit={submitProduct} className="space-y-4 text-xs">
            <div><label className="block text-slate-300 font-bold mb-1">اسم المنتج</label>
              <input required value={name} onChange={e => setName(e.target.value)} className={inputCls} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className="block text-slate-300 font-bold mb-1">سعر البيع</label>
                <input required type="number" min="0" value={salePrice} onChange={e => setSalePrice(e.target.value)} className={inputCls} /></div>
              <div><label className="block text-slate-300 font-bold mb-1">سعر الشراء</label>
                <input type="number" min="0" value={costPrice} onChange={e => setCostPrice(e.target.value)} className={inputCls} /></div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className="block text-slate-300 font-bold mb-1">الكمية الموجودة الآن</label>
                <input type="number" min="0" step="1" value={openingQty} onChange={e => setOpeningQty(e.target.value)} className={inputCls} />
                <p className="text-[11px] text-slate-500 mt-1">هي نفس كمية المخزون اللي البيع بيخصم منها والمرتجع بيرجّعها.</p></div>
              <div><label className="block text-slate-300 font-bold mb-1">تنبيه عند وصول الكمية إلى</label>
                <input type="number" min="0" value={threshold} onChange={e => setThreshold(e.target.value)} className={inputCls} /></div>
            </div>
            {error && <p className="text-red-400">{error}</p>}
            <Button type="submit" className="w-full">حفظ المنتج</Button>
          </form>
        </Modal>
      )}

      {editTarget && (
        <Modal isOpen onClose={() => setEditTarget(null)} title={`تعديل: ${editTarget.name}`}>
          <form onSubmit={submitEdit} className="space-y-4 text-xs">
            <div><label className="block text-slate-300 font-bold mb-1">اسم المنتج</label>
              <input required value={editName} onChange={e => setEditName(e.target.value)} className={inputCls} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className="block text-slate-300 font-bold mb-1">سعر البيع</label>
                <input required type="number" min="0" step="any" value={editSale} onChange={e => setEditSale(e.target.value)} className={inputCls} /></div>
              <div><label className="block text-slate-300 font-bold mb-1">تنبيه عند وصول الكمية إلى</label>
                <input type="number" min="0" value={editThreshold} onChange={e => setEditThreshold(e.target.value)} className={inputCls} /></div>
            </div>
            <label className="flex items-center gap-2 text-slate-300 font-bold cursor-pointer">
              <input type="checkbox" checked={editActive} onChange={e => setEditActive(e.target.checked)} className="rounded" />
              <span>المنتج مفعل ومتاح للبيع والشراء</span>
            </label>
            {error && <p className="text-red-400">{error}</p>}
            <Button type="submit" className="w-full">حفظ التعديلات</Button>
          </form>
        </Modal>
      )}

      {action && (
        <Modal
          isOpen
          onClose={() => setAction(null)}
          title={`${typeLabel[action.type]}: ${action.product.name}`}
          subtitle={`الكمية الحالية: ${action.product.stock}`}
        >
          <form onSubmit={submitAction} className="space-y-4 text-xs">
            {action.type === 'ADJUSTMENT' && (
              <select value={sign} onChange={e => setSign(Number(e.target.value) as 1 | -1)} className={inputCls}>
                <option value={-1}>نقص (تالف / فرق جرد)</option>
                <option value={1}>زيادة (فرق جرد)</option>
              </select>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div><label className="block text-slate-300 font-bold mb-1">الكمية</label>
                <input required type="number" min="1" step="1" value={qty} onChange={e => setQty(e.target.value)} className={inputCls} /></div>
              {action.type !== 'ADJUSTMENT' && (
                <div><label className="block text-slate-300 font-bold mb-1">{action.type === 'SALE' ? 'سعر البيع للوحدة' : 'سعر الشراء للوحدة'}</label>
                  <input required type="number" min="0" value={price} onChange={e => setPrice(e.target.value)} className={inputCls} /></div>
              )}
            </div>
            {action.type !== 'ADJUSTMENT' && (
              <>
                <div><label className="block text-slate-300 font-bold mb-1">{action.type === 'SALE' ? 'اسم الزبون (اختياري)' : 'اسم المورد (اختياري)'}</label>
                  <input value={party} onChange={e => setParty(e.target.value)} className={inputCls} /></div>
                <p className="text-slate-400">
                  الإجمالي: <span className="font-mono text-gold-300">{formatCurrency(Number(qty || 0) * Number(price || 0))}</span>{' '}
                  {action.type === 'SALE' ? '(يدخل الدرج)' : '(يخرج من الدرج)'}
                </p>
              </>
            )}
            <div><label className="block text-slate-300 font-bold mb-1">ملاحظات</label>
              <input value={notes} onChange={e => setNotes(e.target.value)} className={inputCls} /></div>
            {error && <p className="text-red-400">{error}</p>}
            <Button type="submit" className="w-full">تأكيد</Button>
          </form>
        </Modal>
      )}
    </div>
  );
};
