import { adminService } from '../../services/adminService';
import { countCustomers } from '../../lib/utils';
import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { formatCurrency, generateId } from '../../lib/utils';
import { dbStorage } from '../../lib/db/storage';
import { Employee } from '../../types';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Modal } from '../../components/ui/Modal';
import { Users, UserPlus, Edit2, KeyRound, Power, CheckCircle2 } from 'lucide-react';
import { staffOf } from '../../lib/staff';

export const EmployeesView: React.FC = () => {
  const { db, currentUser, refreshDb } = useApp();

  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [editingEmp, setEditingEmp] = useState<Employee | null>(null);

  // Form fields
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [pinCode, setPinCode] = useState('1111');
  const [jobRole, setJobRole] = useState<'BARBER' | 'CASHIER'>('BARBER');
  /** نصيب الموظف من شغله بالنسبة المئوية (بيستخدم في تصفية آخر الشهر). */
  const [commissionPercent, setCommissionPercent] = useState('');

  const nextFreePin = () => {
    const used = new Set(db.users.map(u => u.pinCode));
    for (let n = 1111; n <= 9999; n += 1111) if (!used.has(String(n))) return String(n);
    for (let n = 1000; n <= 9999; n++) if (!used.has(String(n))) return String(n);
    return '';
  };

  const openAddModal = () => {
    setEditingEmp(null);
    setName('');
    setPhone('');
    setPinCode(nextFreePin());
    setJobRole('BARBER');
    setCommissionPercent('');
    setIsAddModalOpen(true);
  };

  const openEditModal = (emp: Employee) => {
    setEditingEmp(emp);
    setName(emp.name);
    setPhone(emp.phone || '');
    setPinCode(emp.pinCode);
    setCommissionPercent(emp.commissionPercent != null ? String(emp.commissionPercent) : '');
    setIsAddModalOpen(true);
  };

  const handleSaveEmployee = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      alert('يرجى إدخال اسم الموظف');
      return;
    }

    try {
      adminService.saveEmployee(currentUser, {
        id: editingEmp?.id,
        name,
        phone,
        pinCode,
        jobRole: editingEmp?.jobRole || jobRole,
        commissionPercent: (editingEmp?.jobRole || jobRole) === 'CASHIER' ? null : commissionPercent.trim() === '' ? null : Number(commissionPercent),
      });
    } catch (err) {
      alert((err as Error).message);
      return;
    }

    setIsAddModalOpen(false);
    refreshDb();
  };

  const toggleStatus = (emp: Employee) => {
    try {
      adminService.toggleEmployee(currentUser, emp.id);
    } catch (err) {
      alert((err as Error).message);
    }
    refreshDb();
  };

  return (
    <div className="flex-1 p-6 space-y-6 overflow-y-auto bg-dark-950 select-none">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-black text-slate-100 flex items-center gap-2 font-display">
            <Users className="w-5 h-5 text-gold-400" />
            <span>إدارة الموظفين (فريق الحلاقين)</span>
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            إضافة وتعديل حسابات الحلاقين، تعيين رمز الدخول (PIN)، وإيقاف أو تنشيط الحسابات
          </p>
        </div>

        <Button variant="gold" size="sm" onClick={openAddModal}>
          <UserPlus className="w-4 h-4 ml-1.5" />
          إضافة حلاق جديد
        </Button>
      </div>

      {/* Optional employee profile for the admin (off by default) */}
      {currentUser?.role === 'ADMIN' && (
        <div className="bg-dark-900 border border-dark-800 rounded-3xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-black text-slate-100">ملف موظف للأدمن</h3>
            <p className="text-xs text-slate-400 mt-1 leading-relaxed">
              {db.settings.adminAsEmployee
                ? 'مفعّل: اسمك يظهر في قوائم اختيار الموظف في الفاتورة وبيع المنتجات، ودخل الخدمة يُحسب على ملفك. الفاتورة تبقى مسجلة باسمك ككاشير.'
                : 'متوقف: أنت مستخدم فقط ولا تظهر في أي قائمة موظفين أو تقرير موظفين.'}
            </p>
          </div>
          <Button
            variant={db.settings.adminAsEmployee ? 'ghost' : 'gold'}
            size="sm"
            onClick={() => {
              try {
                adminService.setAdminEmployeeProfile(currentUser, !db.settings.adminAsEmployee);
              } catch (err) {
                alert((err as Error).message);
              }
              refreshDb();
            }}
          >
            {db.settings.adminAsEmployee ? 'إيقاف ملف الموظف' : 'تفعيل ملف الموظف'}
          </Button>
        </div>
      )}

      {/* Employees Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
        {staffOf(db).filter(e => e.jobRole !== 'CASHIER').map(emp => {
          const ops = db.operations.filter(o => o.employeeId === emp.id);
          const totalEarned = ops.reduce((s, o) => s + o.amount, 0);
          const advs = db.advances.filter(a => a.employeeId === emp.id);
          const remainingDebt = advs.reduce((s, a) => s + a.remainingAmount, 0);

          return (
            <div
              key={emp.id}
              className={`bg-dark-900 border rounded-3xl p-5 flex flex-col justify-between transition ${
                emp.isActive
                  ? 'border-dark-800 hover:border-gold-500/40'
                  : 'border-dark-800/50 opacity-60'
              }`}
            >
              <div>
                <div className="flex items-center justify-between mb-4">
                  <div className="w-12 h-12 rounded-2xl bg-gold-500/15 border border-gold-500/30 flex items-center justify-center text-gold-400 font-bold text-lg font-display">
                    {emp.name.charAt(0)}
                  </div>
                  <Badge variant={emp.isActive ? 'success' : 'neutral'}>
                    {emp.isActive ? 'حساب نشط' : 'حساب موقوف'}
                  </Badge>
                </div>

                <h3 className="font-bold text-base text-slate-100">{emp.name}</h3>
                <div className="mt-2 space-y-1 text-xs text-slate-400">
                  {emp.isOwner ? (
                    <div className="flex justify-between">
                      <span>الدخول:</span>
                      <span className="text-gold-400 font-bold">بحساب الأدمن</span>
                    </div>
                  ) : (
                    <div className="flex justify-between">
                      <span>رمز الدخول (PIN):</span>
                      <span className="font-mono font-bold text-gold-400">{emp.pinCode}</span>
                    </div>
                  )}
                  {emp.phone && (
                    <div className="flex justify-between">
                      <span>الهاتف:</span>
                      <span className="font-mono text-slate-300">{emp.phone}</span>
                    </div>
                  )}
                </div>

                <div className="mt-4 pt-3 border-t border-dark-800 space-y-1.5 text-xs">
                  <div className="flex justify-between text-slate-400">
                    <span>إجمالي العملاء:</span>
                    <span className="font-mono font-bold text-slate-200">{countCustomers(ops)} عميل</span>
                  </div>
                  <div className="flex justify-between text-slate-400">
                    <span>إجمالي دخل الحلاقة:</span>
                    <span className="font-mono font-bold text-emerald-400">{formatCurrency(totalEarned)}</span>
                  </div>
                  <div className="flex justify-between text-slate-400">
                    <span>نسبته من الشغل:</span>
                    <span className="font-mono font-bold text-gold-300">{emp.commissionPercent != null ? `${emp.commissionPercent}%` : 'مش محددة'}</span>
                  </div>
                  <div className="flex justify-between text-slate-400">
                    <span>سلف متبقية:</span>
                    <span className="font-mono font-bold text-amber-400">{formatCurrency(remainingDebt)}</span>
                  </div>
                </div>
              </div>

              {/* Actions (the admin's own profile is switched on and off above, it has no PIN to edit) */}
              {!emp.isOwner && (
              <div className="flex items-center gap-2 mt-5 pt-3 border-t border-dark-800">
                <Button
                  variant="secondary"
                  size="sm"
                  className="flex-1"
                  onClick={() => openEditModal(emp)}
                >
                  <Edit2 className="w-3.5 h-3.5 ml-1" />
                  تعديل
                </Button>
                <Button
                  variant={emp.isActive ? 'ghost' : 'outline-gold'}
                  size="sm"
                  onClick={() => toggleStatus(emp)}
                >
                  <Power className="w-3.5 h-3.5" />
                  <span>{emp.isActive ? 'إيقاف' : 'تنشيط'}</span>
                </Button>
              </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Cashier accounts: kept out of the barber cards and out of barber statistics */}
      {db.employees.some(e => e.jobRole === 'CASHIER') && (
        <div className="space-y-2">
          <h3 className="text-sm font-black text-slate-200">حسابات الكاشير</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {staffOf(db).filter(e => e.jobRole === 'CASHIER').map(emp => (
              <div key={emp.id} className={`bg-dark-900 border border-dark-800 rounded-2xl p-4 flex items-center justify-between ${emp.isActive ? '' : 'opacity-60'}`}>
                <div>
                  <div className="font-bold text-slate-100 text-sm">{emp.name}</div>
                  <div className="text-[11px] text-slate-400">كاشير · {emp.isActive ? 'نشط' : 'موقوف'}</div>
                </div>
                <div className="flex gap-2">
                  <Button variant="secondary" size="sm" onClick={() => openEditModal(emp)}>تعديل</Button>
                  <Button variant="ghost" size="sm" onClick={() => toggleStatus(emp)}>{emp.isActive ? 'إيقاف' : 'تنشيط'}</Button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Add / Edit Employee Modal */}
      <Modal
        isOpen={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        title={editingEmp ? `تعديل حساب: ${editingEmp.name}` : 'إضافة موظف حلاق جديد'}
        subtitle="تحديد الاسم ورقم الهاتف ورمز الدخول السريع (PIN)"
      >
        <form onSubmit={handleSaveEmployee} className="space-y-4 text-xs">
          <div>
            <label className="block text-slate-300 font-bold mb-1">اسم الموظف:</label>
            <input
              type="text"
              required
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="مثال: أحمد محمد"
              className="w-full bg-dark-800 border border-dark-700 rounded-xl px-3 py-2 text-slate-100 focus:outline-none focus:border-gold-500/60"
            />
          </div>

          {!editingEmp && (
            <div>
              <label className="block text-slate-300 font-bold mb-1">نوع الحساب:</label>
              <select
                value={jobRole}
                onChange={e => setJobRole(e.target.value as 'BARBER' | 'CASHIER')}
                className="w-full bg-dark-800 border border-dark-700 rounded-xl px-3 py-2 text-slate-100 focus:outline-none focus:border-gold-500/60"
              >
                <option value="BARBER">حلاق</option>
                <option value="CASHIER">كاشير (فواتير وبيع وشراء بضاعة فقط)</option>
              </select>
            </div>
          )}

          <div>
            <label className="block text-slate-300 font-bold mb-1">رقم الهاتف (اختياري):</label>            <input
              type="text"
              value={phone}
              onChange={e => setPhone(e.target.value)}
              placeholder="010XXXXXXXX"
              className="w-full bg-dark-800 border border-dark-700 rounded-xl px-3 py-2 font-mono text-slate-100 focus:outline-none focus:border-gold-500/60"
            />
          </div>

          {(editingEmp?.jobRole || jobRole) !== 'CASHIER' && (
            <div>
              <label className="block text-slate-300 font-bold mb-1">نسبته من شغله % (اختياري — لو فاضية ياخد النسبة العامة):</label>
              <input
                type="number"
                min="0"
                max="100"
                step="any"
                value={commissionPercent}
                onChange={e => setCommissionPercent(e.target.value)}
                placeholder="مثال: 50"
                className="w-full bg-dark-800 border border-dark-700 rounded-xl px-3 py-2 font-mono text-slate-100 focus:outline-none focus:border-gold-500/60"
              />
              <span className="text-[11px] text-slate-400 mt-1 block">
                بتتطبق في تصفية آخر الشهر: نصيبه = شغله × النسبة. لو سيبتها فاضية، ياخد النسبة العامة للموظفين من الإعدادات.
              </span>
            </div>
          )}

          <div>
            <label className="block text-slate-300 font-bold mb-1">
              رمز الدخول السري (PIN من 4 أرقام):
            </label>
            <input
              type="text"
              required
              maxLength={4}
              value={pinCode}
              onChange={e => setPinCode(e.target.value)}
              placeholder="1111"
              className="w-full bg-dark-800 border border-dark-700 rounded-xl px-3 py-2 font-mono text-base font-bold text-gold-300 tracking-widest focus:outline-none focus:border-gold-500/60"
            />
            <span className="text-[11px] text-slate-400 mt-1 block">
              يدخل به الموظف إلى حسابه بسرعة على كمبيوتر الصالون
            </span>
          </div>

          <div className="pt-2 flex justify-end gap-3">
            <Button type="button" variant="secondary" onClick={() => setIsAddModalOpen(false)}>
              إلغاء
            </Button>
            <Button type="submit" variant="gold">
              {editingEmp ? 'حفظ التعديلات' : 'إضافة الموظف فوراً'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
