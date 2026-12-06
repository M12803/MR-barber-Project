import React, { useEffect, useState } from 'react';
import { useApp } from '../context/AppContext';
import { Header } from '../components/layout/Header';
import { Sidebar } from '../components/layout/Sidebar';
import { QuickSwitchModal } from '../components/layout/QuickSwitchModal';

// Features
import { LoginView } from '../features/auth/LoginView';
import { EmployeeHome } from '../features/employee-home/EmployeeHome';
import { AdminDashboard } from '../features/dashboard/AdminDashboard';
import { EmployeesView } from '../features/employees/EmployeesView';
import { OperationsView } from '../features/operations/OperationsView';
import { InventoryView } from '../features/inventory/InventoryView';
import { CashierHome } from '../features/cashier/CashierHome';
import { PosView } from '../features/cashier/PosView';
import { InvoicesView } from '../features/cashier/InvoicesView';
import { AdvancesView } from '../features/cashier/AdvancesView';
import { ExpensesView } from '../features/cashier/ExpensesView';
import { PurchasesView } from '../features/cashier/PurchasesView';
import { SettlementView } from '../features/cashier/SettlementView';
import { CASHIER_VIEWS } from '../lib/permissions';
import { INITIAL_DATABASE } from '../lib/db/mockData';
import { SafetyView } from '../features/safety/SafetyView';
import { backupService, snapshotStatus } from '../services/backupService';
import { RecoveryView } from '../features/safety/RecoveryView';
import { dbStorage } from '../lib/db/storage';
import { serverStore } from '../lib/db/serverStore';
import { isValidRole } from '../lib/permissions';
import { PricingView } from '../features/pricing/PricingView';
import { ReportsView } from '../features/reports/ReportsView';
import { SettingsView } from '../features/settings/SettingsView';

