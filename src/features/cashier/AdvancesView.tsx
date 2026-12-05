import React, { useState } from 'react';
import { HandCoins, ChevronDown } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { cn, formatCurrency, formatDateTime, soundFx } from '../../lib/utils';
import { advanceService } from '../../services/advanceService';
import { repaymentEvents } from '../../services/reportService';
import { Advance } from '../../types';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Card, Field, inputCls, Notice, Page, PageHeader, StatCard } from './ui';

export const AdvancesView: React.FC = () => {
  const { db, currentUser, refreshDb } = useApp();
  const isAdmin = currentUser?.role === 'ADMIN';
  const employees = db.employees.filter(e => e.isActive && e.jobRole !== 'CASHIER' && !e.isOwner);
  const [emp, setEmp] = useState('');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [repay, setRepay] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [tab, setTab] = useState<'open' | 'archive'>('open');
  const [expanded, setExpanded] = useState<string | null>(null);

  const open = db.advances.filter(a => (a.status === 'APPROVED' || a.status === 'PARTIALLY_REPAID') && a.remainingAmount > 0);
  const pending = db.advances.filter(a => a.status === 'PENDING');
  const archive = db.advances.filter(a => a.status === 'REPAID');
  const debt = open.reduce((s, a) => s + a.remainingAmount, 0);
  const debtors = new Set(open.map(a => a.employeeId)).size;
  const byEmp = employees.map(e => {
    const mine = db.advances.filter(a => a.employeeId === e.id && a.status !== 'PENDING');
    return { e, taken: mine.reduce((s, a) => s + a.amount, 0), repaid: mine.reduce((s, a) => s + a.repaidAmount, 0), left: mine.reduce((s, a) => s + a.remainingAmount, 0) };
  }).filter(r => r.taken > 0);

  const give = (ev: React.FormEvent) => {
    ev.preventDefault();
    setMsg(null);
    if (!emp) return setMsg({ tone: 'err', text: 'اختر الموظف أولاً' });
    try {
      advanceService.recordAdvance(currentUser, emp, Number(amount), reason);
    } catch (e) {
      return setMsg({ tone: 'err', text: (e as Error).message });
    }
    soundFx.playCash();
    setMsg({ tone: 'ok', text: `تم تسجيل سلفة ${formatCurrency(Number(amount))} على ${employees.find(e => e.id === emp)?.name} وخصمها من الدرج` });
    setAmount('');
    setReason('');
    refreshDb();
  };

  const pay = (a: Advance, value?: number) => {
    setMsg(null);
    const amt = value ?? Number(repay[a.id]);
    try {
      advanceService.recordRepayment(currentUser, a.id, amt, 'سداد سجله الكاشير');
    } catch (e) {
      return setMsg({ tone: 'err', text: (e as Error).message });
    }
    soundFx.playCash();
    setMsg({ tone: 'ok', text: `تم تسجيل سداد ${formatCurrency(amt)} من ${a.employeeName} وإضافته للدرج` });
    setRepay(r => ({ ...r, [a.id]: '' }));
    refreshDb();
  };

  const approve = (a: Advance) => {
    try {
      advanceService.approveAdvance(currentUser, a.id);
      refreshDb();
    } catch (e) {
      setMsg({ tone: 'err', text: (e as Error).message });
    }
  };

  const renderAdvance = (a: Advance, closed?: boolean) => {
    const hist = repaymentEvents(a);
    const pct = a.amount ? Math.min(100, (a.repaidAmount / a.amount) * 100) : 0;
    return (
      <div key={a.id} className="bg-dark-850 border border-dark-750 rounded-xl p-4">
        <div className="flex items-start justify-between">
          <div>
            <span className="font-black text-slate-100 text-base">{a.employeeName}</span>
            <span className="font-mono text-xs text-slate-500 mr-2">{a.advanceNumber}</span>
            <p className="text-[11px] text-slate-500 mt-0.5">{a.reason} · {formatDateTime(a.approvedAt || a.createdAt)}{a.recordedByName ? ` · سجلها ${a.recordedByName}` : ''}</p>
          </div>
          <Badge variant={closed ? 'success' : a.status === 'PARTIALLY_REPAID' ? 'warning' : 'gold'}>{closed ? 'مسددة بالكامل' : a.status === 'PARTIALLY_REPAID' ? 'سداد جزئي' : 'مفتوحة'}</Badge>
        </div>
        <div className="grid grid-cols-3 gap-3 mt-3 text-center">
          <Mini l="أصل السلفة" v={formatCurrency(a.amount)} />
          <Mini l="تم سداده" v={formatCurrency(a.repaidAmount)} tone="text-emerald-400" />
          <Mini l="المتبقي" v={formatCurrency(a.remainingAmount)} tone="text-amber-400" big />
        </div>
        <div className="h-1.5 bg-dark-700 rounded-full mt-3 overflow-hidden"><div className="h-full bg-emerald-500" style={{ width: `${pct}%` }} /></div>
        {!closed && (
          <div className="flex items-center gap-2 mt-3">
            <input type="number" min="0" step="any" className={inputCls + ' flex-1 font-mono'} placeholder="أدخل مبلغ السداد" value={repay[a.id] || ''} onChange={e => setRepay(r => ({ ...r, [a.id]: e.target.value }))} />
            <Button type="button" variant="outline-gold" className="h-11" onClick={() => setRepay(r => ({ ...r, [a.id]: String(a.remainingAmount) }))}>الكل</Button>
            <Button type="button" className="h-11 px-5" onClick={() => pay(a)}>تسجيل السداد (يدخل الدرج)</Button>
          </div>
        )}
        <button className="text-[11px] text-gold-400 font-bold mt-3 flex items-center gap-1" onClick={() => setExpanded(expanded === a.id ? null : a.id)}>
          سجل السداد ({hist.length})<ChevronDown className={cn('w-3.5 h-3.5 transition', expanded === a.id && 'rotate-180')} />
        </button>
        {expanded === a.id && (
          <div className="mt-2 border-t border-dark-700 pt-2 space-y-1">
            {hist.length === 0 ? <p className="text-xs text-slate-500">لا توجد دفعات سداد بعد.</p> : hist.map((h, i) => (
              <div key={i} className="flex justify-between text-xs"><span className="text-slate-400">{formatDateTime(h.date)}</span><span className="font-mono font-bold text-emerald-400">+{formatCurrency(h.amount)}</span></div>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <Page>
      <PageHeader icon={<HandCoins className="w-5 h-5" />} title="سلف الموظفين" subtitle="تسجيل السلف والسداد الجزئي والكامل. كل سداد حركة مستقلة ولا يتغير أصل السلفة" />
      <div className="grid grid-cols-3 gap-4">
        <StatCard label="إجمالي السلف المتبقية" value={formatCurrency(debt)} tone="gold" />
        <StatCard label="السلف المفتوحة" value={open.length} />
        <StatCard label="عدد الموظفين المدينين" value={debtors} />
      </div>
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <div className="grid grid-cols-[360px_1fr] gap-4 items-start">
        <div className="space-y-4">
          <Card title="تسجيل سلفة جديدة">
            <form onSubmit={give} className="space-y-3.5">
              <Field label="الموظف" required>
                <select className={inputCls} value={emp} onChange={e => setEmp(e.target.value)}>
                  <option value="">اختر الموظف</option>
                  {employees.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}
                </select>
              </Field>
              <Field label="مبلغ السلفة" required><input type="number" min="0" step="any" className={inputCls + ' font-mono'} placeholder="500" value={amount} onChange={e => setAmount(e.target.value)} /></Field>
              <Field label="سبب السلفة"><input className={inputCls} placeholder="سلفة شخصية" value={reason} onChange={e => setReason(e.target.value)} /></Field>
              <Button type="submit" className="w-full h-12">+ تسجيل سلفة (خروج نقدي)</Button>
            </form>
          </Card>
          <Card title="مديونية كل موظف">
            {byEmp.length === 0 ? <p className="text-xs text-slate-500">لا توجد سلف مسجلة.</p> : (
              <table className="w-full text-xs">
                <thead className="text-slate-500"><tr><th className="text-right pb-2 font-bold">الموظف</th><th className="font-bold">سُلف</th><th className="font-bold">سُدد</th><th className="text-left font-bold">المتبقي</th></tr></thead>
                <tbody className="divide-y divide-dark-800">
                  {byEmp.map(r => (
                    <tr key={r.e.id}><td className="py-2 font-bold text-slate-100">{r.e.name}</td><td className="text-center font-mono">{formatCurrency(r.taken, '')}</td><td className="text-center font-mono text-emerald-400">{formatCurrency(r.repaid, '')}</td><td className="text-left font-mono font-black text-amber-400">{formatCurrency(r.left, '')}</td></tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        </div>
        <div className="space-y-4">
          <div className="flex bg-dark-900 border border-dark-800 rounded-xl p-1 w-fit text-xs font-bold">
            <button onClick={() => setTab('open')} className={`px-5 h-9 rounded-lg ${tab === 'open' ? 'bg-gold-500 text-dark-950' : 'text-slate-400'}`}>السلف المفتوحة ({open.length})</button>
            <button onClick={() => setTab('archive')} className={`px-5 h-9 rounded-lg ${tab === 'archive' ? 'bg-gold-500 text-dark-950' : 'text-slate-400'}`}>الأرشيف ({archive.length})</button>
          </div>
          {tab === 'open' && pending.length > 0 && (
            <Card title={`بانتظار اعتماد الأدمن (${pending.length})`}>
              <div className="space-y-2">
                {pending.map(a => (
                  <div key={a.id} className="flex items-center justify-between text-sm bg-dark-850 rounded-xl px-4 py-2.5">
                    <span className="text-slate-100 font-bold">{a.employeeName} <span className="font-mono text-gold-300 mr-2">{formatCurrency(a.amount)}</span></span>
                    {isAdmin ? <Button size="sm" onClick={() => approve(a)}>اعتماد</Button> : <Badge variant="warning">قيد الاعتماد</Badge>}
                  </div>
                ))}
              </div>
            </Card>
          )}
          {tab === 'open' ? (
            open.length === 0 ? <div className="bg-dark-900 border border-dark-800 rounded-2xl p-10 text-center text-xs text-slate-500">لا توجد سلف مفتوحة.</div> : open.map(a => renderAdvance(a))
          ) : archive.length === 0 ? (
            <div className="bg-dark-900 border border-dark-800 rounded-2xl p-10 text-center text-xs text-slate-500">لا توجد سلف مسددة بعد.</div>
          ) : archive.map(a => renderAdvance(a, true))}
        </div>
      </div>
    </Page>
  );
};

const Mini: React.FC<{ l: string; v: string; tone?: string; big?: boolean }> = ({ l, v, tone, big }) => (
  <div><span className="text-[11px] text-slate-500 block">{l}</span><span className={cn('font-mono font-black', big ? 'text-xl' : 'text-base', tone || 'text-slate-100')}>{v}</span></div>
);
