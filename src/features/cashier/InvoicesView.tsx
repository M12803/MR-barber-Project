import React, { useMemo, useState } from 'react';
import { Receipt, Search, Eye } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { formatCurrency, formatDateTime, isToday, localMonthKey } from '../../lib/utils';
import { listInvoices, returnProduct, returnedQty } from '../../services/invoiceService';
import { Invoice } from '../../types';
import { Modal } from '../../components/ui/Modal';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { inputCls, Page, PageHeader } from './ui';
import { ReceiptPanel } from './Receipts';
import { staffOf } from '../../lib/staff';

export const InvoicesView: React.FC = () => {
  const { db, currentUser, refreshDb } = useApp();
  const canReturn = currentUser?.role === 'ADMIN' || currentUser?.role === 'CASHIER';
  const [msg, setMsg] = useState('');
  const returnsOf = (invId: string) => (db.stockMovements || []).filter(m => m.type === 'RETURN' && !m.isVoided && m.invoiceId === invId);
  const doReturn = (movementId: string, left: number, name: string) => {
    const a = window.prompt(`كمية المرتجع من (${name})؟ المتاح ${left}`, '1');
    if (a === null) return;
    try { returnProduct(currentUser, movementId, Number(a)); setMsg(`تم إرجاع ${a} من ${name}: رجع للمخزن وخرج المبلغ من الدرج.`); refreshDb(); } catch (e) { setMsg((e as Error).message); }
  };
  const [q, setQ] = useState('');
  const [range, setRange] = useState<'all' | 'today' | 'month'>('today');
  const [emp, setEmp] = useState('');
  const [open, setOpen] = useState<Invoice | null>(null);

  const all = useMemo(() => listInvoices(db), [db]);
  const rows = all.filter(i => {
    if (range === 'today' && !isToday(i.createdAt)) return false;
    if (range === 'month' && localMonthKey(i.createdAt) !== localMonthKey(new Date().toISOString())) return false;
    if (emp && i.employeeId !== emp) return false;
    const s = q.trim().toLowerCase();
    return !s || i.invoiceNumber.toLowerCase().includes(s) || i.employeeName.includes(s) || (i.customerName || '').toLowerCase().includes(s);
  });
  const total = rows.reduce((t, i) => t + i.net, 0);

  return (
    <Page>
      <PageHeader icon={<Receipt className="w-5 h-5" />} title="سجل الفواتير" subtitle="كل العمليات. افتح أي فاتورة لعرضها أو إعادة طباعتها" />
      <div className="bg-dark-900 border border-dark-800 rounded-2xl p-4 flex items-center gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-500 absolute top-3.5 right-3.5" />
          <input className={inputCls + ' pr-10'} placeholder="ابحث برقم الفاتورة أو الموظف أو العميل" value={q} onChange={e => setQ(e.target.value)} />
        </div>
        <select className={inputCls + ' !w-48'} value={emp} onChange={e => setEmp(e.target.value)}>
          <option value="">كل الموظفين</option>
          {staffOf(db).map(e => <option key={e.id} value={e.id}>{e.name}</option>)}
        </select>
        <div className="flex bg-dark-850 border border-dark-700 rounded-xl p-1 text-xs font-bold">
          {([['today', 'اليوم'], ['month', 'هذا الشهر'], ['all', 'كل الفواتير']] as const).map(([id, l]) => (
            <button key={id} onClick={() => setRange(id)} className={`px-4 h-9 rounded-lg ${range === id ? 'bg-gold-500 text-dark-950' : 'text-slate-400'}`}>{l}</button>
          ))}
        </div>
      </div>

      <div className="bg-dark-900 border border-dark-800 rounded-2xl overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-dark-850 text-[11px] text-slate-400">
            <tr>
              <th className="text-right px-4 py-3 font-bold">رقم الفاتورة</th>
              <th className="text-right font-bold">التاريخ والوقت</th>
              <th className="text-right font-bold">الموظف</th>
              <th className="text-right font-bold">الكاشير</th>
              <th className="text-right font-bold">العميل</th>
              <th className="text-center font-bold">البنود</th>
              <th className="text-left font-bold">الصافي</th>
              <th className="text-center font-bold">الحالة</th>
              <th className="w-28" />
            </tr>
          </thead>
          <tbody className="divide-y divide-dark-800">
            {rows.length === 0 && <tr><td colSpan={9} className="text-center text-slate-500 text-xs py-14">لا توجد فواتير في هذه الفترة.</td></tr>}
            {rows.map(i => (
              <tr key={i.id} className="hover:bg-dark-850/40">
                <td className="px-4 py-3 font-mono font-black text-gold-300">{i.invoiceNumber || '-'}</td>
                <td className="text-slate-400 text-xs">{formatDateTime(i.createdAt)}</td>
                <td className="font-bold text-slate-100">{i.employeeName}</td>
                <td className="text-slate-400">{i.cashierName}</td>
                <td className="text-slate-400">{i.customerName || '-'}</td>
                <td className="text-center font-mono">{i.lines.length}</td>
                <td className="text-left font-mono font-black text-slate-100">{formatCurrency(i.net)}</td>
                <td className="text-center">{returnsOf(i.id).length > 0 ? <Badge variant="warning">فيها مرتجع</Badge> : <Badge variant="success">مكتملة</Badge>}</td>
                <td className="text-center"><Button size="sm" variant="outline-gold" onClick={() => setOpen(i)}><Eye className="w-3.5 h-3.5" />التفاصيل</Button></td>
              </tr>
            ))}
          </tbody>
          {rows.length > 0 && (
            <tfoot className="bg-dark-850">
              <tr><td colSpan={6} className="px-4 py-3 text-xs text-slate-400 font-bold">{rows.length} فاتورة</td><td className="text-left font-mono font-black text-gold-300">{formatCurrency(total)}</td><td colSpan={2} /></tr>
            </tfoot>
          )}
        </table>
      </div>

      {open && (
        <Modal isOpen onClose={() => setOpen(null)} title={`فاتورة ${open.invoiceNumber}`} subtitle="إيصال العميل ونسخة الموظف" maxWidth="4xl">
          {msg && <p className="mb-3 text-xs font-bold text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-2">{msg}</p>}
          {(open.lines.some(l => l.kind === 'product') || returnsOf(open.id).length > 0) && (
            <div className="mb-4 bg-dark-900 border border-dark-800 rounded-2xl p-4 text-xs">
              <p className="font-black text-slate-100 mb-2">المنتجات والمرتجعات</p>
              <table className="w-full">
                <tbody className="divide-y divide-dark-800">
                  {open.lines.filter(l => l.kind === 'product').map((l, idx) => {
                    const mv = l.movementId ? (db.stockMovements || []).find(m => m.id === l.movementId) : undefined;
                    const isVoided = mv?.isVoided === true;
                    const left = l.movementId && !isVoided ? l.quantity - returnedQty(db, l.movementId) : 0;
                    return (
                      <tr key={idx} className={isVoided ? 'opacity-50 line-through' : ''}>
                        <td className="py-2 font-bold text-slate-100">{l.name}</td>
                        <td className="font-mono text-slate-400">× {l.quantity}</td>
                        <td className="font-mono text-slate-300">{formatCurrency(l.amount)}</td>
                        <td className="text-slate-400">{isVoided ? 'ملغاة' : l.quantity - left > 0 ? `مرتجع ${l.quantity - left}` : ''}</td>
                        <td className="text-left">{canReturn && l.movementId && !isVoided && left > 0 && <Button size="sm" variant="outline-gold" onClick={() => doReturn(l.movementId!, left, l.name)}>إرجاع</Button>}</td>
                      </tr>
                    );
                  })}
                  {returnsOf(open.id).map(r => (
                    <tr key={r.id} className="text-amber-300">
                      <td className="py-2 font-bold">مرتجع: {r.productName}</td>
                      <td className="font-mono">× {r.quantity}</td>
                      <td className="font-mono">-{formatCurrency(r.total)}</td>
                      <td colSpan={2} className="text-[10px] text-slate-500">{formatDateTime(r.createdAt)} · {r.recordedByName}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {returnsOf(open.id).length > 0 && <p className="mt-2 font-black text-gold-300">الصافي بعد المرتجع: {formatCurrency(open.net - returnsOf(open.id).reduce((s, r) => s + r.total, 0))}</p>}
            </div>
          )}
          <div className="grid grid-cols-2 gap-4">
            <ReceiptPanel invoice={open} kind="customer" scale={0.7} />
            <ReceiptPanel invoice={open} kind="employee" scale={0.7} />
          </div>
        </Modal>
      )}
    </Page>
  );
};
