import React, { useMemo, useState } from 'react';
import { Wallet, CheckCircle2, Users, Scissors, HandCoins, ChevronDown } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { cn, formatCurrency, formatDateTime, soundFx } from '../../lib/utils';
import {
  addMonths,
  allSettlementsSorted,
  buildPreview,
  currentMonthKey,
  firstSettlementMonths,
  lastSettlement,
  monthLabel,
  round2,
  settle,
  settlementNeeds,
  settlementStats,
  voidSettlement,
} from '../../services/settlementService';
import { EmployeeSettlement } from '../../types';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Modal } from '../../components/ui/Modal';
import { Card, Field, Notice, Page, PageHeader, StatCard, inputCls } from './ui';
import { SettlementPrint } from './SettlementStatement';

type Tab = 'settle' | 'archive' | 'needs';
type Msg = { tone: 'ok' | 'err'; text: string } | null;

const stateBadge = (state: 'due' | 'overdue' | 'up-to-date', monthsLate: number) =>
  state === 'up-to-date' ? (
    <Badge variant="success">متصفّى</Badge>
  ) : state === 'due' ? (
    <Badge variant="warning">مستحق الشهر ده</Badge>
  ) : (
    <Badge variant="danger">متأخر {monthsLate} شهر</Badge>
  );

const day = (iso: string) => new Intl.DateTimeFormat('ar-EG', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));

