import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { formatCurrency, getServicePrice, soundFx } from '../../lib/utils';
import { operationService } from '../../services/operationService';
import { productService } from '../../services/productService';
import { Button } from '../../components/ui/Button';
import { Plus, Trash2, Receipt } from 'lucide-react';

const inputCls =
  'bg-dark-850 border border-dark-750 rounded-xl px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-gold-500/60';

interface Line {
  kind: 'service' | 'product';
  itemId: string;
  qty: string;
  price: string;
}

/**
 * Cashier: one invoice with several lines (services and/or goods). Service prices come from the
 * admin price list (the chosen employee's own price if one is set); everything posts to the
 * same cash drawer as the rest of the app.
 */
export const CashierView: React.FC = () => {
  const { db, currentUser, refreshDb } = useApp();
  const isAdmin = currentUser?.role === 'ADMIN';

  const employees = db.employees.filter(e => e.isActive);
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

  if (!currentUser || !isAdmin) return null;

  const setLine = (i: number, patch: Partial<Line>) => setLines(ls => ls.map((l, k) => (k === i ? { ...l, ...patch } : l)));

  const changeKind = (i: number, kind: Line['kind']) => {
    if (kind === 'service') return setLines(ls => ls.map((l, k) => (k === i ? serviceLine(employeeId) : l)));
    const p = products[0];
    setLine(i, { kind, itemId: p?.id || '', qty: '1', price: p ? String(p.salePrice) : '' });
  };

  const changeItem = (i: number, itemId: string) => {
    if (lines[i].kind === 'service') {
      const sv = db.services.find(x => x.id === itemId);
      setLine(i, { itemId, price: sv ? String(getServicePrice(sv, employeeId)) : '' });
    } else {
      const p = db.products.find(x => x.id === itemId);
      setLine(i, { itemId, price: p ? String(p.salePrice) : '' });
    }
  };

  const changeEmployee = (empId: string) => {
    setEmployeeId(empId);
    setLines(ls =>
      ls.map(l => {
        const sv = l.kind === 'service' ? db.services.find(x => x.id === l.itemId) : undefined;
        return sv ? { ...l, price: String(getServicePrice(sv, empId)) } : l;
      })
    );
  };

  const total = lines.reduce((t, l) => t + (Number(l.price) || 0) * (l.kind === 'product' ? Number(l.qty) || 0 : 1), 0);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setDone('');
    if (!employeeId) return alert('اختر الموظف');
    if (lines.length === 0) return alert('أضف بنداً واحداً على الأقل');
    // Validate everything first so an invoice is never half-recorded
    for (const l of lines) {
      const price = Number(l.price);
      if (!l.itemId || l.price.trim() === '' || !Number.isFinite(price) || price < 0) return alert('راجع البنود: اختر الصنف وحدد سعراً صحيحاً');
      if (l.kind === 'service' && !(price > 0)) return alert('سعر الخدمة غير محدد');
      if (l.kind === 'product') {
        const q = Number(l.qty);
        const p = db.products.find(x => x.id === l.itemId);
        if (!p || !Number.isInteger(q) || q <= 0) return alert('الكمية يجب أن تكون عدداً صحيحاً أكبر من صفر');
        const same = lines.filter(x => x.kind === 'product' && x.itemId === l.itemId).reduce((t, x) => t + (Number(x.qty) || 0), 0);
        if (same > p.stock) return alert(`الكمية المتاحة من (${p.name}) هي ${p.stock} فقط`);
      }
    }
    const empName = db.employees.find(x => x.id === employeeId)?.name || '';
    const note = [customer.trim() && `العميل: ${customer.trim()}`, notes.trim()].filter(Boolean).join(' - ');
    const actor = { userId: currentUser.id, name: currentUser.displayName };
    try {
      for (const l of lines) {
        if (l.kind === 'service') {
          operationService.addServiceSale(currentUser, employeeId, l.itemId, note, Number(l.price));
        } else {
          productService.sell(l.itemId, Number(l.qty), Number(l.price), actor, customer, [`الموظف: ${empName}`, notes.trim()].filter(Boolean).join(' - '));
        }
      }
    } catch (err) {
      alert((err as Error).message);
      refreshDb();
      return;
    }
    soundFx.playSuccess();
    soundFx.playCash();
    setDone(`تم تسجيل الفاتورة بإجمالي ${formatCurrency(total)}`);
    setLines([serviceLine(employeeId)]);
    setCustomer('');
    setNotes('');
    refreshDb();
  };

  return (
    <div className="flex-1 p-6 space-y-6 overflow-y-auto bg-dark-950">
      <div>
        <h2 className="text-xl font-black text-slate-100 flex items-center gap-2 font-display">
          <Receipt className="w-5 h-5 text-gold-400" />
          <span>الكاشير</span>
        </h2>
        <p className="text-xs text-slate-400 mt-1">اختر الموظف والخدمات أو البضاعة. السعر يتعبأ تلقائياً من قائمة الأسعار ويدخل الدرج.</p>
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
            <label className="block text-slate-300 font-bold mb-1">اسم العميل (اختياري)</label>
            <input className={inputCls + ' w-full'} value={customer} onChange={e => setCustomer(e.target.value)} />
          </div>
        </div>

        <div className="space-y-2">
          {lines.map((l, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2 bg-dark-850 rounded-xl p-2">
              <select className={inputCls} value={l.kind} onChange={e => changeKind(i, e.target.value as Line['kind'])}>
                <option value="service">خدمة</option>
                <option value="product">بضاعة</option>
              </select>
              <select className={inputCls + ' flex-1 min-w-[140px]'} value={l.itemId} onChange={e => changeItem(i, e.target.value)}>
                {l.kind === 'service'
                  ? services.map(sv => <option key={sv.id} value={sv.id}>{sv.name}</option>)
                  : products.map(p => <option key={p.id} value={p.id}>{p.name} (متاح {p.stock})</option>)}
              </select>
              {l.kind === 'product' && (
                <input type="number" min="1" title="الكمية" className={inputCls + ' w-16 font-mono'} value={l.qty} onChange={e => setLine(i, { qty: e.target.value })} />
              )}
              <input type="number" min="0" title="السعر" className={inputCls + ' w-24 font-mono'} value={l.price} onChange={e => setLine(i, { price: e.target.value })} />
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
          <span className="text-base font-black text-gold-300">الإجمالي: {formatCurrency(total)}</span>
          <Button type="submit" variant="gold">تسجيل الفاتورة</Button>
        </div>
        {done && <p className="text-emerald-400 font-bold">{done}</p>}
      </form>
    </div>
  );
};
