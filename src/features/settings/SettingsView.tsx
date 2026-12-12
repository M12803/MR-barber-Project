import { adminService } from '../../services/adminService';
import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { dbStorage } from '../../lib/db/storage';
import { generateId, formatCurrency } from '../../lib/utils';
import { ServiceType } from '../../types';
import { backupService } from '../../services/backupService';
import { serviceService } from '../../services/serviceService';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';
import {
  Settings,
  Scissors,
  Plus,
  Edit2,
  Trash2,
  Save,
  Download,
  Upload,
  CheckCircle2,
  ShieldCheck,
  RotateCcw,
  AlertTriangle,
} from 'lucide-react';

export const SettingsView: React.FC = () => {
  const { db, currentUser, refreshDb } = useApp();

  // Shop Info
  const [shopName, setShopName] = useState(db.settings.shopName);
  const [shopSubtitle, setShopSubtitle] = useState(db.settings.shopSubtitle);
  const [phone, setPhone] = useState(db.settings.phone);
  const [saveSuccess, setSaveSuccess] = useState(false);
  // Shop-wide staff percentage (settlement)
  const [staffPercent, setStaffPercent] = useState(db.settings.staffCommissionPercent != null ? String(db.settings.staffCommissionPercent) : '');
  const [staffPercentMsg, setStaffPercentMsg] = useState('');

  // Admin credentials
  const adminUser = db.users.find(u => u.role === 'ADMIN');
  const [adminUsername, setAdminUsername] = useState(adminUser?.username || 'Admin');
  const [adminPassword, setAdminPassword] = useState(adminUser?.pinCode || '');
  const [adminSaveSuccess, setAdminSaveSuccess] = useState(false);
  const [adminError, setAdminError] = useState('');

  // Service Edit / Add Modal
  const [isServiceModalOpen, setIsServiceModalOpen] = useState(false);
  const [editingService, setEditingService] = useState<ServiceType | null>(null);
  const [serviceName, setServiceName] = useState('');
  const [servicePrice, setServicePrice] = useState('80');

  // Factory / Day 1 Reset Modal
  const [isResetModalOpen, setIsResetModalOpen] = useState(false);
  const [resetType, setResetType] = useState<'fresh_start' | 'factory_default'>('fresh_start');
  const [resetPinInput, setResetPinInput] = useState('');
  const [resetError, setResetError] = useState('');
  const [resetSuccessMessage, setResetSuccessMessage] = useState('');

  const handleOpenResetModal = (type: 'fresh_start' | 'factory_default') => {
    setResetType(type);
    setResetPinInput('');
    setResetError('');
    setIsResetModalOpen(true);
  };

  const handleConfirmReset = (e: React.FormEvent) => {
    e.preventDefault();
    setResetError('');
    if (!resetPinInput.trim()) {
      setResetError('يرجى إدخال كلمة مرور أو PIN الأدمن للتأكيد');
      return;
    }
    if (!adminUser || resetPinInput.trim() !== adminUser.pinCode) {
      setResetError('كلمة مرور الأدمن غير صحيحة');
      return;
    }

    if (resetType === 'fresh_start') {
      dbStorage.resetToFreshInstallation(currentUser);
      setResetSuccessMessage('تم مسح العمليات من الشاشة. نسخة كاملة قبل المسح محفوظة في شاشة الأمان والنسخ ويمكنك استعادتها.');
    } else {
      dbStorage.resetToFactory(currentUser);
      setResetSuccessMessage('تم الرجوع لبيانات المصنع. نسخة كاملة قبل ذلك محفوظة في شاشة الأمان والنسخ ويمكنك استعادتها.');
    }

    setIsResetModalOpen(false);
    setResetPinInput('');
    refreshDb();
    setTimeout(() => setResetSuccessMessage(''), 6000);
  };

  const handleSaveShopInfo = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      adminService.saveShopInfo(currentUser, { shopName, shopSubtitle, phone });
    } catch (err) {
      alert((err as Error).message);
      return;
    }
    setSaveSuccess(true);
    setTimeout(() => setSaveSuccess(false), 3000);
    refreshDb();
  };

  const handleSaveAdminCredentials = (e: React.FormEvent) => {
    e.preventDefault();
    setAdminError('');
    if (!adminUsername.trim()) {
      setAdminError('اسم المستخدم مطلوب');
      return;
    }
    if (!adminPassword.trim() || adminPassword.length < 4) {
      setAdminError('كلمة المرور يجب أن تكون 4 أحرف على الأقل');
      return;
    }
    try {
      adminService.saveAdminCredentials(currentUser, adminUsername, adminPassword);
    } catch (err) {
      setAdminError((err as Error).message);
      return;
    }
    setAdminSaveSuccess(true);
    setTimeout(() => setAdminSaveSuccess(false), 3000);
    refreshDb();
  };

  const openAddService = () => {
    setEditingService(null);
    setServiceName('');
    setServicePrice('80');
    setIsServiceModalOpen(true);
  };

  const openEditService = (srv: ServiceType) => {
    setEditingService(srv);
    setServiceName(srv.name);
    setServicePrice(String(srv.defaultPrice));
    setIsServiceModalOpen(true);
  };

  const handleSaveService = (e: React.FormEvent) => {
    e.preventDefault();
    if (!serviceName.trim()) return;
    const priceNum = Number(servicePrice) || 0;

    try {
      if (editingService) {
        serviceService.update(currentUser, editingService.id, { name: serviceName, defaultPrice: priceNum });
      } else {
        serviceService.add(currentUser, serviceName, priceNum);
      }
    } catch (err) {
      alert((err as Error).message);
      return;
    }

    setIsServiceModalOpen(false);
    refreshDb();
  };

  const handleDeleteService = (id: string) => {
    if (confirm('هل تريد حذف هذه الخدمة من قائمة الحلاقة؟')) {
      try {
        serviceService.remove(currentUser, id);
      } catch (err) {
        alert((err as Error).message);
      }
      refreshDb();
    }
  };

  const handleDownloadBackup = () => {
    const backupJson = dbStorage.exportBackup();
    const blob = new Blob([backupJson], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `نسخة_صالون_رمضان_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleRestoreFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = event => {
      const content = event.target?.result as string;
      if (confirm('تنبيه: سيتم استبدال كل البيانات بالملف المحمل، ويشمل الموظفين والحسابات ورموز الدخول (PIN) ووضع الكاشير. يُحفظ الوضع الحالي أولاً كنسخة. هل تود المتابعة؟')) {
        let res: { success: boolean; message: string };
        try {
          res = backupService.restoreFromFile(currentUser, content);
        } catch (err) {
          res = { success: false, message: (err as Error).message };
        }
        if (res.success) {
          alert('تم استعادة البيانات بنجاح!');
          refreshDb();
        } else {
          alert(res.message);
        }
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="flex-1 p-6 space-y-6 overflow-y-auto bg-dark-950 select-none">
      <div>
        <h2 className="text-xl font-black text-slate-100 flex items-center gap-2 font-display">
          <Settings className="w-5 h-5 text-gold-400" />
          <span>إعدادات النظام والخدمات (تحكم الأدمن)</span>
        </h2>
        <p className="text-xs text-slate-400 mt-1">
          إدارة أنواع الحلاقة وأسعارها، بيانات الصالون، والنسخ الاحتياطي للبيانات
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column: Services Management (2 cols) */}
        <div className="lg:col-span-2 space-y-6">
          {/* Service catalogue */}
          <div className="bg-dark-900 border border-dark-800 rounded-3xl p-6 shadow-sm">
            <div className="flex items-center justify-between mb-4 pb-3 border-b border-dark-800">
              <div>
                <h3 className="font-bold text-base text-slate-100 flex items-center gap-2">
                  <Scissors className="w-4 h-4 text-gold-400" />
                  <span>أنواع الحلاقة والأسعار الافتراضية</span>
                </h3>
                <p className="text-xs text-slate-400">
                  تظهر للحلاق في قائمة تسجيل العملاء ويسجل السعر تلقائياً
                </p>
              </div>

              <Button variant="gold" size="sm" onClick={openAddService}>
                <Plus className="w-4 h-4 ml-1" />
                إضافة نوع حلاقة
              </Button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {db.services.map(srv => (
                <div
                  key={srv.id}
                  className="p-4 bg-dark-850 border border-dark-750 rounded-2xl flex items-center justify-between"
                >
                  <div>
                    <h4 className="font-bold text-slate-100 text-sm">{srv.name}</h4>
                    <span className="font-mono font-bold text-xs text-gold-400 mt-0.5 block">
                      {formatCurrency(srv.defaultPrice)}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => openEditService(srv)}
                      className="p-1.5 text-slate-400 hover:text-gold-400 rounded-lg bg-dark-800 hover:bg-dark-750 transition"
                    >
                      <Edit2 className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => handleDeleteService(srv.id)}
                      className="p-1.5 text-slate-400 hover:text-red-400 rounded-lg bg-dark-800 hover:bg-dark-750 transition"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Work mode: old direct mode or cashier mode (never both) */}
          <div className="bg-dark-900 border border-gold-500/30 rounded-3xl p-6 shadow-sm space-y-3">
            <h3 className="font-bold text-base text-slate-100 pb-3 border-b border-dark-800">طريقة العمل: وضع الموظفين أو وضع الكاشير</h3>
            <p className="text-xs text-slate-400">
              الوضع الحالي: <b className="text-gold-300">{db.settings.cashierMode ? 'وضع الكاشير' : 'وضع الموظفين'}</b>
            </p>
            <p className="text-xs text-slate-400">
              وضع الموظفين: الحلاق يسجل عمله وسلفه وبيع المنتجات وشراء المنتجات بنفسه، ولا يوجد كاشير. بيع المنتجات يدخل الدرج ولا يُسجَّل في حساب الحلاق. وضع الكاشير: الكاشير يسجل الخدمات والبيع والسلف والسداد لكل حلاق، وتسجيل الحلاقين لنفسهم مغلق. الدرج والتقارير واحدة في الوضعين ولا تُحذف أي بيانات عند التبديل.
            </p>
            <Button
              variant="gold"
              size="sm"
              onClick={() => {
                const on = !db.settings.cashierMode;
                if (!window.confirm(on ? 'تفعيل وضع الكاشير؟ سيُغلق تسجيل الحلاقين لأنفسهم ويفتح حساب الكاشير. لا تُحذف أي بيانات.' : 'التحويل إلى وضع الموظفين؟ سيُغلق حساب الكاشير ويسجل الحلاقون لأنفسهم. لا تُحذف أي بيانات.')) return;
                try {
                  adminService.setCashierMode(currentUser, on);
                } catch (err) {
                  alert((err as Error).message);
                }
                refreshDb();
              }}
            >
              {db.settings.cashierMode ? 'التحويل إلى وضع الموظفين' : 'التحويل إلى وضع الكاشير'}
            </Button>
          </div>

          {/* Shop Information Form */}
          <div className="bg-dark-900 border border-dark-800 rounded-3xl p-6 shadow-sm">
            <h3 className="font-bold text-base text-slate-100 mb-4 pb-3 border-b border-dark-800">
              بيانات وهوية الصالون
            </h3>

            <form onSubmit={handleSaveShopInfo} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-slate-300 font-bold mb-1">اسم الصالون:</label>
                  <input
                    type="text"
                    required
                    value={shopName}
                    onChange={e => setShopName(e.target.value)}
                    className="w-full bg-dark-800 border border-dark-700 rounded-xl px-3 py-2 text-slate-100 focus:outline-none focus:border-gold-500/60"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 font-bold mb-1">الوصف والشعار:</label>
                  <input
                    type="text"
                    value={shopSubtitle}
                    onChange={e => setShopSubtitle(e.target.value)}
                    className="w-full bg-dark-800 border border-dark-700 rounded-xl px-3 py-2 text-slate-100 focus:outline-none focus:border-gold-500/60"
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-300 font-bold mb-1">رقم هاتف الصالون:</label>
                <input
                  type="text"
                  value={phone}
                  onChange={e => setPhone(e.target.value)}
                  className="w-full bg-dark-800 border border-dark-700 rounded-xl px-3 py-2 font-mono text-slate-100 focus:outline-none focus:border-gold-500/60"
                />
              </div>

              <div className="pt-2 flex items-center justify-between border-t border-dark-800">
                {saveSuccess && (
                  <span className="text-xs text-emerald-400 font-bold flex items-center gap-1">
                    <CheckCircle2 className="w-4 h-4" />
                    تم الحفظ بنجاح
                  </span>
                )}
                <Button type="submit" variant="gold" className="mr-auto">
                  <Save className="w-4 h-4 ml-1.5" />
                  حفظ البيانات
                </Button>
              </div>
            </form>

            <form
              onSubmit={e => {
                e.preventDefault();
                try {
                  adminService.setStaffCommissionPercent(currentUser, staffPercent.trim() === '' ? null : Number(staffPercent));
                  setStaffPercentMsg(staffPercent.trim() === '' ? 'تم مسح النسبة العامة' : 'تم حفظ النسبة العامة');
                  refreshDb();
                  setTimeout(() => setStaffPercentMsg(''), 4000);
                } catch (err) {
                  setStaffPercentMsg((err as Error).message);
                }
              }}
              className="mt-6 pt-4 border-t border-dark-800 space-y-2 text-xs"
            >
              <label className="block text-slate-300 font-bold">
                نسبة الموظفين العامة % (بتتطبق على أي موظف مفيش له نسبة خاصة)
              </label>
              <div className="flex gap-2 items-center">
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="any"
                  value={staffPercent}
                  onChange={e => setStaffPercent(e.target.value)}
                  placeholder="مثال: 50"
                  className="w-40 bg-dark-800 border border-dark-700 rounded-xl px-3 py-2 font-mono text-slate-100 focus:outline-none focus:border-gold-500/60"
                />
                <Button type="submit" variant="secondary">حفظ النسبة العامة</Button>
                {staffPercentMsg && <span className="text-emerald-400 font-bold">{staffPercentMsg}</span>}
              </div>
              <p className="text-[11px] text-slate-500">
                النسبة الخاصة للموظف (من صفحة الموظفين) بتغلب النسبة العامة. التصفية بتوريك النسبة اللي اتطبقت وجاية منين.
              </p>
            </form>
          </div>
        </div>

        {/* Right Column: Admin Credentials + Backup & Restore (1 col) */}
        <div className="space-y-6">
          {/* Admin Credentials Card */}
          <div className="bg-dark-900 border border-gold-500/20 rounded-3xl p-6 shadow-sm">
            <h3 className="font-bold text-base text-slate-100 mb-1 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-gold-400" />
              بيانات دخول الأدمن
            </h3>
            <p className="text-xs text-slate-400 mb-4 leading-relaxed">
              غيّر اسم المستخدم وكلمة المرور بتاعتك. تأكد منهم قبل الحفظ.
            </p>
            <form onSubmit={handleSaveAdminCredentials} className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-300 font-bold mb-1">اسم المستخدم:</label>
                <input
                  type="text"
                  value={adminUsername}
                  onChange={e => setAdminUsername(e.target.value)}
                  className="w-full bg-dark-800 border border-dark-700 rounded-xl px-3 py-2 text-slate-100 font-mono focus:outline-none focus:border-gold-500/60"
                />
              </div>
              <div>
                <label className="block text-slate-300 font-bold mb-1">كلمة المرور (PIN):</label>
                <input
                  type="text"
                  value={adminPassword}
                  onChange={e => setAdminPassword(e.target.value)}
                  className="w-full bg-dark-800 border border-dark-700 rounded-xl px-3 py-2 text-slate-100 font-mono tracking-widest focus:outline-none focus:border-gold-500/60"
                />
              </div>
              {adminError && (
                <p className="text-red-400 text-[11px]">{adminError}</p>
              )}
              <div className="flex items-center justify-between pt-1">
                {adminSaveSuccess && (
                  <span className="text-xs text-emerald-400 flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" /> تم الحفظ
                  </span>
                )}
                <Button type="submit" variant="gold" size="sm" className="mr-auto">
                  <Save className="w-3.5 h-3.5 ml-1" />
                  حفظ بيانات الأدمن
                </Button>
              </div>
            </form>
          </div>
          <div className="space-y-6">
            {/* Backup card */}
            <div className="bg-dark-900 border border-dark-800 rounded-3xl p-6 shadow-sm">
              <h3 className="font-bold text-base text-slate-100 mb-2">
                النسخ الاحتياطي للبيانات
              </h3>
              <p className="text-xs text-slate-400 mb-5 leading-relaxed">
                احفظ نسخة من بيانات المحل وسجلات الحلاقة والسلف على فلاش ميموري خارجي لضمان الأمان.
              </p>

              <div className="space-y-3 text-xs">
                <Button
                  variant="outline-gold"
                  size="md"
                  className="w-full"
                  onClick={handleDownloadBackup}
                >
                  <Download className="w-4 h-4 ml-2" />
                  تحميل نسخة احتياطية (.json)
                </Button>

                <label className="w-full inline-flex items-center justify-center font-bold rounded-xl transition text-xs px-4 py-2.5 bg-dark-800 hover:bg-dark-750 text-slate-200 border border-dark-700 cursor-pointer">
                  <Upload className="w-4 h-4 ml-2" />
                  <span>استعادة البيانات من ملف</span>
                  <input
                    type="file"
                    accept=".json"
                    onChange={handleRestoreFile}
                    className="hidden"
                  />
                </label>
              </div>
            </div>

            {/* Factory / Day 1 Fresh Start Card */}
            <div className="bg-dark-900 border border-red-900/40 rounded-3xl p-6 shadow-sm">
              <h3 className="font-bold text-base text-red-300 mb-2 flex items-center gap-2">
                <RotateCcw className="w-4 h-4 text-red-400" />
                تهيئة وبدء النظام من الصفر
              </h3>
              <p className="text-xs text-slate-400 mb-4 leading-relaxed">
                استخدم هذا الزر عندما تسلّم السيستم للعميل لتصفير كل التذاكر والسلف التجريبية، ويبدأ المحل من اليوم الأول برصيد صفر.
              </p>

              {resetSuccessMessage && (
                <div className="mb-4 p-3 bg-emerald-950/60 border border-emerald-500/50 rounded-xl text-xs text-emerald-300 font-bold flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>{resetSuccessMessage}</span>
                </div>
              )}

              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => handleOpenResetModal('fresh_start')}
                  className="w-full py-2.5 px-4 bg-red-950/40 hover:bg-red-900/60 text-red-300 border border-red-700/50 rounded-xl text-xs font-bold transition flex items-center justify-center gap-2"
                >
                  <RotateCcw className="w-4 h-4 text-red-400" />
                  <span>مسح العمليات والسلف والمصروفات والمخزون وبدء يوم جديد (يحفظ نسخة قبل المسح)</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleOpenResetModal('factory_default')}
                  className="w-full py-2 px-3 text-slate-500 hover:text-slate-300 text-[11px] transition text-center"
                >
                  مسح كل شيء والرجوع لبيانات المصنع (يحفظ نسخة قبل المسح)
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Add / Edit Service Modal */}
      <Modal
        isOpen={isServiceModalOpen}
        onClose={() => setIsServiceModalOpen(false)}
        title={editingService ? 'تعديل نوع الحلاقة' : 'إضافة نوع حلاقة جديد'}
        subtitle="تحديد اسم الخدمة وسعرها الافتراضي"
      >
        <form onSubmit={handleSaveService} className="space-y-4 text-xs">
          <div>
            <label className="block text-slate-300 font-bold mb-1">اسم نوع الحلاقة:</label>
            <input
              type="text"
              required
              value={serviceName}
              onChange={e => setServiceName(e.target.value)}
              placeholder="مثال: قصة شعر مميزة"
              className="w-full bg-dark-800 border border-dark-750 rounded-xl px-3 py-2 text-slate-100 focus:outline-none focus:border-gold-500/60"
            />
          </div>

          <div>
            <label className="block text-slate-300 font-bold mb-1">السعر الافتراضي (جنيه):</label>
            <input
              type="number"
              min="0"
              step="any"
              required
              value={servicePrice}
              onChange={e => setServicePrice(e.target.value)}
              className="w-full bg-dark-800 border border-dark-750 rounded-xl px-3 py-2 font-mono text-base font-bold text-gold-300 focus:outline-none focus:border-gold-500/60"
            />
          </div>

          <div className="pt-2 flex justify-end gap-3">
            <Button type="button" variant="secondary" onClick={() => setIsServiceModalOpen(false)}>
              إلغاء
            </Button>
            <Button type="submit" variant="gold">
              {editingService ? 'حفظ التعديل' : 'إضافة نوع الحلاقة'}
            </Button>
          </div>
        </form>
      </Modal>
      {/* Factory / Day 1 Reset Security Modal */}
      <Modal
        isOpen={isResetModalOpen}
        onClose={() => setIsResetModalOpen(false)}
        title={
          resetType === 'fresh_start'
            ? 'تأكيد تصفير العمليات لبدء اليوم الأول'
            : 'تأكيد استعادة ضبط المصنع بالكامل'
        }
        subtitle="عملية حساسة تتطلب تأكيد هوية الأدمن بكلمة المرور"
      >
        <form onSubmit={handleConfirmReset} className="space-y-4 text-xs">
          <div className="p-3.5 bg-red-950/30 border border-red-800/50 rounded-2xl space-y-2">
            <div className="flex items-center gap-2 text-red-400 font-bold">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>
                {resetType === 'fresh_start'
                  ? 'ماذا سيحدث عند الضغط على تصفير العمليات؟'
                  : 'تنبيه: سيتم مسح كافة البيانات والعودة للوضع المبدئي!'}
              </span>
            </div>
            {resetType === 'fresh_start' ? (
              <ul className="text-slate-300 text-[11px] list-disc list-inside space-y-1">
                <li>مسح جميع تذاكر الحلاقة السابقة.</li>
                <li>مسح سجلات السلف والمصاريف والمستلزمات.</li>
                <li>إعادة ضبط عداد التذاكر ليبدأ من (001) لليوم الأول.</li>
                <li>
                  <span className="text-emerald-400 font-semibold">
                    سيتم الحفاظ على:
                  </span>{' '}
                  حسابات الموظفين، قائمة الأسعار، وإعدادات الصالون، ودخول الأدمن.
                </li>
              </ul>
            ) : (
              <p className="text-slate-300 text-[11px] leading-relaxed">
                سيتم مسح أي تعديلات واستعادة البيانات الافتراضية الأصلية للمشروع.
              </p>
            )}
          </div>

          <div>
            <label className="block text-slate-300 font-bold mb-1">
              أدخل كلمة مرور / PIN الأدمن للتأكيد ({adminUser?.username}):
            </label>
            <input
              type="password"
              required
              autoFocus
              value={resetPinInput}
              onChange={e => setResetPinInput(e.target.value)}
              placeholder="اكتب كلمة المرور..."
              className="w-full bg-dark-800 border border-dark-700 rounded-xl px-3 py-2.5 font-mono text-center tracking-widest text-slate-100 focus:outline-none focus:border-red-500"
            />
          </div>

          {resetError && (
            <div className="p-2.5 bg-red-950/50 border border-red-700/60 rounded-xl text-red-300 text-xs font-bold text-center">
              {resetError}
            </div>
          )}

          <div className="pt-2 flex justify-end gap-3">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setIsResetModalOpen(false)}
            >
              إلغاء وتراجع
            </Button>
            <button
              type="submit"
              className="px-4 py-2 bg-red-600 hover:bg-red-500 text-white font-bold rounded-xl transition text-xs shadow-md"
            >
              {resetType === 'fresh_start'
                ? 'نعم، صَفّر العمليات وابدأ من الصفر'
                : 'نعم، استعد ضبط المصنع'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