export const SettlementView: React.FC = () => {
  const { db, currentUser, refreshDb } = useApp();
  const isAdmin = currentUser?.role === 'ADMIN';

  const [tab, setTab] = useState<Tab>('settle');
  const [msg, setMsg] = useState<Msg>(null);
  const [lastSettled, setLastSettled] = useState<EmployeeSettlement | null>(null);

  // ---- form ----
  const [empId, setEmpId] = useState('');
  const [month, setMonth] = useState('');
  const [percent, setPercent] = useState('');
  const [savePercent, setSavePercent] = useState(true);
  const [typed, setTyped] = useState<string | null>(null); // null = محسوبة من النسبة
  const [excluded, setExcluded] = useState<string[]>([]);
  const [deductions, setDeductions] = useState<Array<{ label: string; amount: string }>>([]);
  const [paid, setPaid] = useState('');
  const [note, setNote] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [showLines, setShowLines] = useState(false);

  // ---- archive ----
  const [archiveEmp, setArchiveEmp] = useState('');
  const [openRow, setOpenRow] = useState<EmployeeSettlement | null>(null);
  const [voidNote, setVoidNote] = useState('');

  const staff = db.employees.filter(e => e.jobRole !== 'CASHIER' && (!e.isOwner || db.settings.adminAsEmployee === true));
  const selected = staff.find(e => e.id === empId) || null;
  const last = empId ? lastSettlement(db, empId) : null;
  // الشهر المفتوح: لو آخر تصفية على الشهر الحالي، ينفع تصفية إضافية في أي وقت
  const openMonth = last && last.periodKey === currentMonthKey() ? last.periodKey : null;
  const monthOptions = empId
    ? (last ? [...(openMonth ? [openMonth] : []), addMonths(last.periodKey, 1)] : firstSettlementMonths(db, empId))
    : [];
  const monthKey = month || (last ? (openMonth || addMonths(last.periodKey, 1)) : currentMonthKey());
  const isRepeat = !!last && monthKey === last.periodKey;

  const stats = settlementStats(db);
  const needs = settlementNeeds(db);
  const archive = allSettlementsSorted(db).filter(s => !archiveEmp || s.employeeId === archiveEmp);

  const preview = useMemo(() => {
    if (!empId) return null;
    try {
      return buildPreview(db, {
        employeeId: empId,
        monthKey,
        commissionPercent: percent.trim() === '' ? null : Number(percent),
        earningsOverride: typed === null ? null : Number(typed),
        excludeAdvanceIds: excluded,
        deductions: deductions.map(d => ({ label: d.label, amount: Number(d.amount) })),
        paidAmount: paid.trim() === '' ? null : Number(paid),
      });
    } catch {
      return null;
    }
  }, [db, empId, monthKey, percent, typed, excluded, deductions, paid]);

  const pickEmployee = (id: string) => {
    setEmpId(id);
    setMonth('');
    setPercent('');
    setTyped(null);
    setExcluded([]);
    setDeductions([]);
    setPaid('');
    setNote('');
    setShowLines(false);
  };

  const doSettle = () => {
    setMsg(null);
    try {
      const rec = settle(currentUser, {
        employeeId: empId,
        monthKey,
        commissionPercent: percent.trim() === '' ? null : Number(percent),
        earningsOverride: typed === null ? null : Number(typed),
        excludeAdvanceIds: excluded,
        deductions: deductions.map(d => ({ label: d.label, amount: Number(d.amount) })),
        paidAmount: paid.trim() === '' ? null : Number(paid),
        note,
        savePercentOnEmployee: isAdmin && savePercent,
      });
      soundFx.playCash();
      setLastSettled(rec);
      setMsg({
        tone: 'ok',
        text: `اتقفل شهر ${monthLabel(rec.periodKey)} لـ ${rec.employeeName}: الصافي ${formatCurrency(rec.netPayable)} · المدفوع ${formatCurrency(rec.paidAmount)}${Math.abs(rec.carryForward) > 0.005 ? ` · المتنقل للشهر الجديد ${formatCurrency(Math.abs(rec.carryForward))}` : ''}.`,
      });
      pickEmployee('');
      refreshDb();
    } catch (e) {
      setMsg({ tone: 'err', text: (e as Error).message });
    }
    setConfirming(false);
  };

  const doVoid = () => {
    if (!openRow) return;
    try {
      voidSettlement(currentUser, openRow.id, voidNote);
      setMsg({ tone: 'ok', text: `اتلغت تصفية ${openRow.employeeName} لشهر ${monthLabel(openRow.periodKey)}. سجلت في الأرشيف كملغاة.` });
      setOpenRow(null);
      setVoidNote('');
      refreshDb();
    } catch (e) {
      setMsg({ tone: 'err', text: (e as Error).message });
    }
  };

  return (
    <Page>
      <PageHeader
        icon={<Wallet className="w-5 h-5" />}
        title="تصفية حساب الموظفين"
        subtitle="آخر الشهر: نصيب الموظف من شغله − السلف − الخصومات = الصافي اللي يقبضه. الشهر يتقفل ويتحفظ، والشهر الجديد يبدأ من الرصيد المتنقل."
      />

      <div className="grid grid-cols-4 gap-4">
        <StatCard label="مدفوع تصفيات الشهر ده" value={formatCurrency(stats.paidThisMonth)} tone="gold" hint={`${stats.settledThisMonth} تصفية`} />
        <StatCard label="مستحق لموظفين (متنقل)" value={formatCurrency(stats.owedToEmployees)} tone="green" hint="رصيد لسه ما اتقبضش" />
        <StatCard label="مستحق على موظفين" value={formatCurrency(stats.owedByEmployees)} tone="red" hint="رصيد لسه ما اتسددش" />
        <StatCard label="محتاجين تصفية" value={stats.needsSettlement} hint="شهر مستحق أو متأخر" />
      </div>

      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}

      {lastSettled && (
        <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-2xl p-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-400" />
            <div>
              <p className="text-sm font-black text-emerald-200">تصفية {lastSettled.employeeName} — {monthLabel(lastSettled.periodKey)} اتقفلت</p>
              <p className="text-[11px] text-emerald-300/80 font-mono">{lastSettled.settlementNumber} · الصافي {formatCurrency(lastSettled.netPayable)} · المدفوع {formatCurrency(lastSettled.paidAmount)}</p>
            </div>
          </div>
          <Button variant="outline-gold" size="sm" onClick={() => setOpenRow(lastSettled)}>قسيمة الطباعة</Button>
        </div>
      )}

      <div className="flex bg-dark-900 border border-dark-800 rounded-xl p-1 w-fit text-xs font-bold">
        <button onClick={() => setTab('settle')} className={cn('px-5 h-9 rounded-lg', tab === 'settle' ? 'bg-gold-500 text-dark-950' : 'text-slate-400')}>تصفية شهر</button>
        <button onClick={() => setTab('needs')} className={cn('px-5 h-9 rounded-lg', tab === 'needs' ? 'bg-gold-500 text-dark-950' : 'text-slate-400')}>محتاجين تصفية ({needs.filter(n => n.state !== 'up-to-date').length})</button>
        <button onClick={() => setTab('archive')} className={cn('px-5 h-9 rounded-lg', tab === 'archive' ? 'bg-gold-500 text-dark-950' : 'text-slate-400')}>الأرشيف ({allSettlementsSorted(db).length})</button>
      </div>

      {tab === 'settle' && (
        <div className="grid grid-cols-[380px_1fr] gap-4 items-start">
          <Card title="بيانات التصفية">
            <div className="space-y-3.5">
              <Field label="الموظف" required>
                <select className={inputCls} value={empId} onChange={e => pickEmployee(e.target.value)}>
                  <option value="">اختر الموظف</option>
                  {staff.map(e => (
                    <option key={e.id} value={e.id}>{e.name}{e.isActive ? '' : ' (موقوف)'}</option>
                  ))}
                </select>
              </Field>

              {empId && (
                <>
                  <Field label={last ? 'الشهر (بالترتيب)' : 'أول تصفية — اختر شهر البداية'} required>
                    <select className={inputCls} value={monthKey} onChange={e => setMonth(e.target.value)} disabled={!!last}>
                      {monthOptions.map(k => (
                        <option key={k} value={k}>{monthLabel(k)}</option>
                      ))}
                    </select>
                  </Field>
                  {last ? (
                    <p className="text-[11px] text-slate-500 -mt-2">آخر شهر مقفول: {monthLabel(last.periodKey)} · الشهور بتتقفل بالترتيب.</p>
                  ) : (
                    <p className="text-[11px] text-slate-500 -mt-2">أول تصفية للفترة الافتتاحية: اختار الشهر اللي تبدأ منه المحاسبة. الشغل القديم قبل الشهر ده مش هيتحسب، لكن السلف القديمة اللي لسه عليه بتتخصم هنا.</p>
                  )}

                  {isAdmin ? (
                    <>
                      <Field label="نسبة الموظف %" required>
                        <div className="flex gap-2">
                          <input
                            type="number"
                            min="0"
                            max="100"
                            step="any"
                            className={inputCls + ' font-mono'}
                            placeholder={selected?.commissionPercent != null ? String(selected.commissionPercent) : 'مثال: 50'}
                            value={percent}
                            onChange={e => { setPercent(e.target.value); setTyped(null); }}
                          />
                          {selected?.commissionPercent != null && (
                            <Button type="button" variant="secondary" className="h-11 px-3" onClick={() => setPercent(String(selected.commissionPercent))}>المحفوظة</Button>
                          )}
                        </div>
                      </Field>
                      <label className="flex items-center gap-2 text-[11px] text-slate-400">
                        <input type="checkbox" checked={savePercent} onChange={e => setSavePercent(e.target.checked)} />
                        احفظ النسبة على حساب الموظف (تتستخدم تلقائياً في الشهور الجاية)
                      </label>
                    </>
                  ) : (
                    <div className="bg-dark-850 border border-dark-800 rounded-xl px-3.5 py-3">
                      <span className="text-[11px] text-slate-500 block">نسبته من الشغل (محددة من الأدمن)</span>
                      <span className="font-mono font-black text-gold-300">{selected?.commissionPercent != null ? `${selected.commissionPercent}%` : 'النسبة العامة'}</span>
                      <span className="block text-[11px] text-slate-500 mt-0.5">{selected?.commissionPercent != null ? 'من حسابه' : 'مفيش نسبة خاصة بحسابه'}</span>
                    </div>
                  )}

                  {isAdmin && (
                    <div className="border-t border-dark-800 pt-3">
                      <label className="flex items-center gap-2 text-[11px] text-slate-400 mb-2">
                        <input type="checkbox" checked={typed !== null} onChange={e => setTyped(e.target.checked ? String(preview?.earnings ?? '') : null)} />
                        تعديل مستحقاته يدوياً (للأدمن فقط — لو الشغل متسجل ناقص)
                      </label>
                      {typed !== null && (
                        <input type="number" step="any" className={inputCls + ' font-mono'} value={typed} onChange={e => setTyped(e.target.value)} placeholder="مستحقاته بالجنيه" />
                      )}
                    </div>
                  )}

                  <div className="border-t border-dark-800 pt-3">
                    <span className="block text-xs font-bold text-slate-300 mb-1.5">خصومات إضافية (بضاعة، تالف، مديونية قديمة)</span>
                    <div className="space-y-2">
                      {deductions.map((d, i) => (
                        <div key={i} className="flex gap-2">
                          <input className={inputCls + ' flex-1'} placeholder="السبب" value={d.label} onChange={e => setDeductions(list => list.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
                          <input type="number" step="any" className={inputCls + ' w-28 font-mono'} placeholder="المبلغ" value={d.amount} onChange={e => setDeductions(list => list.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))} />
                          <button type="button" className="text-slate-500 hover:text-red-400 px-1" onClick={() => setDeductions(list => list.filter((_, j) => j !== i))}>✕</button>
                        </div>
                      ))}
                      <Button type="button" variant="secondary" size="sm" onClick={() => setDeductions(list => [...list, { label: '', amount: '' }])}>+ خصم</Button>
                    </div>
                  </div>

                  <Field label="المدفوع للموظف (الافتراضي: كل الصافي)">
                    <input type="number" min="0" step="any" className={inputCls + ' font-mono'} placeholder={preview ? String(Math.max(0, preview.netPayable)) : '0'} value={paid} onChange={e => setPaid(e.target.value)} />
                  </Field>
                  <Field label="ملاحظات (اختياري)">
                    <input className={inputCls} value={note} onChange={e => setNote(e.target.value)} placeholder="مثال: اتفقنا ياخد الباقي الأسبوع الجاي" />
                  </Field>
                </>
              )}
            </div>
          </Card>

          <div className="space-y-4">
            {!preview ? (
              <div className="bg-dark-900 border border-dark-800 rounded-2xl p-10 text-center text-xs text-slate-500">
                اختار الموظف عشان تشوف حسابه: شغله في الشهر، نسبته، السلف اللي عليه، والصافي.
              </div>
            ) : (
              <>
                {preview.blocked && <Notice tone="err">{preview.blocked}</Notice>}
                {isRepeat ? (
                  <Notice tone="ok">
                    تصفية إضافية: بتغطي شغل {preview.employee.name} من آخر تصفية ({formatDateTime(last!.settledAt)}) لحد دلوقتي. اللي بيتحسب هو الشغل الجديد بس، وأي شغل يتسجل بعد كده هيتحسب في التصفية اللي بعدها.
                  </Notice>
                ) : monthKey === currentMonthKey() && (
                  <Notice tone="err">
                    الشهر الحالي لسه ما خلصش. لو قفلته دلوقتي، أي شغل هيتسجل بعد كده هيتحسب في تصفية الشهر الجاي، مش في الشهر ده.
                  </Notice>
                )}
                {preview.lateSalesTotal > 0 && (
                  <Notice tone="ok">
                    فيه {formatCurrency(preview.lateSalesTotal)} شغل للموظف ده اتسجل بعد ما الشهر اللي فات اتقفل، واتحسب في التصفية دي.
                  </Notice>
                )}
                {preview.isFirst && preview.skippedMonths.length > 0 && (
                  <Notice tone="err">
                    في شهور قبل {monthLabel(monthKey)} فيها شغل للموظف ده ({preview.skippedMonths.map(monthLabel).join(' · ')}) ومش هتتحسب في التصفية دي. لو عايز تحاسب عليها، اختار الشهر الأقدم بدل ده.
                  </Notice>
                )}

                <Card
                  title={`حساب ${preview.employee.name} — ${monthLabel(preview.monthKey)}`}
                  right={<span className="text-[11px] text-slate-500 font-mono">{preview.sales.clientsCount} عميل · {preview.sales.linesCount} خدمة</span>}
                >
                  <div className="grid grid-cols-4 gap-3">
                    <Mini l="إجمالي شغله" v={formatCurrency(preview.sales.total)} />
                    <Mini l={`نصيبه (${preview.commissionPercent ?? 0}%)`} v={formatCurrency(preview.earnings)} tone="text-emerald-400" />
                    <Mini l="نصيب الصالون" v={formatCurrency(round2(preview.sales.total - preview.earnings))} tone="text-gold-300" />
                    <Mini l="سلف مخصومة" v={formatCurrency(preview.advancesTotal)} tone="text-amber-400" />
                  </div>

                  <div className="mt-4 border-t border-dark-800 pt-3 space-y-1.5 text-sm">
                    <Row l={`مستحقاته: ${preview.commissionPercent ?? 0}% من شغل الشهر${preview.commissionSource === 'EMPLOYEE' ? ' (نسبته الخاصة)' : preview.commissionSource === 'GLOBAL' ? ' (النسبة العامة)' : preview.commissionSource === 'TYPED' ? ' (مكتوبة في التصفية دي)' : ''}`} v={formatCurrency(preview.earnings)} />
                    <Row l="رصيد مرحّل من الشهر اللي قبله" v={formatCurrency(preview.openingCarry)} muted={Math.abs(preview.openingCarry) < 0.005} />
                    <Row l={`سلف مخصومة (${preview.advances.length})`} v={`- ${formatCurrency(preview.advancesTotal)}`} />
                    {preview.deductions.length > 0 && <Row l={`خصومات (${preview.deductions.length})`} v={`- ${formatCurrency(preview.deductionsTotal)}`} />}
                    <div className="border-t-2 border-dark-700 mt-2 pt-2 flex items-center justify-between">
                      <span className="font-black text-slate-100">الصافي المستحق</span>
                      <span className={cn('font-mono font-black text-2xl', preview.netPayable >= 0 ? 'text-emerald-400' : 'text-red-400')}>{formatCurrency(preview.netPayable)}</span>
                    </div>
                    <Row l="المدفوع" v={formatCurrency(preview.paidAmount)} />
                    <Row
                      l={preview.carryForward >= 0 ? 'المتبقي له (يتنقل للشهر الجديد)' : 'المتبقي عليه (يتنقل للشهر الجديد)'}
                      v={formatCurrency(Math.abs(preview.carryForward))}
                      strong
                    />
                  </div>

                  {/* الحساب بالتفصيل: كل خدمة عملها في الشهر */}
                  <div className="mt-4 border-t border-dark-800 pt-3">
                    <button className="flex items-center gap-1.5 text-xs font-bold text-gold-400" onClick={() => setShowLines(v => !v)}>
                      تفاصيل شغله في الشهر ({preview.sales.linesCount} خدمة)
                      <ChevronDown className={cn('w-3.5 h-3.5 transition', showLines && 'rotate-180')} />
                    </button>
                    {showLines && (
                      <div className="mt-2 max-h-64 overflow-y-auto rounded-xl border border-dark-800">
                        {preview.sales.lines.length === 0 ? (
                          <p className="text-xs text-slate-500 p-3">مفيش شغل مسجل في الشهر ده.</p>
                        ) : (
                          <table className="w-full text-[11px]">
                            <thead className="text-slate-500 sticky top-0 bg-dark-900">
                              <tr><th className="text-right py-1.5 px-2 font-bold">التاريخ</th><th className="text-right font-bold">الخدمة</th><th className="text-left px-2 font-bold">المبلغ</th></tr>
                            </thead>
                            <tbody className="divide-y divide-dark-800">
                              {preview.sales.lines.map(l => (
                                <tr key={l.id}>
                                  <td className="py-1.5 px-2 text-slate-400 font-mono">{day(l.date)}</td>
                                  <td className="text-slate-200">{l.name}</td>
                                  <td className="text-left px-2 font-mono font-bold text-slate-100">{formatCurrency(l.amount)}</td>
                                </tr>
                              ))}
                            </tbody>
                            <tfoot>
                              <tr className="bg-dark-850 font-black text-slate-100">
                                <td colSpan={2} className="py-1.5 px-2">الإجمالي</td>
                                <td className="text-left px-2 font-mono">{formatCurrency(preview.sales.total)}</td>
                              </tr>
                            </tfoot>
                          </table>
                        )}
                      </div>
                    )}
                  </div>

                  {preview.advances.length > 0 && (
                    <div className="mt-4 border-t border-dark-800 pt-3">
                      <span className="block text-[11px] font-bold text-slate-400 mb-2">السلف اللي هتتخصم (شيل علامة أي سلفة تحب تأجلها)</span>
                      <div className="space-y-1.5">
                        {preview.advances.map(a => {
                          const on = !excluded.includes(a.id);
                          return (
                            <label key={a.id} className={cn('flex items-center justify-between rounded-lg px-3 py-2 text-xs cursor-pointer', on ? 'bg-dark-850' : 'bg-dark-900 opacity-50')}>
                              <span className="flex items-center gap-2">
                                <input
                                  type="checkbox"
                                  checked={on}
                                  onChange={e => setExcluded(list => (e.target.checked ? list.filter(id => id !== a.id) : [...list, a.id]))}
                                />
                                <span className="font-mono text-slate-400">{a.advanceNumber}</span>
                                <span className="text-slate-500">{formatDateTime(a.approvedAt || a.createdAt)}</span>
                                <span className="text-slate-400">{a.reason}</span>
                              </span>
                              <span className="font-mono font-bold text-amber-400">{formatCurrency(a.remainingAmount)}</span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <Button className="w-full h-12 mt-4" disabled={!!preview.blocked} onClick={() => setConfirming(true)}>
                    {isRepeat
                      ? `صفّي ${preview.employee.name} من آخر تصفية لحد النهارده`
                      : `صفّي ${preview.employee.name} لشهر ${monthLabel(preview.monthKey)}`}
                  </Button>
                </Card>

                <Card title="إيه اللي هيحصل لما تدوس صفّي">
                  <ul className="text-xs text-slate-400 space-y-1.5 leading-6">
                    <li>• الشهر يتقفل ويتحفظ بالتاريخ والأرقام دي، وما يتعدلش تاني.</li>
                    <li>• السلف اللي اتخصمت تتسجل إنها اتصفّت معاه، فما تتخصمش مرتين.</li>
                    <li>• الصافي المدفوع يتحسب خارج من درج الكاشير في نفس اليوم.</li>
                    <li>• لو في مبلغ متبقي (ليه أو عليه)، يبقى رصيد بداية الشهر اللي بعده.</li>
                  </ul>
                </Card>
              </>
            )}
          </div>
        </div>
      )}

      {tab === 'needs' && (
        <Card title="حالة التصفية لكل موظف">
          {needs.length === 0 ? (
            <p className="text-xs text-slate-500">مفيش موظفين حلاقين مسجلين.</p>
          ) : (
            <table className="w-full text-xs">
              <thead className="text-slate-500">
                <tr>
                  <th className="text-right pb-2 font-bold">الموظف</th>
                  <th className="text-center font-bold">آخر شهر مقفول</th>
                  <th className="text-center font-bold">الشهر المستحق</th>
                  <th className="text-center font-bold">الحالة</th>
                  <th className="text-center font-bold">رصيد متنقل</th>
                  <th className="text-center font-bold">سلف لسه عليه</th>
                  <th className="text-center font-bold"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-dark-800">
                {needs.map(n => (
                  <tr key={n.employee.id}>
                    <td className="py-2.5 font-bold text-slate-100">{n.employee.name}{n.employee.isActive ? '' : ' (موقوف)'}</td>
                    <td className="text-center text-slate-400">{n.lastMonth ? monthLabel(n.lastMonth) : '—'}</td>
                    <td className="text-center text-slate-300 font-mono">{monthLabel(n.nextMonth)}</td>
                    <td className="text-center">{stateBadge(n.state, n.monthsLate)}</td>
                    <td className={cn('text-center font-mono font-bold', n.carried > 0 ? 'text-emerald-400' : n.carried < 0 ? 'text-red-400' : 'text-slate-500')}>
                      {Math.abs(n.carried) < 0.005 ? '—' : formatCurrency(Math.abs(n.carried))}
                    </td>
                    <td className="text-center font-mono text-amber-400">{n.openAdvances === 0 ? '—' : formatCurrency(n.openAdvances)}</td>
                    <td className="text-center">
                      {n.state === 'up-to-date' ? (
                        <span className="text-[11px] text-slate-600">—</span>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline-gold"
                          onClick={() => { pickEmployee(n.employee.id); setMonth(n.nextMonth); setTab('settle'); }}
                        >
                          صفّي
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      )}

      {tab === 'archive' && (
        <Card
          title="الشهور المقفولة"
          right={
            <select className={inputCls + ' h-9 text-xs w-48'} value={archiveEmp} onChange={e => setArchiveEmp(e.target.value)}>
              <option value="">كل الموظفين</option>
              {staff.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}
            </select>
          }
        >
          {archive.length === 0 ? (
            <p className="text-xs text-slate-500 text-center py-8">مفيش تصفيات لسه. أول تصفية هتظهر هنا بالتاريخ والأرقام.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="text-slate-500">
                  <tr>
                    <th className="text-right pb-2 font-bold">الكود</th>
                    <th className="text-right font-bold">الموظف</th>
                    <th className="text-center font-bold">الشهر</th>
                    <th className="text-center font-bold">الشغل</th>
                    <th className="text-center font-bold">نصيبه</th>
                    <th className="text-center font-bold">السلف</th>
                    <th className="text-center font-bold">الصافي</th>
                    <th className="text-center font-bold">المدفوع</th>
                    <th className="text-center font-bold">متنقل</th>
                    <th className="text-center font-bold">الحالة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-dark-800">
                  {archive.map(s => (
                    <tr key={s.id} className={cn('cursor-pointer hover:bg-dark-850/60', s.voided && 'opacity-50')} onClick={() => { setOpenRow(s); setVoidNote(''); }}>
                      <td className="py-2.5 font-mono text-gold-300">{s.settlementNumber}</td>
                      <td className="font-bold text-slate-100">{s.employeeName}</td>
                      <td className="text-center text-slate-300">{monthLabel(s.periodKey)}</td>
                      <td className="text-center font-mono text-slate-400">{formatCurrency(s.salesTotal)}</td>
                      <td className="text-center font-mono text-emerald-400">{formatCurrency(s.earnings)}</td>
                      <td className="text-center font-mono text-amber-400">{formatCurrency(s.advancesTotal)}</td>
                      <td className="text-center font-mono font-black text-slate-100">{formatCurrency(s.netPayable)}</td>
                      <td className="text-center font-mono text-slate-300">{formatCurrency(s.paidAmount)}</td>
                      <td className={cn('text-center font-mono', s.carryForward > 0 ? 'text-emerald-400' : s.carryForward < 0 ? 'text-red-400' : 'text-slate-500')}>
                        {Math.abs(s.carryForward) < 0.005 ? '—' : formatCurrency(Math.abs(s.carryForward))}
                      </td>
                      <td className="text-center">{s.voided ? <Badge variant="danger">ملغاة</Badge> : <Badge variant="success">مقفولة</Badge>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* Confirmation */}
      <Modal isOpen={confirming} onClose={() => setConfirming(false)} title="تأكيد التصفية" subtitle="راجع الأرقام قبل ما الشهر يتقفل" maxWidth="lg">
        {preview && (
          <div className="space-y-3">
            <div className="bg-dark-900 border border-dark-800 rounded-xl p-4 text-sm space-y-1.5">
              <Row l="الموظف" v={preview.employee.name} />
              <Row l="الشهر" v={monthLabel(preview.monthKey)} />
              {isRepeat && <Row l="الفترة" v={`من ${formatDateTime(preview.periodStart)} لحد ${formatDateTime(preview.periodEnd)}`} />}
              <Row l="إجمالي شغله" v={formatCurrency(preview.sales.total)} />
              <Row l={`نصيبه (${preview.commissionPercent ?? 0}%)`} v={formatCurrency(preview.earnings)} />
              <Row l="رصيد مرحّل" v={formatCurrency(preview.openingCarry)} />
              <Row l="سلف مخصومة" v={`- ${formatCurrency(preview.advancesTotal)}`} />
              <Row l="خصومات" v={`- ${formatCurrency(preview.deductionsTotal)}`} />
              <Row l="الصافي المستحق" v={formatCurrency(preview.netPayable)} strong />
              <Row l="هيتدفع له الآن (خارج من الدرج)" v={formatCurrency(preview.paidAmount)} strong />
              <Row l="هيتنقل للشهر الجديد" v={formatCurrency(Math.abs(preview.carryForward))} />
            </div>
            <Notice tone="ok">
              {isRepeat
                ? 'التصفية دي هتتقفل وتتحفظ بالتاريخ والأرقام دي. الشغل الجديد بعد كده هيتحسب في تصفية تانية، والشغل اللي اتقبض هنا ما يتقبضش تاني.'
                : 'الشهر هيتقفل نهائياً. أي تصحيح بعد كده يكون بإلغاء من الأدمن أو تصحيح في الشهر الجديد.'}
            </Notice>
            <div className="flex justify-end gap-3">
              <Button variant="secondary" onClick={() => setConfirming(false)}>رجوع</Button>
              <Button onClick={doSettle}>أيوه، اقفل الشهر وصفّي</Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Archive detail + statement */}
      <Modal isOpen={!!openRow} onClose={() => setOpenRow(null)} title={openRow ? `تصفية ${openRow.settlementNumber}` : ''} subtitle={openRow ? `${openRow.employeeName} · ${monthLabel(openRow.periodKey)}` : ''} maxWidth="2xl">
        {openRow && (
          <div className="space-y-3">
            {openRow.voided && (
              <Notice tone="err">التصفية دي ملغاة{openRow.voidNote ? `: ${openRow.voidNote}` : ''} — مش محسوبة في أي رصيد.</Notice>
            )}
            <SettlementPrint settlement={openRow} shopName={db.settings.shopName} phone={db.settings.phone} />
            {isAdmin && !openRow.voided && (
              <div className="border-t border-dark-800 pt-3">
                <span className="block text-xs font-bold text-slate-300 mb-1.5">إلغاء التصفية (للأدمن فقط — لو اتعملت بالغلط)</span>
                <div className="flex gap-2">
                  <input className={inputCls + ' flex-1'} placeholder="سبب الإلغاء" value={voidNote} onChange={e => setVoidNote(e.target.value)} />
                  <Button variant="danger" onClick={doVoid}>إلغاء التصفية</Button>
                </div>
                <p className="text-[11px] text-slate-500 mt-1.5">الإلغاء ما بيمسحش حاجة: التصفية تفضل في الأرشيف مكتوب عليها ملغاة، والسلف اللي كانت متخصومة ترجع عليه تاني.</p>
              </div>
            )}
          </div>
        )}
      </Modal>
    </Page>
  );
};

const Mini: React.FC<{ l: string; v: string; tone?: string }> = ({ l, v, tone }) => (
  <div className="bg-dark-850 border border-dark-800 rounded-xl p-3">
    <span className="text-[11px] text-slate-500 block">{l}</span>
    <span className={cn('font-mono font-black text-base', tone || 'text-slate-100')}>{v}</span>
  </div>
);

const Row: React.FC<{ l: string; v: string; strong?: boolean; muted?: boolean }> = ({ l, v, strong, muted }) => (
  <div className="flex items-center justify-between">
    <span className={cn('text-xs', strong ? 'font-black text-slate-100' : muted ? 'text-slate-600' : 'text-slate-400')}>{l}</span>
    <span className={cn('font-mono', strong ? 'font-black text-slate-100 text-base' : 'font-bold text-slate-200')}>{v}</span>
  </div>
);
