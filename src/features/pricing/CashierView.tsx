import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { formatCurrency, getServicePrice, soundFx } from '../../lib/utils';
import { checkoutInvoice } from '../../services/invoiceService';
import { advanceService } from '../../services/advanceService';
import { expenseService } from '../../services/expenseService';
import { Button } from '../../components/ui/Button';
import { Plus, Trash2, Receipt } from 'lucide-react';

const inputCls =
  'bg-dark-850 border border-dark-750 rounded-xl px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-gold-500/60';

const NEW = '__new__';

interface Line {
  kind: 'service' | 'product' | 'purchase'; // product = sell goods, purchase = buy goods
  itemId: string;
  qty: string;
  price: string;
  newName?: string; // purchase of a product not in inventory yet (itemId = NEW)
  newSale?: string;
  edited?: boolean; // the admin typed this price by hand: keep it when the employee changes
}

/**
 * Cashier: one invoice with several lines (services and/or goods). Service prices come from the
 * admin price list (the chosen employee's own price if one is set); everything posts to the
 * same cash drawer as the rest of the app.
 */
export const CashierView: React.FC = () => {
  const { db, currentUser, refreshDb } = useApp();
  const isAdmin = currentUser?.role === 'ADMIN';
  const canUse = isAdmin || currentUser?.role === 'CASHIER';
  // the person who serves the customer is a barber, never a cashier account
  const employees = db.employees.filter(e => e.isActive && e.jobRole !== 'CASHIER');
  const services = db.services.filter(s => s.isActive !== false);
  const products = db.products.filter(p => p.isActive);

  const serviceLine = (empId: string): Line => {
    const sv = services[0];
    return { kind: 'service', itemId: sv?.id || '', qty: '1', price: sv ? String(getServicePrice(sv, empId)) : '' };
  };

  const [employeeId, setEmployeeId] = useState(employees[0]?.id || '');
  const [customer, setCustomer] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<Line[]>(() => [serviceLine(employees[0]?.id || '')]);
  const [done, setDone] = useState('');
  const [advAmount, setAdvAmount] = useState('');
  const [advReason, setAdvReason] = useState('');
  const [repay, setRepay] = useState<Record<string, string>>({});
  const [advMsg, setAdvMsg] = useState('');
  const [expItem, setExpItem] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expQty, setExpQty] = useState('');
  const [expNotes, setExpNotes] = useState('');
  const [expMsg, setExpMsg] = useState('');

  if (!currentUser || !canUse) return null;

  const setLine = (i: number, patch: Partial<Line>) => setLines(ls => ls.map((l, k) => (k === i ? { ...l, ...patch } : l)));

  const changeKind = (i: number, kind: Line['kind']) => {
    if (kind === 'service') return setLines(ls => ls.map((l, k) => (k === i ? serviceLine(employeeId) : l)));
    const p = products[0];
    if (kind === 'purchase') {
      return setLine(i, { kind, itemId: p?.id || NEW, qty: '1', price: p ? String(p.costPrice) : '', newName: '', newSale: '', edited: false });
    }
    setLine(i, { kind, itemId: p?.id || '', qty: '1', price: p ? String(p.salePrice) : '', edited: false });
  };

  const changeItem = (i: number, itemId: string) => {
    if (lines[i].kind === 'service') {
      const sv = db.services.find(x => x.id === itemId);
      setLine(i, { itemId, price: sv ? String(getServicePrice(sv, employeeId)) : '', edited: false });
    } else {
      const p = db.products.find(x => x.id === itemId);
      const unit = lines[i].kind === 'purchase' ? p?.costPrice : p?.salePrice;
      setLine(i, { itemId, price: p ? String(unit) : '', edited: false });
    }
  };

  const changeEmployee = (empId: string) => {
    setEmployeeId(empId);
    setLines(ls =>
      ls.map(l => {
        const sv = l.kind === 'service' ? db.services.find(x => x.id === l.itemId) : undefined;
        return sv && !l.edited ? { ...l, price: String(getServicePrice(sv, empId)) } : l;
      })
    );
  };

  const lineAmount = (l: Line) => (Number(l.price) || 0) * (l.kind === 'service' ? 1 : Number(l.qty) || 0);
  // money in (services + goods sold) minus money out (goods bought)
  const total = lines.reduce((t, l) => t + (l.kind === 'purchase' ? -1 : 1) * lineAmount(l), 0);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setDone('');
    if (!employeeId) return alert('اختر الموظف');
    if (lines.length === 0) return alert('أضف بنداً واحداً على الأقل');
    let result: { total: number; net: number };
    try {
      // All-or-nothing: either the whole invoice is saved in one write, or nothing is.
      result = checkoutInvoice(
        currentUser,
        employeeId,
        lines.map(l => ({
          kind: l.kind,
          itemId: l.itemId === NEW ? '' : l.itemId,
          quantity: l.kind === 'service' ? 1 : Number(l.qty),
          price: Number(l.price),
          newProduct: l.kind === 'purchase' && l.itemId === NEW ? { name: l.newName || '', salePrice: Number(l.newSale) } : undefined,
        })),
        customer,
        notes
      );
    } catch (err) {
      alert((err as Error).message);
      return;
    }
    soundFx.playSuccess();
    soundFx.playCash();
    setDone(`تم تسجيل الفاتورة، الصافي ${formatCurrency(result.net)}`);
    setLines([serviceLine(employeeId)]);
    setCustomer('');
    setNotes('');
    refreshDb();
  };

  const empAdvances = db.advances.filter(a => a.employeeId === employeeId && a.remainingAmount > 0 && a.status !== 'PENDING');
  const empName = employees.find(e => e.id === employeeId)?.name || '';

  const giveAdvance = (e: React.FormEvent) => {
    e.preventDefault();
    setAdvMsg('');
    try {
      advanceService.recordAdvance(currentUser, employeeId, Number(advAmount), advReason);
    } catch (err) {
      alert((err as Error).message);
      return;
    }
    soundFx.playCash();
    setAdvMsg(`تم تسجيل سلفة ${formatCurrency(Number(advAmount))} على ${empName} وخصمها من الدرج`);
    setAdvAmount('');
    setAdvReason('');
    refreshDb();
  };

  const takeRepayment = (id: string) => {
    setAdvMsg('');
    const amt = Number(repay[id]);
    try {
      advanceService.recordRepayment(currentUser, id, amt, 'سداد سجله الكاشير');
    } catch (err) {
      alert((err as Error).message);
      return;
    }
    soundFx.playCash();
    setAdvMsg(`تم تسجيل سداد ${formatCurrency(amt)} من ${empName} وإضافته للدرج`);
    setRepay(r => ({ ...r, [id]: '' }));
    refreshDb();
  };

  const recordExpense = (e: React.FormEvent) => {
    e.preventDefault();
    setExpMsg('');
    try {
      expenseService.recordExpense(currentUser, currentUser.displayName || '', expItem, Number(expAmount), expQty, undefined, expNotes);
    } catch (err) {
      alert((err as Error).message);
      return;
    }
    soundFx.playCash();
    setExpMsg(`تم تسجيل مصروف ${formatCurrency(Number(expAmount))} وخصمه من الدرج`);
    setExpItem('');
    setExpAmount('');
    setExpQty('');
    setExpNotes('');
    refreshDb();
  };

  return (
    <div className="flex-1 p-6 space-y-6 overflow-y-auto bg-dark-950">
      <div>
        <h2 className="text-xl font-black text-slate-100 flex items-center gap-2 font-display">
          <Receipt className="w-5 h-5 text-gold-400" />
          <span>الكاشير</span>
        </h2>
        <p className="text-xs text-slate-400 mt-1">اختر الموظف ثم أضف خدمات أو بيع بضاعة (ينقص المخزن ويدخل الدرج) أو شراء بضاعة (يزيد المخزن ويخرج من الدرج). أسعار الخدمات تتعبأ من قائمة الأسعار.</p>
      </div>

      <form onSubmit={submit} className="bg-dark-900 border border-dark-800 rounded-3xl p-5 space-y-4 text-xs max-w-3xl">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-slate-300 font-bold mb-1">الموظف</label>
            <select className={inputCls + ' w-full'} value={employeeId} onChange={e => changeEmployee(e.target.value)}>
              {employees.map(emp => (
                <option key={emp.id} value={emp.id}>{emp.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-slate-300 font-bold mb-1">اسم العميل أو المورد (اختياري)</label>
            <input className={inputCls + ' w-full'} value={customer} onChange={e => setCustomer(e.target.value)} />
          </div>
        </div>

        <div className="space-y-2">
          {lines.map((l, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2 bg-dark-850 rounded-xl p-2">
              <select className={inputCls} value={l.kind} onChange={e => changeKind(i, e.target.value as Line['kind'])}>
                <option value="service">خدمة</option>
                <option value="product">بيع بضاعة</option>
                <option value="purchase">شراء بضاعة</option>
              </select>
              <select className={inputCls + ' flex-1 min-w-[140px]'} value={l.itemId} onChange={e => changeItem(i, e.target.value)}>
                {l.kind === 'service'
                  ? services.map(sv => <option key={sv.id} value={sv.id}>{sv.name}</option>)
                  : products.map(p => <option key={p.id} value={p.id}>{p.name} (متاح {p.stock})</option>)}
                {l.kind === 'purchase' && isAdmin && <option value={NEW}>+ منتج جديد</option>}
              </select>
              {l.kind === 'purchase' && l.itemId === NEW && (
                <>
                  <input title="اسم المنتج الجديد" placeholder="اسم المنتج" className={inputCls + ' w-32'} value={l.newName || ''} onChange={e => setLine(i, { newName: e.target.value })} />
                  <input type="number" min="0" step="any" title="سعر البيع" placeholder="سعر البيع" className={inputCls + ' w-24 font-mono'} value={l.newSale || ''} onChange={e => setLine(i, { newSale: e.target.value })} />
                </>
              )}
              {l.kind !== 'service' && (
                <input type="number" min="1" title="الكمية" className={inputCls + ' w-16 font-mono'} value={l.qty} onChange={e => setLine(i, { qty: e.target.value })} />
              )}
              <input type="number" min="0" step="any" readOnly={!isAdmin && l.kind !== 'purchase'} title={l.kind === 'purchase' ? 'سعر الشراء للوحدة' : 'السعر'} className={inputCls + ' w-24 font-mono'} value={l.price} onChange={e => setLine(i, { price: e.target.value, edited: true })} />
              <button type="button" onClick={() => setLines(ls => ls.filter((_, k) => k !== i))} className="text-red-400 px-1" title="حذف البند">
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
          <Button type="button" variant="ghost" size="sm" onClick={() => setLines(ls => [...ls, serviceLine(employeeId)])}>
            <Plus className="w-4 h-4 ml-1" />
            <span>إضافة بند</span>
          </Button>
        </div>

        <div>
          <label className="block text-slate-300 font-bold mb-1">ملاحظات</label>
          <input className={inputCls + ' w-full'} value={notes} onChange={e => setNotes(e.target.value)} />
        </div>
        <div className="flex items-center justify-between">
          <span className="text-base font-black text-gold-300">{total < 0 ? 'الصافي (خارج من الدرج)' : 'الصافي'}: {formatCurrency(total)}</span>
          <Button type="submit" variant="gold">تسجيل الفاتورة</Button>
        </div>
        {done && <p className="text-emerald-400 font-bold">{done}</p>}
      </form>

      <div className="bg-dark-900 border border-dark-800 rounded-3xl p-5 space-y-3 text-xs max-w-3xl">
        <h3 className="text-sm font-black text-slate-100">سلف {empName || 'الموظف'} (الموظف المختار أعلاه)</h3>
        <form onSubmit={giveAdvance} className="flex flex-wrap items-center gap-2">
          <input type="number" min="0" step="any" placeholder="مبلغ السلفة" className={inputCls + ' w-28 font-mono'} value={advAmount} onChange={e => setAdvAmount(e.target.value)} />
          <input placeholder="السبب (اختياري)" className={inputCls + ' flex-1 min-w-[140px]'} value={advReason} onChange={e => setAdvReason(e.target.value)} />
          <Button type="submit" variant="gold" size="sm">تسجيل سلفة (تخرج من الدرج)</Button>
        </form>
        {empAdvances.length === 0 ? (
          <p className="text-slate-500">لا توجد سلف غير مسددة على هذا الموظف.</p>
        ) : (
          empAdvances.map(a => (
            <div key={a.id} className="flex flex-wrap items-center gap-2 bg-dark-850 rounded-xl p-2">
              <span className="font-mono text-slate-300">{a.advanceNumber}</span>
              <span className="text-slate-400">المبلغ {formatCurrency(a.amount)} · المتبقي</span>
              <span className="font-mono font-bold text-amber-400">{formatCurrency(a.remainingAmount)}</span>
              <input type="number" min="0" step="any" placeholder="مبلغ السداد" className={inputCls + ' w-28 font-mono mr-auto'} value={repay[a.id] || ''} onChange={e => setRepay(r => ({ ...r, [a.id]: e.target.value }))} />
              <Button type="button" variant="secondary" size="sm" onClick={() => takeRepayment(a.id)}>تسجيل سداد (يدخل الدرج)</Button>
            </div>
          ))
        )}
        {advMsg && <p className="text-emerald-400 font-bold">{advMsg}</p>}
      </div>

      <div className="bg-dark-900 border border-dark-800 rounded-3xl p-5 space-y-3 text-xs max-w-3xl">
        <h3 className="text-sm font-black text-slate-100">مصروف من الدرج</h3>
        <form onSubmit={recordExpense} className="flex flex-wrap items-center gap-2">
          <input placeholder="اسم المصروف (شفرات، شاي...)" className={inputCls + ' flex-1 min-w-[140px]'} value={expItem} onChange={e => setExpItem(e.target.value)} />
          <input type="number" min="0" step="any" placeholder="المبلغ" className={inputCls + ' w-24 font-mono'} value={expAmount} onChange={e => setExpAmount(e.target.value)} />
          <input placeholder="الكمية (اختياري)" className={inputCls + ' w-24'} value={expQty} onChange={e => setExpQty(e.target.value)} />
          <input placeholder="ملاحظات (اختياري)" className={inputCls + ' flex-1 min-w-[120px]'} value={expNotes} onChange={e => setExpNotes(e.target.value)} />
          <Button type="submit" variant="gold" size="sm">تسجيل مصروف (يخرج من الدرج)</Button>
        </form>
        {expMsg && <p className="text-emerald-400 font-bold">{expMsg}</p>}
      </div>
    </div>
  );
};
