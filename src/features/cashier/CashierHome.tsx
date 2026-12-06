import React from 'react';
import { LayoutDashboard, FilePlus2, HandCoins, Wallet, Package, ShoppingCart, AlertTriangle, Tag } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { formatCurrency, formatDateTime } from '../../lib/utils';
import { todayFigures } from '../../services/cashierStats';
import { listInvoices } from '../../services/invoiceService';
import { Card, Page, PageHeader, StatCard } from './ui';

export const CashierHome: React.FC = () => {
  const { db, currentUser, setCurrentView } = useApp();
  const f = todayFigures(db);
  const recent = listInvoices(db).slice(0, 5);
  const low = db.products.filter(p => p.isActive && p.stock <= p.lowStockThreshold);
  const openAdv = db.advances.filter(a => (a.status === 'APPROVED' || a.status === 'PARTIALLY_REPAID') && a.remainingAmount > 0);
  const debt = openAdv.reduce((s, a) => s + a.remainingAmount, 0);
  const today = new Intl.DateTimeFormat('ar-EG', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
  const hour = new Date().getHours();

  const shortcuts = [
    { id: 'pos', label: 'فاتورة جديدة', sub: 'تسجيل عملية بيع', icon: FilePlus2, primary: true },
    { id: 'sell', label: 'بيع منتجات', sub: 'فاتورة منتجات مستقلة', icon: Tag },
    { id: 'advances', label: 'سلفة جديدة', sub: 'صرف أو سداد سلفة', icon: HandCoins },
    { id: 'settlement', label: 'تصفية الموظفين', sub: 'قبض آخر الشهر', icon: Wallet },
    { id: 'expenses', label: 'مصروف جديد', sub: 'مصروف من الدرج', icon: Wallet },
    { id: 'purchases', label: 'تسجيل مشتريات', sub: 'بضاعة من مورد', icon: ShoppingCart },
    { id: 'inventory', label: 'المخزون', sub: 'مراجعة الأصناف', icon: Package },
  ];

  return (
    <Page>
      <PageHeader icon={<LayoutDashboard className="w-5 h-5" />} title={`${hour < 12 ? 'صباح الخير' : 'مساء الخير'}، ${currentUser?.displayName || ''}`} subtitle={`${today} · ملخص التشغيل والعمليات اليومية`} />

      <div className="grid grid-cols-4 gap-4">
        <StatCard label="مبيعات اليوم" value={formatCurrency(f.sales)} tone="gold" hint={`خدمات ${formatCurrency(f.servicesSales)} · منتجات ${formatCurrency(f.goodsSales)}`} />
        <StatCard label="فواتير اليوم" value={f.invoiceCount} hint="عدد الفواتير المسجلة" />
        <StatCard label="داخل الدرج اليوم" value={formatCurrency(f.cashIn)} tone="green" hint={f.repaid ? `يشمل سداد سلف ${formatCurrency(f.repaid)}` : 'مبيعات اليوم + سداد'} />
        <StatCard label="مصروفات اليوم" value={formatCurrency(f.expenses)} tone="red" hint={`خارج الدرج الإجمالي ${formatCurrency(f.cashOut)}`} />
      </div>

      <div>
        <h3 className="text-sm font-black text-slate-300 mb-3">اختصارات سريعة</h3>
        <div className="grid grid-cols-6 gap-3">
          {shortcuts.map(s => {
            const Icon = s.icon;
            return (
              <button key={s.id} onClick={() => setCurrentView(s.id)} className={s.primary ? 'bg-gold-gradient text-dark-950 rounded-2xl p-4 text-right shadow-gold-md border border-gold-300/40 hover:brightness-105 transition' : 'bg-dark-900 border border-dark-800 hover:border-gold-500/50 rounded-2xl p-4 text-right transition'}>
                <Icon className={s.primary ? 'w-6 h-6' : 'w-6 h-6 text-gold-400'} />
                <span className={`block font-black mt-3 ${s.primary ? '' : 'text-slate-100'}`}>{s.label}</span>
                <span className={`text-[11px] ${s.primary ? 'text-dark-900/70' : 'text-slate-500'}`}>{s.sub}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-[1fr_340px] gap-4 items-start">
        <Card title="آخر العمليات" right={<button className="text-xs text-gold-400 font-bold" onClick={() => setCurrentView('invoices')}>كل الفواتير ←</button>}>
          {recent.length === 0 ? (
            <p className="text-xs text-slate-500 text-center py-8">لا توجد فواتير بعد. ابدأ بفاتورة جديدة.</p>
          ) : (
            <div className="divide-y divide-dark-800">
              {recent.map(i => (
                <div key={i.id} className="flex items-center justify-between py-3">
                  <div>
                    <span className="font-mono font-black text-gold-300 text-sm">{i.invoiceNumber || '-'}</span>
                    <span className="text-xs text-slate-400 mr-3">{i.employeeName}{i.customerName ? ` · ${i.customerName}` : ''}</span>
                  </div>
                  <div className="flex items-center gap-4">
                    <span className="text-[11px] text-slate-500">{formatDateTime(i.createdAt)}</span>
                    <span className="font-mono font-black text-slate-100 w-28 text-left">{formatCurrency(i.net)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <div className="space-y-4">
          <Card title="السلف المستحقة">
            <p className="text-3xl font-black font-mono text-amber-400">{formatCurrency(debt)}</p>
            <p className="text-xs text-slate-500 mt-1">{openAdv.length} سلفة مفتوحة</p>
          </Card>
          <Card title="تنبيهات المخزون">
            {low.length === 0 ? (
              <p className="text-xs text-slate-500">لا توجد أصناف منخفضة.</p>
            ) : (
              <div className="space-y-2">
                {low.slice(0, 5).map(p => (
                  <div key={p.id} className="flex items-center justify-between text-sm">
                    <span className="flex items-center gap-2 text-slate-200"><AlertTriangle className="w-3.5 h-3.5 text-amber-400" />{p.name}</span>
                    <span className={`font-mono font-bold ${p.stock === 0 ? 'text-red-400' : 'text-amber-400'}`}>{p.stock === 0 ? 'نفد' : `${p.stock} قطعة`}</span>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>
    </Page>
  );
};