export const AppContent: React.FC = () => {
  const { currentUser, currentView, setCurrentView, db } = useApp();
  const [isQuickSwitchOpen, setIsQuickSwitchOpen] = useState(false);
  const [recoveryMsg, setRecoveryMsg] = useState('');
  // 'checking' while we try to restore unreadable data; 'blocked' when the admin must choose how to recover
  const [dataState, setDataState] = useState<'ok' | 'checking' | 'blocked'>(dbStorage.wasCorrupt || dbStorage.startedFresh ? 'checking' : 'ok');
  const [health, setHealth] = useState({ saveFailed: false, saveError: '', snapOk: true, snapError: '', otherTab: false, server: serverStore.state, serverErr: '' });
  useEffect(() => {
    const t = setInterval(() => {
      setHealth(h => {
        const n = { saveFailed: dbStorage.saveFailed, saveError: dbStorage.saveError, snapOk: snapshotStatus.ok, snapError: snapshotStatus.error, otherTab: dbStorage.otherTabOpen, server: serverStore.state, serverErr: serverStore.lastError };
        return JSON.stringify(n) === JSON.stringify(h) ? h : n;
      });
    }, 1500);
    return () => clearInterval(t);
  }, []);

  // Automatic snapshots start with the app; if the main data was unreadable, restore the newest good snapshot.
  useEffect(() => {
    // recover FIRST, so the placeholder data is never snapshotted over a real backup
    backupService.recoverIfCorrupt().then(r => {
      if (r.message) setRecoveryMsg(r.message);
      setDataState(dbStorage.wasCorrupt ? 'blocked' : 'ok');
      backupService.start();
    });
  }, []);

  if (dataState === 'checking') {
    return <div className="min-h-screen bg-dark-950 flex items-center justify-center text-slate-300 text-sm">جاري فحص بيانات الجهاز...</div>;
  }
  if (dataState === 'blocked') {
    return <RecoveryView message={recoveryMsg} onResolved={() => { setRecoveryMsg(''); setDataState('ok'); }} />;
  }
  // Shown before anything else: an empty system must never look normal.
  const dataNotice = dbStorage.startedWithSeed ? (
    <div className="bg-red-600/30 border-b-2 border-red-500 text-red-100 text-xs font-black px-5 py-3 leading-6">
      تنبيه مهم: البرنامج فتح ببيانات جديدة، ومفيش بيانات قديمة اتلقت على الجهاز ده. لو الصالون كان شغال قبل كده، متسجلش أي فاتورة أو حركة دلوقتي. ادخل بحساب الأدمن، وبعدين من «الإعدادات والخدمات» اضغط «استعادة البيانات من ملف» واختار ملف النسخة الاحتياطية اللي حمّلته من النسخة القديمة.
    </div>
  ) : dbStorage.migratedFromBrowser ? (
    <div className="bg-emerald-600/20 border-b border-emerald-500/50 text-emerald-200 text-xs font-bold px-5 py-2">
      تم نقل بيانات الصالون من النسخة القديمة في المتصفح ده إلى ملف البيانات على الجهاز.
    </div>
  ) : null;

  if (!currentUser || currentView === 'login' || !isValidRole(currentUser.role)) {
    return (
      <>
        {dataNotice}
        <LoginView />
      </>
    );
  }

  // The cashier pages. The cashier can open only these; the admin opens them while cashier mode is on.
  const cashierPage = (view: string) => {
    switch (view) {
      case 'pos': return <PosView key="service" mode="service" />;
      case 'sell': return <PosView key="goods" mode="goods" />;
      case 'invoices': return <InvoicesView />;
      case 'advances': return <AdvancesView />;
      case 'expenses': return <ExpensesView />;
      case 'inventory': return <InventoryView />;
      case 'purchases': return <PurchasesView />;
      case 'settlement': return <SettlementView />;
      default: return <CashierHome />;
    }
  };

  const renderCurrentView = () => {
    // If employee is logged in, they strictly view EmployeeHome
    if (currentUser.role === 'EMPLOYEE') {
      // employee mode only: a barber may sell and buy products (drawer, not his account)
      if (db.settings.cashierMode !== true) {
        if (currentView === 'sell') return <PosView key="goods" mode="goods" />;
        if (currentView === 'purchases') return <PurchasesView />;
      }
      return <EmployeeHome />;
    }

    // Cashier: only the cashier desk and inventory buy/sell
    if (currentUser.role === 'CASHIER') {
      if (db.settings.cashierMode !== true) return <LoginView />; // cashier mode is OFF: the cashier is closed
      return cashierPage(CASHIER_VIEWS.includes(currentView) ? currentView : 'cashier');
    }

    // Anything that is not exactly the admin never sees the admin screens
    if (currentUser.role !== 'ADMIN') return <LoginView />;
    // Admin views
    switch (currentView) {
      case 'dashboard':
        return <AdminDashboard />;
      case 'employees':
        return <EmployeesView />;
      case 'operations':
        return <OperationsView />;
      case 'sell':
        return <PosView key="goods" mode="goods" />;
      case 'purchases':
        return <PurchasesView />;
      case 'pos':
        return <PosView key="service" mode="service" />;
      case 'invoices':
        return <InvoicesView />;
      case 'cashier':
      case 'advances':
      case 'expenses':
        return db.settings.cashierMode === true ? cashierPage(currentView) : <AdminDashboard />;
      case 'safety':
        return <SafetyView />;
      case 'pricing':
        return <PricingView />;
      case 'inventory':
        return <InventoryView />;
      case 'settlement':
        // التصفية مش مرتبطة بوضع الكاشير: أي صالون بيدفع حلاقينه آخر الشهر.
        return <SettlementView />;
      case 'reports':
        return <ReportsView />;
      case 'settings':
        return <SettingsView />;
      default:
        return <AdminDashboard />;
    }
  };

  return (
    <div className="min-h-screen bg-dark-950 flex flex-col font-sans">
      <Header onOpenQuickSwitch={() => setIsQuickSwitchOpen(true)} />

      <div className="flex-1 flex overflow-hidden">
        <Sidebar />
        <main className="flex-1 flex flex-col overflow-hidden">
          {currentUser.role === 'ADMIN' &&
            currentUser.pinCode === INITIAL_DATABASE.users.find(u => u.role === 'ADMIN')?.pinCode && (
              <div className="bg-amber-500/15 border-b border-amber-500/40 text-amber-300 text-xs font-bold px-5 py-2 flex items-center justify-between">
                <span>تنبيه أمان: كلمة مرور الأدمن هي الكلمة الافتراضية. غيّرها الآن من الإعدادات.</span>
                <button className="underline" onClick={() => setCurrentView('settings')}>فتح الإعدادات</button>
              </div>
            )}
          {dataNotice}
          {health.saveFailed && (
            <div className="bg-red-600/25 border-b border-red-500 text-red-200 text-xs font-black px-5 py-2">تحذير: البيانات لا تُحفظ على الجهاز الآن. {health.saveError}</div>
          )}
          {health.server === 'offline' && (
            <div className="bg-red-600/25 border-b border-red-500 text-red-200 text-xs font-black px-5 py-2">تحذير: مش قادر أكتب في ملف البيانات على الجهاز دلوقتي. التغييرات محفوظة مؤقتاً في المتصفح وهتتحفظ لوحدها أول ما يرجع. سيب النافذة مفتوحة، أو اقفل البرنامج وشغّله تاني من الاختصار.</div>
          )}
          {!health.snapOk && (
            <div className="bg-red-500/15 border-b border-red-500/40 text-red-300 text-xs font-bold px-5 py-2">{health.snapError}</div>
          )}
          {health.otherTab && (
            <div className="bg-amber-500/15 border-b border-amber-500/40 text-amber-300 text-xs font-bold px-5 py-2">تنبيه: التطبيق مفتوح في نافذة أو تبويب آخر. استخدم نافذة واحدة فقط حتى لا تتعارض التغييرات.</div>
          )}
          {recoveryMsg && (
            <div className="bg-red-500/15 border-b border-red-500/40 text-red-300 text-xs font-bold px-5 py-2">{recoveryMsg}</div>
          )}
          {currentUser.role === 'ADMIN' && backupService.needsFileCopy() && (
            <div className="bg-sky-500/10 border-b border-sky-500/30 text-sky-300 text-xs font-bold px-5 py-2 flex items-center justify-between">
              <span>لا توجد نسخة ملف محمّلة خلال آخر 24 ساعة. حمّل نسخة وخزّنها خارج الجهاز.</span>
              <button className="underline" onClick={() => setCurrentView('safety')}>فتح الأمان والنسخ</button>
            </div>
          )}
          {renderCurrentView()}
        </main>
      </div>

      {/* Quick Switch Modal */}
      <QuickSwitchModal
        isOpen={isQuickSwitchOpen}
        onClose={() => setIsQuickSwitchOpen(false)}
      />
    </div>
  );
};
