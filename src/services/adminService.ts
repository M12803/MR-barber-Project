import { dbStorage } from '../lib/db/storage';
import { Employee, User } from '../types';
import { generateId } from '../lib/utils';
import { requireAdmin } from '../lib/permissions';
import { writeAudit } from './trashService';
import { ownerProfileOn } from '../lib/staff';

type Actor = (Pick<User, 'role'> & Partial<Pick<User, 'id' | 'displayName'>>) | null | undefined;
const who = (a: Actor) => ({ role: 'ADMIN' as const, id: a?.id, displayName: a?.displayName });

/** Shop settings, logins, PINs and staff accounts: admin only, enforced here and written to the audit log. */
export const adminService = {
  saveShopInfo(actor: Actor, info: { shopName: string; shopSubtitle: string; phone: string }): void {
    requireAdmin(actor);
    if (!info.shopName.trim()) throw new Error('اسم الصالون مطلوب');
    dbStorage.updateDb(d => {
      d.settings.shopName = info.shopName.trim();
      d.settings.shopSubtitle = info.shopSubtitle.trim();
      d.settings.phone = info.phone.trim();
      writeAudit(d, who(actor), 'SETTINGS', 'تعديل بيانات الصالون');
    });
  },

  /** The shop-wide percent every barber without his own gets. Admin only; null clears it. */
  setStaffCommissionPercent(actor: Actor, percent: number | null): void {
    requireAdmin(actor);
    if (percent !== null) {
      const p = Number(percent);
      if (!Number.isFinite(p) || p < 0 || p > 100) throw new Error('النسبة لازم تكون بين 0 و 100');
    }
    dbStorage.updateDb(d => {
      if (percent === null) delete d.settings.staffCommissionPercent;
      else d.settings.staffCommissionPercent = Number(percent);
      writeAudit(d, who(actor), 'SETTINGS', percent === null ? 'مسح نسبة الموظفين العامة' : `نسبة الموظفين العامة ${percent}%`);
    });
  },

  /** Switch between the old direct mode (false) and cashier mode (true). Nothing is deleted; the data and reports stay the same. */
  setCashierMode(actor: Actor, on: boolean): void {
    requireAdmin(actor);
    if ((dbStorage.getDb().settings.cashierMode === true) === on) return;
    dbStorage.updateDb(d => {
      d.settings.cashierMode = on;
      writeAudit(d, who(actor), 'SETTINGS', on ? 'تفعيل وضع الكاشير (الكاشير يسجل، تسجيل الحلاقين مغلق)' : 'التحويل إلى وضع الموظفين (الحلاقون يسجلون بأنفسهم، الكاشير مغلق)');
    });
  },

  /**
   * Give the admin an optional employee profile of his own (off by default). On: he appears in the employee pickers like a barber
   * and service revenue counts on that profile; the invoice still records him as the cashier. Off: nothing is deleted, the profile is
   * just hidden everywhere. The profile has no login (he signs in as the admin) and no PIN.
   */
  setAdminEmployeeProfile(actor: Actor, on: boolean): void {
    requireAdmin(actor);
    if (ownerProfileOn(dbStorage.getDb()) === on) return;
    dbStorage.updateDb(d => {
      if (on && !d.employees.some(e => e.isOwner)) {
        const admin = d.users.find(u => u.id === (actor as any)?.id && u.role === 'ADMIN') || d.users.find(u => u.role === 'ADMIN');
        d.employees.push({
          id: generateId('emp'),
          name: admin?.displayName || 'الأدمن',
          pinCode: '',
          isActive: true,
          joinDate: new Date().toISOString().slice(0, 10),
          jobRole: 'BARBER',
          isOwner: true,
        });
      }
      d.settings.adminAsEmployee = on;
      writeAudit(d, who(actor), 'SETTINGS', on ? 'تفعيل ملف موظف للأدمن (يظهر في قوائم الموظفين)' : 'إيقاف ملف الموظف للأدمن (يختفي من قوائم الموظفين)');
    });
  },

  saveAdminCredentials(actor: Actor, username: string, password: string): void {
    requireAdmin(actor);
    if (!username.trim()) throw new Error('اسم المستخدم مطلوب');
    if (password.trim().length < 4) throw new Error('كلمة المرور يجب أن تكون 4 أحرف على الأقل');
    const aid = (actor as any)?.id;
    if (dbStorage.getDb().users.some(u => u.id !== aid && u.role !== 'ADMIN' && u.pinCode === password.trim())) throw new Error('هذا الرمز مستخدم لدى موظف آخر');
    dbStorage.updateDb(d => {
      const a = d.users.find(u => u.id === (actor as any)?.id && u.role === 'ADMIN') || d.users.find(u => u.role === 'ADMIN');
      if (!a) throw new Error('حساب الأدمن غير موجود');
      a.username = username.trim();
      a.pinCode = password.trim();
      writeAudit(d, who(actor), 'USER', 'تغيير اسم/كلمة مرور الأدمن');
    });
  },

  /** Create (no id) or edit a staff member and their login. */
  saveEmployee(actor: Actor, input: { id?: string; name: string; phone: string; pinCode: string; jobRole: 'BARBER' | 'CASHIER'; commissionPercent?: number | null }): void {
    requireAdmin(actor);
    if (!input.name.trim()) throw new Error('يرجى إدخال اسم الموظف');
    if (input.commissionPercent !== undefined && input.commissionPercent !== null) {
      const p = Number(input.commissionPercent);
      if (!Number.isFinite(p) || p < 0 || p > 100) throw new Error('نسبة الموظف لازم تكون بين 0 و 100');
    }
    const pin = input.pinCode.trim() || '1111';
    const sameAs = (u: User) => u.pinCode === pin && !(input.id && u.employeeId === input.id);
    if (dbStorage.getDb().users.some(sameAs)) throw new Error('رمز الدخول (PIN) مستخدم لدى شخص آخر، اختر رمزاً مختلفاً');
    if (input.id) {
      if (!dbStorage.getDb().employees.some(e => e.id === input.id)) throw new Error('الموظف غير موجود');
      dbStorage.updateDb(d => {
        const emp = d.employees.find(x => x.id === input.id)!;
        emp.name = input.name.trim();
        emp.phone = input.phone.trim();
        emp.pinCode = pin;
        if (input.commissionPercent !== undefined) {
          emp.commissionPercent = input.commissionPercent === null ? undefined : Number(input.commissionPercent);
        }
        const u = d.users.find(x => x.employeeId === input.id);
        if (u) {
          u.displayName = input.name.trim();
          u.pinCode = pin;
        }
        writeAudit(d, who(actor), 'USER', `تعديل حساب ${emp.name}`);
      });
      return;
    }
    const empId = generateId('emp');
    const emp: Employee = {
      id: empId,
      name: input.name.trim(),
      phone: input.phone.trim(),
      pinCode: pin,
      isActive: true,
      joinDate: new Date().toISOString().slice(0, 10),
      jobRole: input.jobRole,
      commissionPercent: input.commissionPercent === null || input.commissionPercent === undefined ? undefined : Number(input.commissionPercent),
    };
    dbStorage.updateDb(d => {
      let n = d.employees.length + 1;
      while (d.users.some(u => u.username === `emp_${n}`)) n++;
      d.employees.push(emp);
      d.users.push({
        id: generateId('usr'),
        username: `emp_${n}`,
        displayName: emp.name,
        role: input.jobRole === 'CASHIER' ? 'CASHIER' : 'EMPLOYEE',
        employeeId: empId,
        pinCode: pin,
        isActive: true,
      });
      writeAudit(d, who(actor), 'USER', `إضافة حساب ${emp.name} (${input.jobRole === 'CASHIER' ? 'كاشير' : 'حلاق'})`);
    });
  },

  toggleEmployee(actor: Actor, employeeId: string): void {
    requireAdmin(actor);
    if (!dbStorage.getDb().employees.some(e => e.id === employeeId)) throw new Error('الموظف غير موجود');
    dbStorage.updateDb(d => {
      const e = d.employees.find(x => x.id === employeeId)!;
      e.isActive = !e.isActive;
      const u = d.users.find(x => x.employeeId === employeeId);
      if (u) u.isActive = e.isActive;
      writeAudit(d, who(actor), 'USER', `${e.isActive ? 'تفعيل' : 'إيقاف'} حساب ${e.name}`);
    });
  },
};
