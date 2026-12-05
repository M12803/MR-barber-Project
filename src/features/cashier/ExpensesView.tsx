import React, { useMemo, useRef, useState } from 'react';
import { Wallet, ImagePlus, X, Search } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { formatCurrency, formatDateTime, isToday, localMonthKey, soundFx } from '../../lib/utils';
import { expenseService } from '../../services/expenseService';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';
import { Card, Field, inputCls, Notice, Page, PageHeader, StatCard } from './ui';

const SUGGESTIONS = ['شاي', 'مياه', 'أدوات حلاقة', 'نظافة', 'صيانة', 'أخرى'];
const CATEGORIES = ['مستلزمات حلاقة', 'ضيافة ونظافة', 'صيانة وفواتير', 'أخرى'];
const UNITS = ['قطعة', 'علبة', 'كرتونة', 'كيلو', 'لتر'];

/** Shrinks a photo to a small JPEG so many receipts fit in the on-device storage. */
function shrinkImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) return reject(new Error('الملف ليس صورة'));
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const max = 900;
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k);
      c.height = Math.round(img.height * k);
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.7));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('تعذر قراءة الصورة')); };
    img.src = url;
  });
}

export const ExpensesView: React.FC = () => {
  const { db, currentUser, refreshDb } = useApp();
  const employees = db.employees.filter(e => e.isActive);
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [qty, setQty] = useState('');
  const [unit, setUnit] = useState('قطعة');
  const [category, setCategory] = useState(CATEGORIES[0]);
  const [by, setBy] = useState(currentUser?.displayName || '');
  const [notes, setNotes] = useState('');
  const [image, setImage] = useState('');
  const [msg, setMsg] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [q, setQ] = useState('');
  const [fCat, setFCat] = useState('');
  const [fBy, setFBy] = useState('');
  const [range, setRange] = useState<'today' | 'month' | 'all'>('today');
  const [view, setView] = useState('');
  const file = useRef<HTMLInputElement>(null);

  const all = db.expenses || [];
  const todays = all.filter(e => isToday(e.createdAt));
  const biggest = todays.reduce((m, e) => Math.max(m, e.amount), 0);
  const people = useMemo(() => Array.from(new Set([currentUser?.displayName || '', ...employees.map(e => e.name), ...all.map(e => e.recordedByName)].filter(Boolean))), [all, employees, currentUser]);

  const rows = all.filter(e => {
    if (range === 'today' && !isToday(e.createdAt)) return false;
    if (range === 'month' && localMonthKey(e.createdAt) !== localMonthKey(new Date().toISOString())) return false;
    if (fCat && e.category !== fCat) return false;
    if (fBy && e.recordedByName !== fBy) return false;
    const s = q.trim();
    return !s || e.itemName.includes(s) || (e.notes || '').includes(s);
  });

  const pick = async (f?: File) => {
    if (!f) return;
    try {
      setImage(await shrinkImage(f));
    } catch (e) {
      setMsg({ tone: 'err', text: (e as Error).message });
    }
  };

  const submit = (ev: React.FormEvent) => {
    ev.preventDefault();
    setMsg(null);
    try {
      expenseService.recordExpense(currentUser, by || currentUser?.displayName || '', name, Number(amount), qty.trim() ? `${qty.trim()} ${unit}` : '', category, notes, image || undefined);
    } catch (e) {
      return setMsg({ tone: 'err', text: (e as Error).message });
    }
    soundFx.playCash();
    setMsg({ tone: 'ok', text: `تم تسجيل مصروف ${formatCurrency(Number(amount))} وخصمه من الدرج` });
    setName(''); setAmount(''); setQty(''); setNotes(''); setImage('');
    if (file.current) file.current.value = '';
    refreshDb();
  };

  return (
    <Page>
      <PageHeader icon={<Wallet className="w-5 h-5" />} title="مصروفات الدرج" subtitle="كل مصروف يخرج من الدرج النقدي ويُسجل باسم المسؤول عنه" />
      <div className="grid grid-cols-3 gap-4">
        <StatCard label="مصروفات اليوم" value={formatCurrency(todays.reduce((s, e) => s + e.amount, 0))} tone="red" />
        <StatCard label="عدد العمليات" value={todays.length} />
        <StatCard label="أكبر مصروف اليوم" value={formatCurrency(biggest)} />
      </div>

      <Card title="تسجيل مصروف جديد">
        <form onSubmit={submit} className="space-y-4">
          <Field label="اسم المصروف" required>
            <input className={inputCls} placeholder="مثل: شاي، مياه، أدوات، نظافة..." value={name} onChange={e => setName(e.target.value)} />
            <div className="flex flex-wrap gap-2 mt-2">
              {SUGGESTIONS.map(s => (
                <button key={s} type="button" onClick={() => setName(s)} className={`h-8 px-3.5 rounded-full text-xs font-bold border transition ${name === s ? 'bg-gold-500 text-dark-950 border-gold-300' : 'bg-dark-850 text-slate-300 border-dark-700 hover:border-gold-500/50'}`}>{s}</button>
              ))}
            </div>
          </Field>
          <div className="grid grid-cols-4 gap-4">
            <Field label="المبلغ" required><input type="number" min="0" step="any" className={inputCls + ' font-mono'} placeholder="0" value={amount} onChange={e => setAmount(e.target.value)} /></Field>
            <Field label="الكمية ووحدة القياس">
              <div className="flex gap-2">
                <input type="number" min="0" step="any" className={inputCls + ' font-mono !w-20'} placeholder="2" value={qty} onChange={e => setQty(e.target.value)} />
                <select className={inputCls} value={unit} onChange={e => setUnit(e.target.value)}>{UNITS.map(u => <option key={u}>{u}</option>)}</select>
              </div>
            </Field>
            <Field label="التصنيف"><select className={inputCls} value={category} onChange={e => setCategory(e.target.value)}>{CATEGORIES.map(c => <option key={c}>{c}</option>)}</select></Field>
            <Field label="المسؤول عن المصروف"><select className={inputCls} value={by} onChange={e => setBy(e.target.value)}>{people.map(p => <option key={p}>{p}</option>)}</select></Field>
          </div>
          <div className="grid grid-cols-[1fr_260px] gap-4 items-end">
            <Field label="ملاحظات"><input className={inputCls} placeholder="ملاحظات اختيارية" value={notes} onChange={e => setNotes(e.target.value)} /></Field>
            <div>
              <input ref={file} type="file" accept="image/*" className="hidden" onChange={e => pick(e.target.files?.[0])} />
              {image ? (
                <div className="flex items-center gap-3 bg-dark-850 border border-dark-700 rounded-xl p-1.5">
                  <img src={image} alt="" className="w-9 h-9 rounded-lg object-cover" />
                  <span className="text-xs text-emerald-400 font-bold flex-1">تم إرفاق الإيصال</span>
                  <button type="button" onClick={() => { setImage(''); if (file.current) file.current.value = ''; }} className="p-2 text-slate-400"><X className="w-4 h-4" /></button>
                </div>
              ) : (
                <Button type="button" variant="secondary" className="w-full h-11" onClick={() => file.current?.click()}><ImagePlus className="w-4 h-4" />صورة إيصال المصروف (اختياري)</Button>
              )}
            </div>
          </div>
          {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
          <Button type="submit" className="h-12 px-8">تسجيل مصروف (يخرج من الدرج)</Button>
        </form>
      </Card>

      <Card title="سجل المصروفات">
        <div className="flex items-center gap-3 mb-4">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-500 absolute top-3.5 right-3.5" />
            <input className={inputCls + ' pr-10'} placeholder="بحث في المصروفات" value={q} onChange={e => setQ(e.target.value)} />
          </div>
          <select className={inputCls + ' !w-44'} value={fCat} onChange={e => setFCat(e.target.value)}><option value="">كل التصنيفات</option>{CATEGORIES.map(c => <option key={c}>{c}</option>)}</select>
          <select className={inputCls + ' !w-44'} value={fBy} onChange={e => setFBy(e.target.value)}><option value="">كل المسؤولين</option>{people.map(p => <option key={p}>{p}</option>)}</select>
          <div className="flex bg-dark-850 border border-dark-700 rounded-xl p-1 text-xs font-bold">
            {([['today', 'اليوم'], ['month', 'الشهر'], ['all', 'الكل']] as const).map(([id, l]) => (
              <button key={id} onClick={() => setRange(id)} className={`px-4 h-9 rounded-lg ${range === id ? 'bg-gold-500 text-dark-950' : 'text-slate-400'}`}>{l}</button>
            ))}
          </div>
        </div>
        <table className="w-full text-sm">
          <thead className="bg-dark-850 text-[11px] text-slate-400">
            <tr><th className="text-right px-3 py-2.5 font-bold">الكود</th><th className="text-right font-bold">المصروف</th><th className="text-right font-bold">التصنيف</th><th className="text-right font-bold">الكمية</th><th className="text-right font-bold">المسؤول</th><th className="text-right font-bold">التاريخ</th><th className="text-center font-bold">إيصال</th><th className="text-left font-bold px-3">المبلغ</th></tr>
          </thead>
          <tbody className="divide-y divide-dark-800">
            {rows.length === 0 && <tr><td colSpan={8} className="text-center text-xs text-slate-500 py-10">لا توجد مصروفات.</td></tr>}
            {rows.map(e => (
              <tr key={e.id} className="hover:bg-dark-850/40">
                <td className="px-3 py-2.5 font-mono text-gold-400 text-xs">{e.expenseNumber}</td>
                <td className="font-bold text-slate-100">{e.itemName}{e.notes ? <span className="block text-[11px] text-slate-500 font-normal">{e.notes}</span> : null}</td>
                <td className="text-slate-400 text-xs">{e.category}</td>
                <td className="text-slate-400 text-xs">{e.quantity}</td>
                <td className="text-slate-300">{e.recordedByName}</td>
                <td className="text-slate-500 text-xs">{formatDateTime(e.createdAt)}</td>
                <td className="text-center">{e.receiptImage ? <button onClick={() => setView(e.receiptImage!)}><img src={e.receiptImage} alt="إيصال" className="w-9 h-9 rounded-lg object-cover inline-block border border-dark-700" /></button> : <span className="text-slate-600">-</span>}</td>
                <td className="text-left px-3 font-mono font-black text-red-400">{formatCurrency(e.amount)}</td>
              </tr>
            ))}
          </tbody>
          {rows.length > 0 && <tfoot><tr><td colSpan={7} className="px-3 py-3 text-xs text-slate-400 font-bold">{rows.length} عملية</td><td className="text-left px-3 font-mono font-black text-red-400">{formatCurrency(rows.reduce((s, e) => s + e.amount, 0))}</td></tr></tfoot>}
        </table>
      </Card>
      {view && <Modal isOpen onClose={() => setView('')} title="إيصال المصروف" maxWidth="xl"><img src={view} alt="إيصال" className="w-full rounded-xl" /></Modal>}
    </Page>
  );
};
