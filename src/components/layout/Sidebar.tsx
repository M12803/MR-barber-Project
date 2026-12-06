import React from 'react';
import { useApp } from '../../context/AppContext';
import {
  LayoutDashboard,
  Users,
  Scissors,
  Receipt,
  FileSpreadsheet,
  Settings,
  HandCoins,
  Package,
  Tag,
  FilePlus2,
  Wallet,
  ShoppingCart,
  ShieldCheck,
} from 'lucide-react';
import { cn } from '../../lib/utils';

export const Sidebar: React.FC = () => {
  const { currentView, setCurrentView, currentUser, db } = useApp();

  const isAdmin = currentUser?.role === 'ADMIN';

  // Count pending advances for Admin badge
  const pendingAdvances = db.advances.filter(a => a.status === 'PENDING').length;

  type Item = { id: string; label: string; icon: React.ComponentType<{ className?: string }>; badge?: number };
  type Section = { title?: string; items: Item[] };

  const cashierOn = db.settings.cashierMode === true;
  const isCashier = currentUser?.role === 'CASHIER';

  // The cashier desk: separate pages, one job each
  const cashierItems: Item[] = [
    { id: 'cashier', label: 'الرئيسية', icon: LayoutDashboard },
    { id: 'pos', label: 'فاتورة جديدة', icon: FilePlus2 },
    { id: 'sell', label: 'بيع منتجات', icon: Tag },
    { id: 'invoices', label: 'الفواتير', icon: Receipt },
    { id: 'advances', label: 'السلف', icon: HandCoins },
    { id: 'settlement', label: 'تصفية الموظفين', icon: Wallet },
    { id: 'expenses', label: 'مصروفات الدرج', icon: Wallet },
    { id: 'inventory', label: 'المخزون', icon: Package },
    { id: 'purchases', label: 'المشتريات', icon: ShoppingCart },
  ];

  const adminSections: Section[] = [
    { items: [{ id: 'dashboard', label: 'لوحة التحكم', icon: LayoutDashboard }] },
    ...(cashierOn ? [{ title: 'الكاشير', items: cashierItems }] : []),
    {
      title: 'الإدارة',
      items: [
        { id: 'employees', label: 'الموظفون', icon: Users },
        { id: 'operations', label: 'العمليات والسلف والمصاريف', icon: Receipt, badge: pendingAdvances > 0 ? pendingAdvances : undefined },
        // وضع الموظفين: مفيش مكتب كاشير، فالتصفية بتفضل متاحة للأدمن من قسم الإدارة
        ...(cashierOn ? [] : [{ id: 'settlement', label: 'تصفية الموظفين', icon: Wallet }]),
        { id: 'pricing', label: 'الخدمات والأسعار', icon: Tag },
        ...(cashierOn ? [] : [
          { id: 'pos', label: 'فاتورة جديدة', icon: FilePlus2 },
          { id: 'invoices', label: 'الفواتير', icon: Receipt },
          { id: 'sell', label: 'بيع منتجات', icon: Tag },
          { id: 'purchases', label: 'شراء منتجات', icon: ShoppingCart },
          { id: 'inventory', label: 'المخزن والمنتجات', icon: Package },
        ]),
        { id: 'reports', label: 'التقارير والإحصائيات', icon: FileSpreadsheet },
        { id: 'safety', label: 'الأمان والنسخ الاحتياطي', icon: ShieldCheck },
        { id: 'settings', label: 'الإعدادات والخدمات', icon: Settings },
      ],
    },
  ];

  const sections: Section[] = isAdmin
    ? adminSections
    : isCashier
      ? [{ title: 'الكاشير', items: cashierItems }]
      : [{ items: [
        { id: 'employee-home', label: 'حسابي وتسجيلاتي', icon: Scissors },
        ...(cashierOn ? [] : [
          { id: 'sell', label: 'بيع منتجات', icon: Tag },
          { id: 'purchases', label: 'شراء منتجات', icon: ShoppingCart },
        ]),
      ] }];

  return (
    <aside className="w-64 bg-dark-900 border-l border-gold-500/15 flex flex-col h-[calc(100vh-4.5rem)] sticky top-18 select-none">
      <div className="p-4 border-b border-dark-800">
        <span className="text-[11px] font-bold uppercase tracking-wider text-gold-400 block mb-1">
          {isAdmin ? 'إدارة الصالون (المالك)' : isCashier ? 'حساب الكاشير' : 'حساب الحلاق'}
        </span>
        <p className="text-xs text-slate-400 truncate">
          {isAdmin ? 'التحكم الشامل والتقارير' : currentUser?.displayName}
        </p>
      </div>

      <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
        {sections.map((sec, si) => (
          <div key={si} className={si > 0 ? 'pt-3' : ''}>
            {sec.title && <span className="block text-[10px] font-black tracking-widest text-gold-500/70 px-3 pb-1.5">{sec.title}</span>}
            <div className="space-y-1">
              {sec.items.map(item => {
                const Icon = item.icon;
                const isActive = currentView === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => setCurrentView(item.id)}
                    className={cn(
                      'w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-[13px] font-bold transition-all duration-200 group text-right',
                      isActive
                        ? 'bg-gold-500/15 text-gold-300 border border-gold-500/35 shadow-gold-sm'
                        : 'text-slate-400 hover:text-slate-100 hover:bg-dark-800/80 border border-transparent'
                    )}
                  >
                    <div className="flex items-center gap-3">
                      <Icon className={cn('w-4 h-4 transition-transform group-hover:scale-110', isActive ? 'text-gold-400' : 'text-slate-500 group-hover:text-slate-300')} />
                      <span>{item.label}</span>
                    </div>
                    {item.badge !== undefined && <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500 text-dark-950 font-mono">{item.badge}</span>}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Footer System Status */}
      <div className="p-3.5 border-t border-dark-800 bg-dark-950/40 text-center">
        <div className="flex items-center justify-center gap-2 text-[11px] text-emerald-400 font-medium">
          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
          <span>يعمل محلياً بدون إنترنت</span>
        </div>
        <p className="text-[10px] text-slate-500 mt-1 font-mono">
          MR Barbers System v2.0
        </p>
      </div>
    </aside>
  );
};
