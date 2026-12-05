import React, { useEffect, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { backupService, SnapshotMeta, snapshotStatus } from '../../services/backupService';
import { dbStorage } from '../../lib/db/storage';
import { trashService } from '../../services/trashService';
import { productService } from '../../services/productService';
import { formatDateTime } from '../../lib/utils';
import { Button } from '../../components/ui/Button';
import { ShieldCheck, RotateCcw, Download, Archive } from 'lucide-react';

const kindLabel: Record<string, string> = { operation: 'عملية', advance: 'سلفة', expense: 'مصروف', service: 'خدمة', product: 'منتج' };
const reasonLabel: Record<string, string> = { auto: 'تلقائية', 'pre-reset': 'قبل تصفير', 'pre-restore': 'قبل استعادة', manual: 'يدوية' };

/** Admin-only: restore deleted items, automatic backups, off-device copy, and the audit trail. */
export const SafetyView: React.FC = () => {
  const { db, currentUser, refreshDb } = useApp();
  const [snaps, setSnaps] = useState<SnapshotMeta[]>([]);
  const [msg, setMsg] = useState('');
  // The data file on this machine (written by scripts\server.ps1)
  const [disk, setDisk] = useState<{ dataFile: string; savedAt: string; backups: string[]; rev: number; hasData: boolean } | null>(null);

  const load = () => backupService.list().then(setSnaps).catch(() => setSnaps([]));
  const loadDisk = () =>
    fetch('/api/health', { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(d => setDisk(d))
      .catch(() => setDisk(null));
  useEffect(() => {
    load();
    loadDisk();
    const t = setInterval(() => {
      load();
      loadDisk();
    }, 5000);
    return () => clearInterval(t);
  }, []);

  if (currentUser?.role !== 'ADMIN') return null;

  const run = (fn: () => void) => {
    try {
      fn();
      setMsg('تم.');
    } catch (e) {
      setMsg((e as Error).message);
    }
    refreshDb();
  };

  const restoreSnap = async (s: SnapshotMeta) => {
    if (!window.confirm(`استعادة النسخة المحفوظة في ${formatDateTime(s.at)}؟ تنبيه: كل شيء يرجع كما كان وقت النسخة، ويشمل الموظفين والحسابات ورموز الدخول (PIN) ووضع الكاشير. سيتم حفظ الوضع الحالي أولاً كنسخة قبل الاستعادة.`)) return;
    const r = await backupService.restore(currentUser, s.id);
    setMsg(r.message);
    refreshDb();
    load();
  };

  const voidedMoves = (db.stockMovements || []).filter(m => m.isVoided);
  const card = 'bg-dark-900 border border-dark-800 rounded-3xl p-5 space-y-3';
  const needCopy = backupService.needsFileCopy();

  return (
    <div className="flex-1 p-6 space-y-6 overflow-y-auto bg-dark-950 text-xs text-slate-300">
      <div>
        <h2 className="text-xl font-black text-slate-100 flex items-center gap-2 font-display">
          <ShieldCheck className="w-5 h-5 text-gold-400" />
          <span>الأمان والنسخ الاحتياطي</span>
        </h2>
        <p className="text-slate-400 mt-1">لا يُحذف أي شيء نهائياً. كل حذف ينتقل إلى السلة ويمكن استرجاعه. يتم حفظ نسخ تلقائية بعد كل تغيير.</p>
        <p className={`font-bold mt-2 ${snapshotStatus.ok && snaps.length > 0 ? 'text-emerald-400' : 'text-red-400'}`}>
          حالة النسخ التلقائية: {snapshotStatus.ok ? (snaps.length > 0 ? `تعمل (${snaps.length} نسخة محفوظة)` : 'لم تُحفظ نسخة بعد') : snapshotStatus.error}
        </p>
        <p className={`font-bold ${dbStorage.saveFailed ? 'text-red-400' : 'text-emerald-400'}`}>
          حفظ البيانات على الجهاز: {dbStorage.saveFailed ? dbStorage.saveError : 'يعمل'}
        </p>
        {disk ? (
          <div className="mt-2 space-y-1">
            <p>
              ملف البيانات: <b dir="ltr">{disk.dataFile}</b>
            </p>
            <p>
              آخر حفظ في الملف: <b>{disk.savedAt ? formatDateTime(disk.savedAt) : 'لم يتم بعد'}</b> (إصدار {disk.rev})
            </p>
            <p>
              نسخة تلقائية كل يوم: <b>{disk.backups.length} نسخة</b> في فولدر <b dir="ltr">backups</b> جوه فولدر البيانات
            </p>
          </div>
        ) : (
          <p className="text-slate-500">ملف البيانات على الجهاز: مش متاح (التطبيق مفتوح من غير سيرفر البيانات).</p>
        )}
        {msg && <p className="text-gold-300 font-bold mt-2">{msg}</p>}
      </div>

      <section className={card}>
        <h3 className="font-black text-slate-100">النسخ الاحتياطية</h3>
        <p className="text-slate-400">
          تُحفظ تلقائياً على هذا الجهاز بعد كل تغيير (آخر 40 نسخة، ونسخة لكل يوم لآخر 14 يوماً). هي محفوظة بعيداً عن بيانات البرنامج الأساسية، فتبقى لو تلفت البيانات الأساسية.
          <b className="text-amber-300"> لكنها على نفس الجهاز: لو مُسح بيانات المتصفح أو تعطل الجهاز تضيع معها. لذلك حمّل نسخة ملف وخزّنها خارج الجهاز (فلاشة أو إيميل أو درايف).</b>
        </p>
        <p>
          آخر ملف تم تحميله: <b>{backupService.lastDownloadAt() ? formatDateTime(backupService.lastDownloadAt()!) : 'لم يتم بعد'}</b>
          {needCopy && <span className="text-amber-300 font-bold"> (مطلوب تحميل نسخة جديدة)</span>}
        </p>
        <div className="flex gap-2 flex-wrap">
          <Button size="sm" variant="gold" onClick={() => { run(() => backupService.downloadFile(currentUser)); }}>
            <Download className="w-4 h-4 ml-1" />
            <span>تحميل نسخة ملف الآن</span>
          </Button>
          <Button size="sm" variant="outline-gold" onClick={async () => { await backupService.manualSnapshot(currentUser); setMsg('تم حفظ نسخة الآن'); load(); }}>
            <Archive className="w-4 h-4 ml-1" />
            <span>حفظ نسخة على الجهاز الآن</span>
          </Button>
        </div>
        <div className="space-y-1 max-h-64 overflow-y-auto">
          {snaps.length === 0 && <p className="text-slate-500">لا توجد نسخ بعد.</p>}
          {snaps.map(s => (
            <div key={s.id} className="flex items-center justify-between bg-dark-850 rounded-xl px-3 py-2">
              <span>{formatDateTime(s.at)} <span className="text-slate-500">({reasonLabel[s.reason]}، {Math.round(s.size / 1024)} ك.ب)</span></span>
              <Button size="sm" variant="ghost" onClick={() => restoreSnap(s)}>
                <RotateCcw className="w-4 h-4 ml-1" />
                <span>استعادة</span>
              </Button>
            </div>
          ))}
        </div>
      </section>

      <section className={card}>
        <h3 className="font-black text-slate-100">سلة المحذوفات ({db.trash.length + voidedMoves.length})</h3>
        {db.trash.length + voidedMoves.length === 0 && <p className="text-slate-500">لا توجد عناصر محذوفة.</p>}
        {db.trash.map(t => (
          <div key={t.id} className="flex items-center justify-between bg-dark-850 rounded-xl px-3 py-2">
            <span>
              <b>{kindLabel[t.kind]}</b>: {t.label} <span className="text-slate-500">(حذفه {t.voidedByName}، {formatDateTime(t.voidedAt)})</span>
            </span>
            <Button size="sm" variant="ghost" onClick={() => run(() => trashService.restore(currentUser, t.id))}>
              <RotateCcw className="w-4 h-4 ml-1" />
              <span>استرجاع</span>
            </Button>
          </div>
        ))}
        {voidedMoves.map(m => (
          <div key={m.id} className="flex items-center justify-between bg-dark-850 rounded-xl px-3 py-2">
            <span>
              <b>حركة مخزن</b>: {m.movementNumber} {m.productName} × {m.quantity} <span className="text-slate-500">(ملغاة {m.voidedAt ? formatDateTime(m.voidedAt) : ''})</span>
            </span>
            <Button size="sm" variant="ghost" onClick={() => run(() => productService.restoreMovement(currentUser, m.id))}>
              <RotateCcw className="w-4 h-4 ml-1" />
              <span>استرجاع</span>
            </Button>
          </div>
        ))}
      </section>

      <section className={card}>
        <h3 className="font-black text-slate-100">سجل المراجعة (من فعل ماذا ومتى)</h3>
        <div className="space-y-1 max-h-72 overflow-y-auto">
          {db.auditLog.length === 0 && <p className="text-slate-500">لا توجد أحداث.</p>}
          {db.auditLog.map(a => (
            <div key={a.id} className="bg-dark-850 rounded-xl px-3 py-2 flex justify-between gap-3">
              <span>{a.action === 'VOID' || a.action === 'VOID_STOCK' ? 'حذف' : a.action === 'RETURN_PRODUCT' ? 'مرتجع منتج' : a.action === 'RESTORE' || a.action === 'RESTORE_STOCK' ? 'استرجاع' : 'استعادة نسخة'} - {a.label}</span>
              <span className="text-slate-500 whitespace-nowrap">{a.byName}، {formatDateTime(a.at)}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
