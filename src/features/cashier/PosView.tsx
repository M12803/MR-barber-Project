import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Minus, Trash2, Search, Scissors, Package, CheckCircle2, FilePlus2, Receipt, Lock } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { cn, formatCurrency, getServicePrice, soundFx } from '../../lib/utils';
import { checkoutInvoice, listInvoices } from '../../services/invoiceService';
import { Invoice } from '../../types';
import { dbStorage } from '../../lib/db/storage';
import { Button } from '../../components/ui/Button';
import { inputCls, Notice, Page, PageHeader } from './ui';
import { ReceiptPanel } from './Receipts';

interface Line {
  key: string;
  kind: 'service' | 'product';
  itemId: string;
  qty: number;
  price: string; // text so the admin can type a price
  edited: boolean; // admin typed this price by hand
  employeeId: string; // '' = the responsible employee
}

let seq = 0;

/** Invoice screen: browse and search on the right, the items table in the middle, the totals panel on the left. */
export const PosView: React.FC<{ mode?: 'service' | 'goods' }> = ({ mode = 'service' }) => {
  const goods = mode === 'goods';
  const { db, currentUser, refreshDb, setCurrentView } = useApp();
  const isAdmin = currentUser?.role === 'ADMIN';
  // haircut invoice: the barber who served. Product sale: the seller (the cashier's own record is allowed, a barber too).
  const isBarber = currentUser?.role === 'EMPLOYEE'; // employee mode: a barber sells in his own name only
  const employees = db.employees.filter(e => e.isActive && (goods || e.jobRole !== 'CASHIER') && (!isBarber || e.id === currentUser?.employeeId));
  const ownEmployee = goods && currentUser?.employeeId && employees.some(e => e.id === currentUser.employeeId) ? currentUser.employeeId : '';
  const services = db.services.filter(s => s.isActive !== false);
  const products = db.products.filter(p => p.isActive);

  const [employeeId, setEmployeeId] = useState(ownEmployee);
  const [customer, setCustomer] = useState('');
  const [notes, setNotes] = useState('');
  const [discount, setDiscount] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [tab, setTab] = useState<'service' | 'product'>(goods ? 'product' : 'service');
  const [q, setQ] = useState('');
  const [err, setErr] = useState('');
  const [saved, setSaved] = useState<Invoice | null>(null);
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(t);
  }, []);

  const nextNumber = useMemo(() => {
    const n = listInvoices(db).reduce((m, i) => Math.max(m, Number(i.invoiceNumber.replace(/\D/g, '')) || 0), 0) + 1;
    return `INV-${String(n).padStart(4, '0')}`;
  }, [db]);

  if (!currentUser || (currentUser.role !== 'ADMIN' && currentUser.role !== 'CASHIER' && !(isBarber && goods))) return null;

  const priceFor = (kind: Line['kind'], itemId: string, empId: string): number => {
    if (kind === 'service') {
      const sv = db.services.find(s => s.id === itemId);
      return sv ? getServicePrice(sv, empId || employeeId) : 0;
    }
    return db.products.find(p => p.id === itemId)?.salePrice ?? 0;
  };

  const stockLeft = (productId: string, exceptKey?: string) => {
    const p = db.products.find(x => x.id === productId);
    const used = lines.filter(l => l.kind === 'product' && l.itemId === productId && l.key !== exceptKey).reduce((t, l) => t + l.qty, 0);
    return (p?.stock ?? 0) - used;
  };

  const addItem = (kind: Line['kind'], itemId: string) => {
    setErr('');
    setSaved(null);
    if (kind === 'product') {
      const existing = lines.find(l => l.kind === 'product' && l.itemId === itemId);
      if (stockLeft(itemId) < 1) return setErr('الكمية المتاحة من هذا الصنف لا تكفي');
      if (existing) return setLines(ls => ls.map(l => (l.key === existing.key ? { ...l, qty: l.qty + 1 } : l)));
    }
    setLines(ls => [...ls, { key: `l${++seq}`, kind, itemId, qty: 1, price: String(priceFor(kind, itemId, '')), edited: false, employeeId: '' }]);
  };

  const patch = (key: string, p: Partial<Line>) => setLines(ls => ls.map(l => (l.key === key ? { ...l, ...p } : l)));

  const changeEmployee = (id: string) => {
    setEmployeeId(id);
    setLines(ls => ls.map(l => (l.kind === 'service' && !l.edited && !l.employeeId ? { ...l, price: String(priceFor('service', l.itemId, id)) } : l)));
  };
  const changeLineEmployee = (l: Line, id: string) => {
    patch(l.key, { employeeId: id, ...(l.kind === 'service' && !l.edited ? { price: String(priceFor('service', l.itemId, id || employeeId)) } : {}) });
  };

  const amount = (l: Line) => (Number(l.price) || 0) * l.qty;
  const servicesTotal = lines.filter(l => l.kind === 'service').reduce((t, l) => t + amount(l), 0);
  const goodsTotal = lines.filter(l => l.kind === 'product').reduce((t, l) => t + amount(l), 0);
  const gross = servicesTotal + goodsTotal;
  const disc = isAdmin ? Math.max(0, Number(discount) || 0) : 0;
  const net = gross - disc;
  const canSubmit = !!employeeId && lines.length > 0;

  const submit = () => {
    setErr('');
    if (!employeeId) return setErr(goods ? 'اختر الموظف البائع أولاً' : 'اختر الموظف المسؤول أولاً');
    if (!lines.length) return setErr('أضف بنداً واحداً على الأقل');
    try {
      const r = checkoutInvoice(
        currentUser,
        employeeId,
        lines.map(l => ({ kind: l.kind, itemId: l.itemId, quantity: l.qty, price: Number(l.price), employeeId: l.employeeId || undefined })),
        customer,
        notes,
        { discount: disc }
      );
      soundFx.playSuccess();
      soundFx.playCash();
      refreshDb();
      setSaved(dbStorage.getDb().invoices?.find(i => i.id === r.invoiceId) || null);
      setLines([]);
      setCustomer('');
      setNotes('');
      setDiscount('');
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  const reset = () => {
    setSaved(null);
    setErr('');
    setEmployeeId(ownEmployee);
  };

  if (saved) {
    return (
      <Page>
        <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-2xl p-5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <CheckCircle2 className="w-12 h-12 text-emerald-400" />
            <div>
              <h2 className="text-xl font-black text-emerald-300">تم تسجيل الفاتورة بنجاح</h2>
              <p className="text-xs text-slate-400 mt-1">تم حفظ العملية وتحديث الدرج والمخزون</p>
            </div>
          </div>
          <div className="flex items-center gap-8 text-right">
            <Fact l="رقم الفاتورة" v={saved.invoiceNumber} mono />
            <Fact l="الموظف المسؤول" v={saved.employeeName} />
            <Fact l="الكاشير" v={saved.cashierName} />
            <Fact l="الصافي" v={formatCurrency(saved.net)} mono gold />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <ReceiptPanel invoice={saved} kind="customer" />
          <ReceiptPanel invoice={saved} kind="employee" />
        </div>
        <div className="flex gap-3">
          <Button className="h-12 px-8" onClick={reset}><FilePlus2 className="w-5 h-5" />فاتورة جديدة</Button>
          <Button variant="secondary" className="h-12 px-6" onClick={() => setCurrentView(isBarber ? 'employee-home' : 'invoices')}><Receipt className="w-5 h-5" />{isBarber ? 'حسابي' : 'سجل الفواتير'}</Button>
        </div>
      </Page>
    );
  }

  const q2 = q.trim().toLowerCase();
  const shownServices = services.filter(s => s.name.toLowerCase().includes(q2));
  const shownProducts = products.filter(p => p.name.toLowerCase().includes(q2));

  return (
    <Page>
      <PageHeader icon={<FilePlus2 className="w-5 h-5" />} title={goods ? 'بيع منتجات' : 'فاتورة جديدة'} subtitle={goods ? 'فاتورة بيع منتجات مستقلة · اختر المنتج ليُضاف، والبيع ينقص المخزون ويدخل الدرج' : 'فاتورة خدمات حلاقة · اختر الموظف ثم اضغط على الخدمة لإضافتها'} />

      {/* invoice data */}
      <div className="bg-dark-900 border border-dark-800 rounded-2xl p-4 grid grid-cols-[170px_1fr_260px_200px] gap-5 items-start">
        <div>
          <span className="text-[11px] text-slate-400 font-bold">رقم الفاتورة</span>
          <p className="font-mono font-black text-gold-300 text-lg mt-1">{nextNumber}</p>
          <p className="text-[11px] text-slate-500 mt-0.5">{new Intl.DateTimeFormat('ar-EG', { dateStyle: 'medium', timeStyle: 'short' }).format(now)}</p>
        </div>
        <div>
          <span className="block text-[11px] text-slate-400 font-bold mb-1.5">{goods ? 'الموظف البائع' : 'الموظف المسؤول عن الخدمة'} <span className="text-red-400">*</span></span>
          <div className="flex flex-wrap gap-2">
            {employees.map(e => (
              <button
                key={e.id}
                type="button"
                onClick={() => changeEmployee(e.id)}
                className={cn('h-11 px-4 rounded-xl border text-sm font-bold transition', employeeId === e.id ? 'bg-gold-500 text-dark-950 border-gold-300' : 'bg-dark-850 text-slate-300 border-dark-700 hover:border-gold-500/50')}
              >
                {e.name}
              </button>
            ))}
          </div>
        </div>
        <label className="block">
          <span className="block text-[11px] text-slate-400 font-bold mb-1.5">اسم العميل (اختياري)</span>
          <input className={inputCls} value={customer} onChange={e => setCustomer(e.target.value)} placeholder="عميل نقدي" />
        </label>
        <div>
          <span className="text-[11px] text-slate-400 font-bold">الكاشير المسجل</span>
          <p className="font-bold text-slate-100 mt-1.5 text-sm">{currentUser.displayName}</p>
          <p className="text-[11px] text-slate-500">يتحدد من الحساب الحالي</p>
        </div>
      </div>

      <div className="grid grid-cols-[330px_1fr_310px] gap-4 items-start">
        {/* catalog (right in RTL) */}
        <div className="bg-dark-900 border border-dark-800 rounded-2xl p-4 space-y-3">
          <div className="flex items-center gap-2 text-sm font-black text-gold-300 bg-gold-500/10 border border-gold-500/30 rounded-xl h-11 px-4">
            {goods ? <Package className="w-4 h-4" /> : <Scissors className="w-4 h-4" />}
            {goods ? 'المنتجات' : 'الخدمات'}
          </div>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-500 absolute top-3.5 right-3.5" />
            <input className={inputCls + ' pr-10'} placeholder={goods ? 'ابحث عن منتج...' : 'ابحث عن خدمة...'} value={q} onChange={e => setQ(e.target.value)} />
          </div>
          <div className="space-y-2 max-h-[430px] overflow-y-auto pl-1">
            {!goods &&
              shownServices.map(s => (
                <button key={s.id} type="button" onClick={() => addItem('service', s.id)} className="w-full text-right bg-dark-850 hover:bg-dark-800 border border-dark-750 hover:border-gold-500/50 rounded-xl px-4 py-3 flex items-center justify-between transition">
                  <div>
                    <span className="font-bold text-sm text-slate-100 block">{s.name}</span>
                    <span className="text-[11px] text-slate-500">خدمة · متاحة</span>
                  </div>
                  <span className="font-mono font-black text-gold-300">{formatCurrency(getServicePrice(s, employeeId))}</span>
                </button>
              ))}
            {goods &&
              shownProducts.map(p => {
                const left = stockLeft(p.id);
                return (
                  <button key={p.id} type="button" disabled={left < 1} onClick={() => addItem('product', p.id)} className="w-full text-right bg-dark-850 hover:bg-dark-800 border border-dark-750 hover:border-gold-500/50 rounded-xl px-4 py-3 flex items-center justify-between transition disabled:opacity-40 disabled:pointer-events-none">
                    <div>
                      <span className="font-bold text-sm text-slate-100 block">{p.name}</span>
                      <span className={cn('text-[11px] font-bold', left < 1 ? 'text-red-400' : left <= p.lowStockThreshold ? 'text-amber-400' : 'text-slate-500')}>{left < 1 ? 'نفد المخزون' : `متاح في المخزن: ${left} قطعة`}</span>
                    </div>
                    <span className="font-mono font-black text-gold-300">{formatCurrency(p.salePrice)}</span>
                  </button>
                );
              })}
            {((!goods && shownServices.length === 0) || (goods && shownProducts.length === 0)) && <p className="text-xs text-slate-500 text-center py-6">لا توجد نتائج</p>}
          </div>
        </div>

        {/* items table (middle) */}
        <div className="bg-dark-900 border border-dark-800 rounded-2xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-dark-800 flex items-center justify-between">
            <h3 className="text-sm font-black text-slate-100">بنود الفاتورة</h3>
            <span className="text-xs text-slate-500 font-mono">{lines.length} بند</span>
          </div>
          <table className="w-full text-sm">
            <thead className="bg-dark-850 text-[11px] text-slate-400">
              <tr>
                <th className="text-right px-4 py-2.5 font-bold">الصنف</th>
                <th className="text-right font-bold">النوع</th>
                <th className="text-right font-bold">الموظف</th>
                <th className="text-center font-bold w-[110px]">الكمية</th>
                <th className="text-center font-bold w-[100px]">السعر</th>
                <th className="text-left font-bold w-[90px]">الإجمالي</th>
                <th className="w-10" />
              </tr>
            </thead>
            <tbody className="divide-y divide-dark-800">
              {lines.length === 0 && (
                <tr><td colSpan={7} className="text-center text-slate-500 text-xs py-16">لا توجد بنود. اختر خدمة أو منتجاً من القائمة على اليمين.</td></tr>
              )}
              {lines.map(l => {
                const name = l.kind === 'service' ? db.services.find(s => s.id === l.itemId)?.name : db.products.find(p => p.id === l.itemId)?.name;
                const max = l.kind === 'product' ? stockLeft(l.itemId, l.key) : 1;
                return (
                  <tr key={l.key} className="hover:bg-dark-850/40">
                    <td className="px-4 py-3 font-bold text-slate-100">{name}</td>
                    <td className="text-slate-400 text-xs">{l.kind === 'service' ? 'خدمة' : 'بيع منتج'}</td>
                    <td>
                      <select className="bg-dark-850 border border-dark-700 rounded-lg h-9 px-2 text-xs text-slate-200 w-[110px]" value={l.employeeId} onChange={e => changeLineEmployee(l, e.target.value)}>
                        <option value="">الأساسي</option>
                        {employees.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}
                      </select>
                    </td>
                    <td>
                      {l.kind === 'product' ? (
                        <div className="flex items-center justify-center gap-1">
                          <button type="button" className="w-8 h-8 rounded-lg bg-dark-800 border border-dark-700 text-slate-300 flex items-center justify-center" onClick={() => patch(l.key, { qty: Math.max(1, l.qty - 1) })}><Minus className="w-3.5 h-3.5" /></button>
                          <span className="w-8 text-center font-mono font-bold">{l.qty}</span>
                          <button type="button" className="w-8 h-8 rounded-lg bg-dark-800 border border-dark-700 text-slate-300 flex items-center justify-center disabled:opacity-30" disabled={l.qty >= max} onClick={() => patch(l.key, { qty: l.qty + 1 })}><Plus className="w-3.5 h-3.5" /></button>
                        </div>
                      ) : (
                        <span className="block text-center font-mono text-slate-400">1</span>
                      )}
                    </td>
                    <td className="text-center">
                      {isAdmin ? (
                        <input type="number" min="0" step="any" className="w-[84px] bg-dark-850 border border-dark-700 rounded-lg h-9 px-2 text-center font-mono text-sm text-slate-100" value={l.price} onChange={e => patch(l.key, { price: e.target.value, edited: true })} />
                      ) : (
                        <span className="font-mono text-slate-200 inline-flex items-center gap-1">{formatCurrency(Number(l.price), '')}<Lock className="w-3 h-3 text-slate-600" /></span>
                      )}
                    </td>
                    <td className="text-left font-mono font-black text-gold-300 pl-3">{formatCurrency(amount(l), '')}</td>
                    <td>
                      <button type="button" title="حذف البند" onClick={() => setLines(ls => ls.filter(x => x.key !== l.key))} className="w-9 h-9 rounded-lg text-red-400 hover:bg-red-500/10 flex items-center justify-center"><Trash2 className="w-4 h-4" /></button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="p-4 border-t border-dark-800">
            <input className={inputCls} placeholder="ملاحظات على الفاتورة (اختياري)" value={notes} onChange={e => setNotes(e.target.value)} />
          </div>
        </div>

        {/* summary (left in RTL) */}
        <div className="bg-dark-900 border border-gold-500/25 rounded-2xl p-5 space-y-3 sticky top-4">
          <h3 className="text-sm font-black text-slate-100">ملخص الفاتورة</h3>
          <SumRow l="إجمالي الخدمات" v={formatCurrency(servicesTotal)} />
          <SumRow l="إجمالي المنتجات" v={formatCurrency(goodsTotal)} />
          {isAdmin ? (
            <label className="flex items-center justify-between gap-3 text-sm">
              <span className="text-slate-400">الخصم</span>
              <input type="number" min="0" step="any" className="w-[110px] bg-dark-850 border border-dark-700 rounded-lg h-9 px-2 text-center font-mono text-slate-100" placeholder="0" value={discount} onChange={e => setDiscount(e.target.value)} />
            </label>
          ) : (
            <div className="flex items-center justify-between text-sm"><span className="text-slate-400">الخصم</span><span className="text-[11px] text-slate-500 flex items-center gap-1"><Lock className="w-3 h-3" />بصلاحية الأدمن</span></div>
          )}
          <div className="border-t border-dark-700 pt-3">
            <span className="text-xs text-slate-400 font-bold">إجمالي الفاتورة</span>
            <p className="text-4xl font-black font-mono text-gold-300 mt-1">{formatCurrency(net)}</p>
          </div>
          <SumRow l="طريقة الدفع" v="كاش" />
          <SumRow l="المدفوع" v={formatCurrency(net)} />
          <SumRow l="المتبقي" v={formatCurrency(0)} />
          <div className="text-xs text-emerald-400 font-bold bg-emerald-500/10 border border-emerald-500/25 rounded-lg px-3 py-2">صافي حركة الدرج: +{formatCurrency(net)}</div>
          {err && <Notice tone="err">{err}</Notice>}
          <Button type="button" variant="gold" className="w-full h-14 text-lg" disabled={!canSubmit} onClick={submit}>تسجيل الفاتورة</Button>
          {!employeeId && <p className="text-[11px] text-amber-400 text-center">اختر الموظف لتفعيل التسجيل</p>}
        </div>
      </div>
    </Page>
  );
};

const SumRow: React.FC<{ l: string; v: string }> = ({ l, v }) => (
  <div className="flex items-center justify-between text-sm"><span className="text-slate-400">{l}</span><span className="font-mono font-bold text-slate-100">{v}</span></div>
);
const Fact: React.FC<{ l: string; v: string; mono?: boolean; gold?: boolean }> = ({ l, v, mono, gold }) => (
  <div><span className="text-[11px] text-slate-400 block">{l}</span><span className={cn('font-black text-lg', mono && 'font-mono', gold ? 'text-gold-300' : 'text-slate-100')}>{v}</span></div>
);
