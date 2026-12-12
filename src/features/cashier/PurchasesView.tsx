import React, { useState } from 'react';
import { ShoppingCart, Plus, Trash2 } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { formatCurrency, formatDateTime, soundFx } from '../../lib/utils';
import { recordPurchase } from '../../services/invoiceService';
import { dbStorage } from '../../lib/db/storage';
import { Product } from '../../types';
import { Button } from '../../components/ui/Button';
import { Card, Field, inputCls, Notice, Page, PageHeader, StatCard } from './ui';

const NEW = '__new__';
interface PLine { key: number; productId: string; qty: string; cost: string; newName: string; newSale: string }
let k = 0;

/** Purchases: goods bought from a supplier. Stock goes up and the cash leaves the drawer, all in one write. */
export const PurchasesView: React.FC = () => {
  const { db, currentUser, refreshDb } = useApp();
  const isAdmin = currentUser?.role === 'ADMIN';
  const products = db.products.filter(p => p.isActive);
  const blank = (list: Product[] = products): PLine => ({ key: ++k, productId: list[0]?.id || (isAdmin ? NEW : ''), qty: '1', cost: list[0] ? String(list[0].costPrice || '') : '', newName: '', newSale: '' });
  const [supplier, setSupplier] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<PLine[]>(() => [blank()]);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  const setLine = (key: number, p: Partial<PLine>) => setLines(ls => ls.map(l => (l.key === key ? { ...l, ...p } : l)));
  const pickProduct = (key: number, id: string) => {
    const p = db.products.find(x => x.id === id);
    setLine(key, { productId: id, cost: p ? String(p.costPrice || '') : '' });
  };
  const total = lines.reduce((t, l) => t + (Number(l.qty) || 0) * (Number(l.cost) || 0), 0);
  const recent = (db.stockMovements || []).filter(m => m.type === 'PURCHASE').slice(0, 12);
  const monthSpent = (db.stockMovements || []).filter(m => m.type === 'PURCHASE' && !m.isVoided).reduce((s, m) => s + m.total, 0);

  const submit = () => {
    setMsg(null);
    try {
      const r = recordPurchase(
        currentUser,
        lines.map(l => ({ productId: l.productId === NEW ? '' : l.productId, quantity: Number(l.qty), unitCost: Number(l.cost), newProduct: l.productId === NEW ? { name: l.newName, salePrice: Number(l.newSale) } : undefined })),
        supplier,
        notes
      );
      soundFx.playCash();
      setMsg({ tone: 'ok', text: `تم تسجيل المشتريات (${r.lineCount} صنف) بإجمالي ${formatCurrency(r.total)}. زاد المخزون وخرج المبلغ من الدرج.` });
      refreshDb();
      const latestProducts = dbStorage.getDb().products.filter(p => p.isActive);
      setLines([blank(latestProducts)]);
      setSupplier('');
      setNotes('');
    } catch (e) {
      setMsg({ tone: 'err', text: (e as Error).message });
    }
  };

  return (
    <Page>
      <PageHeader icon={<ShoppingCart className="w-5 h-5" />} title="المشتريات" subtitle="تسجيل بضاعة اشتريتها من مورد. المخزون يزيد والمبلغ يخرج من الدرج، ولا يتغير شيء قبل الضغط على التسجيل" />
      <div className="grid grid-cols-3 gap-4">
        <StatCard label="إجمالي المشتريات" value={formatCurrency(monthSpent)} tone="gold" hint="كل الحركات غير الملغاة" />
        <StatCard label="أصناف في المخزن" value={products.length} />
        <StatCard label="إجمالي هذه العملية" value={formatCurrency(total)} />
      </div>

      <Card title="عملية شراء جديدة">
        {products.length === 0 && !isAdmin ? (
          <Notice tone="err">لا توجد منتجات مفعلة في المخزن حالياً. أضف منتجاً جديداً من صفحة المخزون الأول، وبعدها سجّل الشراء.</Notice>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-4 mb-4">
              <Field label="اسم المورد"><input className={inputCls} placeholder="اختياري" value={supplier} onChange={e => setSupplier(e.target.value)} /></Field>
              <Field label="ملاحظات"><input className={inputCls} placeholder="رقم فاتورة المورد أو أي ملاحظة" value={notes} onChange={e => setNotes(e.target.value)} /></Field>
            </div>
            <table className="w-full text-sm">
              <thead className="bg-dark-850 text-[11px] text-slate-400">
                <tr><th className="text-right px-3 py-2.5 font-bold">الصنف</th><th className="text-center font-bold w-28">الكمية</th><th className="text-center font-bold w-36">سعر الشراء للوحدة</th><th className="text-left font-bold w-32 px-3">الإجمالي</th><th className="w-10" /></tr>
              </thead>
              <tbody className="divide-y divide-dark-800">
                {lines.map(l => (
                  <tr key={l.key}>
                    <td className="py-2.5 px-3">
                      <select className={inputCls} value={l.productId} onChange={e => pickProduct(l.key, e.target.value)}>
                        {!l.productId && <option value="">اختر المنتج...</option>}
                        {products.map(p => <option key={p.id} value={p.id}>{p.name} (المخزون {p.stock})</option>)}
                        {isAdmin && <option value={NEW}>+ منتج جديد</option>}
                      </select>
                      {l.productId === NEW && (
                        <div className="grid grid-cols-2 gap-2 mt-2">
                          <input className={inputCls} placeholder="اسم المنتج الجديد" value={l.newName} onChange={e => setLine(l.key, { newName: e.target.value })} />
                          <input type="number" min="0" step="any" className={inputCls + ' font-mono'} placeholder="سعر البيع" value={l.newSale} onChange={e => setLine(l.key, { newSale: e.target.value })} />
                        </div>
                      )}
                    </td>
                    <td className="px-2"><input type="number" min="1" step="1" className={inputCls + ' text-center font-mono'} value={l.qty} onChange={e => setLine(l.key, { qty: e.target.value })} /></td>
                    <td className="px-2"><input type="number" min="0" step="any" className={inputCls + ' text-center font-mono'} value={l.cost} onChange={e => setLine(l.key, { cost: e.target.value })} /></td>
                    <td className="text-left px-3 font-mono font-black text-gold-300">{formatCurrency((Number(l.qty) || 0) * (Number(l.cost) || 0))}</td>
                    <td><button type="button" title="حذف" onClick={() => setLines(ls => ls.filter(x => x.key !== l.key))} className="w-9 h-9 rounded-lg text-red-400 hover:bg-red-500/10 flex items-center justify-center"><Trash2 className="w-4 h-4" /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="flex items-center justify-between mt-4">
              <Button type="button" variant="secondary" className="h-11" onClick={() => setLines(ls => [...ls, blank()])}><Plus className="w-4 h-4" />إضافة صنف</Button>
              <div className="flex items-center gap-5">
                <span className="text-sm text-slate-400">إجمالي المشتريات <span className="font-mono font-black text-2xl text-gold-300 mr-2">{formatCurrency(total)}</span></span>
                <Button type="button" className="h-12 px-8" disabled={lines.length === 0} onClick={submit}>تسجيل المشتريات (يخرج من الدرج)</Button>
              </div>
            </div>
          </>
        )}
        {msg && <div className="mt-4"><Notice tone={msg.tone}>{msg.text}</Notice></div>}
      </Card>

      <Card title="آخر المشتريات">
        <table className="w-full text-sm">
          <thead className="text-[11px] text-slate-400"><tr><th className="text-right pb-2 font-bold">الكود</th><th className="text-right font-bold">الصنف</th><th className="text-center font-bold">الكمية</th><th className="text-center font-bold">سعر الوحدة</th><th className="text-right font-bold">المورد</th><th className="text-right font-bold">المسجل</th><th className="text-right font-bold">التاريخ</th><th className="text-left font-bold">الإجمالي</th></tr></thead>
          <tbody className="divide-y divide-dark-800">
            {recent.length === 0 && <tr><td colSpan={8} className="text-center text-xs text-slate-500 py-8">لا توجد مشتريات مسجلة.</td></tr>}
            {recent.map(m => (
              <tr key={m.id} className={m.isVoided ? 'opacity-40 line-through' : ''}>
                <td className="py-2.5 font-mono text-gold-400 text-xs">{m.movementNumber}</td><td className="font-bold text-slate-100">{m.productName}</td><td className="text-center font-mono">{m.quantity}</td><td className="text-center font-mono">{formatCurrency(m.unitPrice, '')}</td><td className="text-slate-400">{m.partyName || '-'}</td><td className="text-slate-400">{m.recordedByName}</td><td className="text-slate-500 text-xs">{formatDateTime(m.createdAt)}</td><td className="text-left font-mono font-black text-amber-400">{formatCurrency(m.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </Page>
  );
};
