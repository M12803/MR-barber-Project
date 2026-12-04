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
import { CashierView } from '../features/pricing/CashierView';
import { CASHIER_VIEWS } from '../lib/permissions';
import { INITIAL_DATABASE } from '../lib/db/mockData';
import { SafetyView } from '../features/safety/SafetyView';
import { backupService } from '../services/backupService';
import { PricingView } from '../features/pricing/PricingView';
import { ReportsView } from '../features/reports/ReportsView';
import { SettingsView } from '../features/settings/SettingsView';

export const AppContent: React.FC = () => {
  const { currentUser, currentView, setCurrentView } = useApp();
  const [isQuickSwitchOpen, setIsQuickSwitchOpen] = useState(false);
  const [recoveryMsg, setRecoveryMsg] = useState('');

  // Automatic snapshots start with the app; if the main data was unreadable, restore the newest good snapshot.
  useEffect(() => {
    backupService.start();
    backupService.recoverIfCorrupt().then(r => {
      if (r.message) setRecoveryMsg(r.message);
    });
  }, []);

  if (!currentUser || currentView === 'login') {
    return <LoginView />;
  }

  const renderCurrentView = () => {
    // If employee is logged in, they strictly view EmployeeHome
    if (currentUser.role === 'EMPLOYEE') {
      return <EmployeeHome />;
    }

    // Cashier: only the cashier desk and inventory buy/sell
    if (currentUser.role === 'CASHIER') {
      return currentView === 'inventory' && CASHIER_VIEWS.includes(currentView) ? <InventoryView /> : <CashierView />;
    }

    // Admin views
    switch (currentView) {
      case 'dashboard':
        return <AdminDashboard />;
      case 'employees':
        return <EmployeesView />;
      case 'operations':
        return <OperationsView />;
      case 'cashier':
        return <CashierView />;
      case 'safety':
        return <SafetyView />;
      case 'pricing':
        return <PricingView />;
      case 'inventory':
        return <InventoryView />;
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
