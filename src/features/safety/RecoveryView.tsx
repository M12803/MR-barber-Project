import React, { useState } from 'react';
import { dbStorage } from '../../lib/db/storage';
import { Button } from '../../components/ui/Button';

/**
 * Shown when the saved data on this device is unreadable AND no automatic snapshot could be restored.
 * Nothing is saved or overwritten until a choice is made here. The unreadable text is always kept.
 */
export const RecoveryView: React.FC<{ message: string; onResolved: () => void }> = ({ message, onResolved }) => {
  const [msg, setMsg] = useState(message);
  const raw = dbStorage.getQuarantinedRaw();

  const tryRaw = () => {
    if (!raw) return setMsg('لا توجد نسخة محفوظة من البيانات التالفة.');
    const r = dbStorage.restoreBackup(raw, 'SYSTEM');
    setMsg(r.message);
    if (r.success) onResolved();
  };
  const fromFile = (f?: File | null) => {
    if (!f) return;
    const rd = new FileReader();
    rd.onload = () => {
      const r = dbStorage.restoreBackup(String(rd.result || ''), 'SYSTEM');
      setMsg(r.message);
      if (r.success) onResolved();
    };
    rd.readAsText(f);
  };
  const fresh = () => {
    if (!window.confirm('هل أنت متأكد؟ سيبدأ التطبيق ببيانات جديدة فارغة. النص التالف يبقى محفوظاً على الجهاز ولا يُحذف، ويمكن استعادته لاحقاً بمساعدة فنية.')) return;
    dbStorage.startFreshAfterCorruption('SYSTEM');
    onResolved();
  };

  return (
    <div className="min-h-screen bg-dark-950 flex items-center justify-center p-6" dir="rtl">
      <div className="max-w-xl w-full bg-dark-900 border border-red-500/40 rounded-3xl p-6 space-y-4 text-sm text-slate-200">
        <h2 className="text-lg font-black text-red-300">بيانات الجهاز تالفة ولم تُحفظ أي تغييرات</h2>
        <p className="text-slate-400 text-xs">لم يتم مسح أي شيء. اختر طريقة الاستعادة. لا يتم الحفظ على الجهاز قبل أن تختار.</p>
        {msg && <p className="text-amber-300 text-xs font-bold">{msg}</p>}
        <div className="space-y-2">
          <Button variant="gold" onClick={tryRaw} disabled={!raw}>محاولة استعادة النسخة المحفوظة من البيانات التالفة</Button>
          <div>
            <label className="block text-xs text-slate-300 font-bold mb-1">أو استعادة من ملف نسخة احتياطية محمّل سابقاً:</label>
            <input type="file" accept="application/json,.json" onChange={e => fromFile(e.target.files?.[0])} className="text-xs" />
          </div>
          <Button variant="ghost" onClick={fresh}>البدء ببيانات جديدة فارغة (آخر خيار)</Button>
        </div>
      </div>
    </div>
  );
};
