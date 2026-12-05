import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { ServiceType } from '../../types';
import { serviceService } from '../../services/serviceService';
import { Button } from '../../components/ui/Button';
import { Tag, Plus, Trash2, Eye, EyeOff } from 'lucide-react';
import { staffOf } from '../../lib/staff';

const inputCls =
  'bg-dark-850 border border-dark-750 rounded-xl px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-gold-500/60';

/** Admin-only: manage services, prices and optional per-employee prices. */
export const PricingView: React.FC = () => {
  const { db, currentUser, refreshDb } = useApp();
  const [newName, setNewName] = useState('');
  const [newPrice, setNewPrice] = useState('');
  const [openOverrides, setOpenOverrides] = useState<string | null>(null);

  if (currentUser?.role !== 'ADMIN') return null; // editing controls never render without admin login

  const employees = staffOf(db).filter(e => e.isActive && e.jobRole !== 'CASHIER');

  const run = (fn: () => void) => {
    try {
      fn();
    } catch (err) {
      alert((err as Error).message);
    }
    refreshDb();
  };

  const addService = (e: React.FormEvent) => {
    e.preventDefault();
    const price = Number(newPrice);
    if (!newName.trim() || newPrice.trim() === '' || !Number.isFinite(price) || price < 0) {
      alert('اكتب اسم الخدمة وسعراً صحيحاً');
      return;
    }
    run(() => serviceService.add(currentUser, newName, price));
    setNewName('');
    setNewPrice('');
  };

  const deleteService = (s: ServiceType) => {
    if (!window.confirm(`حذف الخدمة (${s.name})؟ العمليات السابقة لن تتأثر.`)) return;
    run(() => serviceService.remove(currentUser, s.id));
  };

  return (
    <div className="flex-1 p-6 space-y-6 overflow-y-auto bg-dark-950">
      <div>
        <h2 className="text-xl font-black text-slate-100 flex items-center gap-2 font-display">
          <Tag className="w-5 h-5 text-gold-400" />
          <span>الخدمات والأسعار</span>
        </h2>
        <p className="text-xs text-slate-400 mt-1">
          الأدمن فقط يضيف الخدمات ويعدل الاسم والسعر في أي وقت. الكاشير يأخذ السعر من هنا تلقائياً. السعر الخاص بالموظف اختياري.
        </p>
      </div>

      <form onSubmit={addService} className="bg-dark-900 border border-dark-800 rounded-3xl p-4 flex flex-wrap gap-3 items-end">
        <div className="flex-1 min-w-[180px]">
          <label className="block text-xs text-slate-300 font-bold mb-1">اسم الخدمة</label>
          <input className={inputCls + ' w-full'} value={newName} onChange={e => setNewName(e.target.value)} placeholder="مثال: حلاقة + دقن" />
        </div>
        <div className="w-32">
          <label className="block text-xs text-slate-300 font-bold mb-1">السعر</label>
          <input type="number" min="0" step="any" className={inputCls + ' w-full'} value={newPrice} onChange={e => setNewPrice(e.target.value)} />
        </div>
        <Button type="submit" variant="gold" size="sm">
          <Plus className="w-4 h-4 ml-1" />
          <span>إضافة</span>
        </Button>
      </form>

      <div className="space-y-3">
        {db.services.map(s => {
          const hidden = s.isActive === false;
          const overrides = s.employeePrices || {};
          const overrideCount = Object.keys(overrides).length;
          return (
            <div key={s.id} className={`bg-dark-900 border rounded-3xl p-4 ${hidden ? 'border-dark-800 opacity-60' : 'border-gold-500/20'}`}>
              <div className="flex flex-wrap items-center gap-3">
                <input
                  className={inputCls + ' flex-1 min-w-[160px] font-bold text-sm'}
                  defaultValue={s.name}
                  key={s.id + s.name}
                  onBlur={e => {
                    const v = e.target.value.trim();
                    if (v && v !== s.name) run(() => serviceService.update(currentUser, s.id, { name: v }));
                  }}
                />
                <input
                  type="number"
                  min="0"
                  className={inputCls + ' w-28 font-mono text-sm'}
                  defaultValue={s.defaultPrice}
                  key={s.id + '-p-' + s.defaultPrice}
                  onBlur={e => {
                    const n = Number(e.target.value);
                    if (e.target.value.trim() !== '' && Number.isFinite(n) && n >= 0 && n !== s.defaultPrice) {
                      run(() => serviceService.update(currentUser, s.id, { defaultPrice: n }));
                    }
                  }}
                />
                <Button variant="ghost" size="sm" onClick={() => setOpenOverrides(openOverrides === s.id ? null : s.id)}>
                  أسعار الموظفين{overrideCount ? ` (${overrideCount})` : ''}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => run(() => serviceService.update(currentUser, s.id, { isActive: hidden }))}
                  title={hidden ? 'تفعيل الخدمة' : 'إيقاف الخدمة'}
                >
                  {hidden ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </Button>
                <Button variant="danger" size="sm" onClick={() => deleteService(s)}>
                  <Trash2 className="w-4 h-4" />
                </Button>
              </div>
              {openOverrides === s.id && (
                <div className="mt-3 pt-3 border-t border-dark-800 grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {employees.length === 0 && <p className="text-xs text-slate-500">لا يوجد موظفون.</p>}
                  {employees.map(emp => (
                    <label key={emp.id} className="flex items-center justify-between gap-3 text-xs text-slate-300 bg-dark-850 rounded-xl px-3 py-2">
                      <span>{emp.name}</span>
                      <input
                        type="number"
                        min="0"
                        placeholder={`${s.defaultPrice} (الأساسي)`}
                        className={inputCls + ' w-36 font-mono'}
                        defaultValue={overrides[emp.id] ?? ''}
                        onBlur={e => {
                          const v = e.target.value.trim();
                          run(() => serviceService.setEmployeePrice(currentUser, s.id, emp.id, v === '' ? null : Number(v)));
                        }}
                      />
                    </label>
                  ))}
                  <p className="sm:col-span-2 text-[11px] text-slate-500">اترك الخانة فارغة ليستخدم الموظف السعر الأساسي.</p>
                </div>
              )}
            </div>
          );
        })}
        {db.services.length === 0 && <p className="text-xs text-slate-500">لا توجد خدمات بعد.</p>}
      </div>
    </div>
  );
};
