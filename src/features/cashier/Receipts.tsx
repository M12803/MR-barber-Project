import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Printer } from 'lucide-react';
import { Invoice } from '../../types';
import { useApp } from '../../context/AppContext';
import { Button } from '../../components/ui/Button';
import { cn } from '../../lib/utils';

export type ReceiptKind = 'customer' | 'employee';
export type PaperSize = 'a4' | '80';

const money = (n: number) => `${new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 }).format(n)} ج.م`;
const dateStr = (iso: string) => new Intl.DateTimeFormat('ar-EG', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
const timeStr = (iso: string) => new Intl.DateTimeFormat('ar-EG', { hour: '2-digit', minute: '2-digit', hour12: true }).format(new Date(iso));
const kindLabel = { service: 'خدمة', product: 'منتج', purchase: 'شراء' } as const;

/** The paper itself: white, ink-friendly (no heavy background colours), sized for A4 or an 80mm thermal roll. */
export const ReceiptSheet: React.FC<{ invoice: Invoice; kind: ReceiptKind; size: PaperSize; shopName?: string; phone?: string }> = ({ invoice, kind, size, shopName, phone }) => {
  const thermal = size === '80';
  const t = (a: string, b: string) => (thermal ? a : b);
  const customer = kind === 'customer';
  const discount = invoice.discount || 0;
  const gross = invoice.servicesTotal + invoice.goodsTotal;
  return (
    <div
      dir="rtl"
      data-receipt={`${kind}-${size}`}
      className={cn('bg-white text-black mx-auto font-sans', thermal ? 'w-[80mm] px-[5mm] py-[5mm]' : 'w-[190mm] min-h-[120mm] px-[14mm] py-[12mm]')}
      style={{ breakInside: 'avoid' }}
    >
      <div className="text-center">
        <div className={cn('font-black tracking-wide', t('text-xl', 'text-4xl'))} style={{ fontFamily: 'Cairo, sans-serif' }}>MR BARBERS</div>
        <div className={cn('tracking-[0.25em] text-neutral-600', t('text-[8px]', 'text-xs'))}>CUT · STYLE · CONFIDENCE</div>
        {shopName && <div className={cn('text-neutral-500 mt-0.5', t('text-[9px]', 'text-xs'))}>{shopName}{phone ? ` · ${phone}` : ''}</div>}
        <div className="mt-2 border-t-2 border-b border-black" style={{ borderTopStyle: 'double', borderTopWidth: 4 }} />
        <div className={cn('font-black mt-2', t('text-sm', 'text-xl'))}>{customer ? 'فاتورة بيع' : 'نسخة الموظف الداخلية'}</div>
        {!customer && <div className={cn('text-neutral-600 font-bold', t('text-[9px]', 'text-xs'))}>EMPLOYEE COPY · ليست إيصال عميل</div>}
        <div className={cn('font-mono font-black mt-1', t('text-base', 'text-2xl'))}>{invoice.invoiceNumber}</div>
      </div>

      <div className={cn('grid gap-y-1 mt-3', t('grid-cols-1 text-[10px]', 'grid-cols-2 gap-x-8 text-sm'))}>
        <Meta l="التاريخ" v={dateStr(invoice.createdAt)} />
        <Meta l="الوقت" v={timeStr(invoice.createdAt)} />
        <Meta l="الموظف" v={invoice.employeeName} />
        {customer ? (
          <>
            <Meta l="العميل" v={invoice.customerName || 'عميل نقدي'} />
            <Meta l="طريقة الدفع" v="كاش" />
          </>
        ) : (
          <>
            <Meta l="الكاشير" v={invoice.cashierName || '-'} />
            <Meta l="العميل" v={invoice.customerName || 'عميل نقدي'} />
            <Meta l="عدد البنود" v={String(invoice.lines.length)} />
            <Meta l="طريقة الدفع" v="كاش" />
          </>
        )}
      </div>

      <div className={cn('font-black mt-4 mb-1 border-b border-black pb-1', t('text-[11px]', 'text-sm'))}>{customer ? 'تفاصيل الفاتورة' : 'الخدمات والمنتجات'}</div>
      <table className={cn('w-full', t('text-[10px]', 'text-sm'))}>
        {!thermal && (
          <thead>
            <tr className="text-neutral-500 text-xs border-b border-neutral-300">
              <th className="text-right py-1.5 font-bold">الصنف</th>
              <th className="text-right font-bold">النوع</th>
              {!customer && <th className="text-right font-bold">الموظف</th>}
              <th className="text-center font-bold">الكمية</th>
              <th className="text-center font-bold">السعر</th>
              <th className="text-left font-bold">الإجمالي</th>
            </tr>
          </thead>
        )}
        <tbody>
          {invoice.lines.map((l, i) =>
            thermal ? (
              <tr key={i} className="border-b border-dashed border-neutral-300 align-top">
                <td className="py-1.5">
                  <div className="font-bold">{l.name}</div>
                  <div className="text-neutral-600">{kindLabel[l.kind]} × {l.quantity}{!customer && l.employeeName ? ` · ${l.employeeName}` : ''}</div>
                </td>
                <td className="text-left font-mono font-bold py-1.5 whitespace-nowrap">{l.kind === 'purchase' ? '-' : ''}{money(l.amount)}</td>
              </tr>
            ) : (
              <tr key={i} className="border-b border-neutral-200">
                <td className="py-2 font-bold">{l.name}</td>
                <td>{kindLabel[l.kind]}</td>
                {!customer && <td>{l.employeeName || invoice.employeeName}</td>}
                <td className="text-center font-mono">{l.quantity}</td>
                <td className="text-center font-mono">{money(l.unitPrice)}</td>
                <td className="text-left font-mono font-bold">{l.kind === 'purchase' ? '-' : ''}{money(l.amount)}</td>
              </tr>
            )
          )}
        </tbody>
      </table>

      <div className={cn('mt-3 space-y-1', t('text-[10px]', 'text-sm ml-0 mr-auto w-[75mm]'))}>
        {!customer && invoice.servicesTotal > 0 && <Row l="إجمالي الخدمات" v={money(invoice.servicesTotal)} />}
        {!customer && invoice.goodsTotal > 0 && <Row l="إجمالي المنتجات" v={money(invoice.goodsTotal)} />}
        <Row l="الإجمالي" v={money(gross)} />
        <Row l="الخصم" v={money(discount)} />
        <div className="border-t-2 border-black pt-1.5 mt-1.5 flex items-baseline justify-between">
          <span className={cn('font-black', t('text-sm', 'text-lg'))}>الصافي</span>
          <span className={cn('font-mono font-black', t('text-lg', 'text-3xl'))}>{money(invoice.net)}</span>
        </div>
      </div>

      {invoice.notes && <p className={cn('mt-3 text-neutral-700', t('text-[9px]', 'text-xs'))}>ملاحظات: {invoice.notes}</p>}

      <div className="text-center mt-5 pt-3 border-t border-dashed border-neutral-400">
        {customer ? (
          <>
            <div className={cn('font-black', t('text-sm', 'text-lg'))}>شكراً لزيارتكم</div>
            <div className={cn('text-neutral-600', t('text-[9px]', 'text-xs'))}>We appreciate your visit</div>
          </>
        ) : (
          <div className={cn('font-bold text-neutral-700', t('text-[9px]', 'text-xs'))}>نسخة داخلية للموظف · SYSTEM GENERATED</div>
        )}
        <div className={cn('text-neutral-500 mt-1 tracking-widest', t('text-[8px]', 'text-[10px]'))}>MR BARBERS · CUT · STYLE · CONFIDENCE</div>
      </div>
    </div>
  );
};

const Meta: React.FC<{ l: string; v: string }> = ({ l, v }) => (
  <div className="flex items-baseline justify-between gap-3 border-b border-dotted border-neutral-300 pb-0.5">
    <span className="text-neutral-500">{l}</span>
    <span className="font-bold">{v}</span>
  </div>
);
const Row: React.FC<{ l: string; v: string }> = ({ l, v }) => (
  <div className="flex items-baseline justify-between">
    <span className="text-neutral-600">{l}</span>
    <span className="font-mono font-bold">{v}</span>
  </div>
);

/**
 * Preview of one receipt with a paper-size switch and a print button. Printing renders ONLY the
 * receipt (through a portal) with the right @page size; "Save as PDF" is the browser's print dialog.
 */
export const ReceiptPanel: React.FC<{ invoice: Invoice; kind: ReceiptKind; defaultSize?: PaperSize; scale?: number }> = ({ invoice, kind, defaultSize = '80', scale = 0.8 }) => {
  const { db } = useApp();
  const [size, setSize] = useState<PaperSize>(defaultSize);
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

  const title = kind === 'customer' ? 'إيصال العميل' : 'نسخة الموظف';
  return (
    <div className="bg-dark-900 border border-dark-800 rounded-2xl p-4 flex flex-col items-center">
      <div className="w-full flex items-center justify-between mb-3">
        <h4 className="text-sm font-black text-slate-100">{title}</h4>
        <div className="flex bg-dark-850 border border-dark-700 rounded-xl p-0.5 text-[11px] font-bold">
          {(['80', 'a4'] as PaperSize[]).map(s => (
            <button key={s} type="button" onClick={() => setSize(s)} className={cn('px-3 py-1 rounded-lg', size === s ? 'bg-gold-500 text-dark-950' : 'text-slate-400')}>
              {s === '80' ? 'حراري 80mm' : 'A4'}
            </button>
          ))}
        </div>
      </div>
      <div className="w-full overflow-auto rounded-xl bg-dark-950 p-3 flex justify-center" style={{ maxHeight: 560 }}>
        <div style={{ zoom: scale }}>
          <ReceiptSheet invoice={invoice} kind={kind} size={size} shopName={db.settings.shopName} phone={db.settings.phone} />
        </div>
      </div>
      <Button type="button" variant="outline-gold" className="mt-3 w-full h-11" onClick={() => setPrinting(true)}>
        <Printer className="w-4 h-4" />
        <span>طباعة / حفظ PDF ({title})</span>
      </Button>
      {printing &&
        createPortal(
          <div id="print-root">
            <style>{size === '80' ? '@page{size:80mm 297mm;margin:0}' : '@page{size:A4;margin:10mm}'}</style>
            <ReceiptSheet invoice={invoice} kind={kind} size={size} shopName={db.settings.shopName} phone={db.settings.phone} />
          </div>,
          document.body
        )}
    </div>
  );
};
