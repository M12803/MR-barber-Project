import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Printer } from 'lucide-react';
import { EmployeeSettlement } from '../../types';
import { monthLabel, round2 } from '../../services/settlementService';
import { Button } from '../../components/ui/Button';

const money = (n: number) => `${new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 }).format(n)} ج.م`;
const day = (iso: string) => new Intl.DateTimeFormat('ar-EG', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));

const Line: React.FC<{ l: string; v: string; strong?: boolean; tone?: string }> = ({ l, v, strong, tone }) => (
  <div className={`flex items-baseline justify-between py-1.5 ${strong ? 'border-t-2 border-black mt-1 pt-2' : 'border-b border-neutral-200'}`}>
    <span className={strong ? 'font-black text-[13px]' : 'text-neutral-700 text-[12px]'}>{l}</span>
    <span className={`font-mono ${strong ? 'font-black text-[15px]' : 'font-bold text-[12px]'} ${tone || ''}`}>{v}</span>
  </div>
);

/** The paper a cashier hands to the barber: white, ink-friendly, A4. */
export const SettlementSheet: React.FC<{ settlement: EmployeeSettlement; shopName?: string; phone?: string }> = ({ settlement: s, shopName, phone }) => {
  const ownerShare = round2(s.salesTotal - s.earnings);
  return (
    <div dir="rtl" data-receipt="settlement-a4" className="bg-white text-black mx-auto font-sans w-[190mm] min-h-[120mm] px-[14mm] py-[12mm]">
      <div className="text-center">
        <div className="font-black tracking-wide text-3xl" style={{ fontFamily: 'Cairo, sans-serif' }}>MR BARBERS</div>
        <div className="tracking-[0.25em] text-neutral-600 text-xs">CUT · STYLE · CONFIDENCE</div>
        {shopName && <div className="text-neutral-500 mt-0.5 text-xs">{shopName}{phone ? ` · ${phone}` : ''}</div>}
        <div className="mt-2 border-t-2 border-b border-black" style={{ borderTopStyle: 'double', borderTopWidth: 4 }} />
        <div className="font-black mt-2 text-xl">قسيمة تصفية حساب موظف</div>
        <div className="font-mono font-black mt-1 text-2xl">{s.settlementNumber}</div>
        {s.voided && <div className="mt-1 inline-block border-2 border-black px-3 py-1 font-black text-sm">ملغاة — غير محسوبة</div>}
      </div>

      <div className="grid grid-cols-2 gap-x-8 gap-y-1 mt-3 text-sm">
        <div className="flex justify-between"><span className="text-neutral-600">الموظف</span><span className="font-bold">{s.employeeName}</span></div>
        <div className="flex justify-between"><span className="text-neutral-600">الشهر</span><span className="font-bold">{monthLabel(s.periodKey)}</span></div>
        <div className="flex justify-between"><span className="text-neutral-600">من</span><span className="font-mono">{day(s.periodStart)}</span></div>
        <div className="flex justify-between"><span className="text-neutral-600">إلى</span><span className="font-mono">{day(s.periodEnd)}</span></div>
        <div className="flex justify-between"><span className="text-neutral-600">تاريخ التصفية</span><span className="font-mono">{day(s.settledAt)}</span></div>
        <div className="flex justify-between"><span className="text-neutral-600">نفّذها</span><span className="font-bold">{s.settledByName}</span></div>
      </div>

      {(s.salesLines || []).length > 0 && (
        <div className="mt-4">
          <div className="font-black text-sm border-b border-black pb-1 mb-1">تفاصيل شغله في الشهر ({(s.salesLines || []).length} خدمة)</div>
          <table className="w-full text-[10px]">
            <thead>
              <tr className="text-neutral-500 border-b border-neutral-300">
                <th className="text-right py-1 font-bold">التاريخ</th>
                <th className="text-right font-bold">الخدمة</th>
                <th className="text-left font-bold">المبلغ</th>
              </tr>
            </thead>
            <tbody>
              {(s.salesLines || []).map(l => (
                <tr key={l.id} className="border-b border-neutral-100" style={{ breakInside: 'avoid' }}>
                  <td className="py-0.5 font-mono">{day(l.date)}</td>
                  <td>{l.name}</td>
                  <td className="text-left font-mono font-bold">{money(l.amount)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-black font-black">
                <td colSpan={2} className="pt-1">إجمالي شغله</td>
                <td className="text-left pt-1 font-mono">{money(s.salesTotal)}</td>
              </tr>
            </tfoot>
          </table>
          {(s.lateSalesTotal || 0) > 0 && (
            <div className="text-[10px] text-neutral-600 mt-1">منها {money(s.lateSalesTotal || 0)} شغل اتسجل بعد ما الشهر اللي فات اتقفل (اتحسب في الشهر ده).</div>
          )}
        </div>
      )}

      <div className="mt-4">
        <div className="font-black text-sm border-b border-black pb-1 mb-1">الحساب</div>
        <Line l={`إجمالي شغله في الشهر (${s.clientsCount} عميل)`} v={money(s.salesTotal)} />
        <Line l={`نسبته (${s.commissionPercent}%)${s.commissionSource === 'EMPLOYEE' ? ' — من حسابه' : s.commissionSource === 'GLOBAL' ? ' — النسبة العامة' : s.commissionSource === 'TYPED' ? ' — مكتوبة في التصفية' : ''}`} v={money(s.earnings)} />
        <Line l="نصيب الصالون من شغله" v={money(ownerShare)} />
        <Line l="رصيد مرحّل من الشهر اللي قبله" v={money(s.openingCarry)} />
        {s.advances.length > 0 && (
          <>
            <div className="text-neutral-600 text-[11px] font-bold mt-2">سلف مخصومة من نصيبه:</div>
            {s.advances.map(a => (
              <div key={a.id} className="flex items-baseline justify-between py-0.5 text-[11px] border-b border-dashed border-neutral-200">
                <span className="text-neutral-700">{a.advanceNumber} · {day(a.date)}</span>
                <span className="font-mono font-bold">- {money(a.amount)}</span>
              </div>
            ))}
          </>
        )}
        {s.deductions.length > 0 && (
          <>
            <div className="text-neutral-600 text-[11px] font-bold mt-2">خصومات:</div>
            {s.deductions.map(d => (
              <div key={d.id} className="flex items-baseline justify-between py-0.5 text-[11px] border-b border-dashed border-neutral-200">
                <span className="text-neutral-700">{d.label}</span>
                <span className="font-mono font-bold">- {money(d.amount)}</span>
              </div>
            ))}
          </>
        )}
        <Line l="الصافي المستحق" v={money(s.netPayable)} strong />
        <Line l="المدفوع للموظف" v={money(s.paidAmount)} />
        <Line l={s.carryForward >= 0 ? 'المتبقي له (يتنقل للشهر الجديد)' : 'المتبقي عليه (يتنقل للشهر الجديد)'} v={money(Math.abs(s.carryForward))} strong />
      </div>

      {s.note && <div className="mt-3 text-[11px] text-neutral-700">ملاحظات: {s.note}</div>}
      {s.earningsSource === 'TYPED' && <div className="mt-2 text-[10px] text-neutral-600">مستحقاته اتكتبت يدوياً بواسطة الأدمن في التصفية دي (مش محسوبة تلقائياً من النسبة).</div>}

      <div className="grid grid-cols-2 gap-10 mt-8 text-[11px] text-neutral-700">
        <div className="border-t border-black pt-1">توقيع الموظف</div>
        <div className="border-t border-black pt-1">توقيع الكاشير / المسؤول</div>
      </div>
      <div className="text-center text-[9px] text-neutral-500 mt-4">هذه القسيمة سجل دائم. أي تصحيح يتم بتصفية عكسية معتمدة من الأدمن، ولا يتم تعديل الأرقام بعد الإغلاق.</div>
    </div>
  );
};

/** Preview + print button (prints only the sheet, A4). */
export const SettlementPrint: React.FC<{ settlement: EmployeeSettlement; shopName?: string; phone?: string; scale?: number }> = ({ settlement, shopName, phone, scale = 0.72 }) => {
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    if (!printing) return;
    const done = () => setPrinting(false);
    window.addEventListener('afterprint', done);
    const t = setTimeout(() => window.print(), 80);
    return () => {
      clearTimeout(t);
      window.removeEventListener('afterprint', done);
    };
  }, [printing]);

  return (
    <div className="flex flex-col items-center">
      <div className="w-full overflow-auto rounded-xl bg-dark-950 p-3 flex justify-center" style={{ maxHeight: 520 }}>
        <div style={{ zoom: scale }}>
          <SettlementSheet settlement={settlement} shopName={shopName} phone={phone} />
        </div>
      </div>
      <Button type="button" variant="outline-gold" className="mt-3 w-full h-11" onClick={() => setPrinting(true)}>
        <Printer className="w-4 h-4" />
        <span>طباعة / حفظ PDF</span>
      </Button>
      {printing &&
        createPortal(
          <div id="print-root">
            <style>{'@page{size:A4;margin:10mm}'}</style>
            <SettlementSheet settlement={settlement} shopName={shopName} phone={phone} />
          </div>,
          document.body
        )}
    </div>
  );
};
