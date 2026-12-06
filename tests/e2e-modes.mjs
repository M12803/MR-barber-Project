// Checks the settlement page is reachable in BOTH modes:
//  - employee mode (cashierMode false, the shop's default): admin sees it under الإدارة
//  - cashier mode (cashierMode true): admin sees it under الكاشير, and a cashier sees it too
import { chromium } from 'playwright';
import fs from 'node:fs';

const BASE = process.env.BASE || 'http://localhost:5199/';
const OUT = '/downloads/e2e';
fs.mkdirSync(OUT, { recursive: true });

const pad = (n) => String(n).padStart(2, '0');
const now = new Date();
const THIS = `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
const at = (key, day) => {
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m - 1, day, 13, 0, 0).toISOString();
};

const base = {
  version: 3,
  rev: 3,
  savedAt: new Date().toISOString(),
  users: [
    { id: 'usr_admin', username: 'Admin', displayName: 'محمد رمضان (المالك)', role: 'ADMIN', pinCode: 'Mr3770', isActive: true },
    { id: 'usr_cash', username: 'cash', displayName: 'سيد الكاشير', role: 'CASHIER', employeeId: 'emp_cash', pinCode: '2222', isActive: true },
  ],
  employees: [
    { id: 'emp_ahmed', name: 'أحمد محمد', pinCode: '1111', isActive: true, joinDate: '2026-01-01', jobRole: 'BARBER', commissionPercent: 50 },
    { id: 'emp_cash', name: 'سيد الكاشير', pinCode: '2222', isActive: true, joinDate: '2026-01-01', jobRole: 'CASHIER' },
  ],
  services: [{ id: 'srv_1', name: 'حلاقة', defaultPrice: 100, isActive: true }],
  operations: [
    { id: 'op_1', operationNumber: 'OP-1', employeeId: 'emp_ahmed', employeeName: 'أحمد محمد', serviceName: 'حلاقة', amount: 100, createdAt: at(THIS, 2) },
    { id: 'op_2', operationNumber: 'OP-2', employeeId: 'emp_ahmed', employeeName: 'أحمد محمد', serviceName: 'حلاقة', amount: 300, createdAt: at(THIS, 3) },
  ],
  advances: [],
  shiftLogs: [],
  expenses: [],
  products: [],
  stockMovements: [],
  invoices: [],
  settlements: [],
  trash: [],
  auditLog: [],
};

const results = [];
const check = (n, ok, extra = '') => {
  results.push({ n, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'} — ${n}${extra ? ' :: ' + extra : ''}`);
};

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, locale: 'ar-EG' });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));

async function seed(db) {
  await page.goto(BASE);
  await page.evaluate((d) => localStorage.setItem('MR_BARBERS_SIMPLE_DB_V3', JSON.stringify(d)), db);
  await page.reload();
  await page.waitForTimeout(500);
}

async function login(u, p) {
  await page.getByText('أو تسجيل الدخول باسم المستخدم يدوياً').click();
  await page.locator('input[placeholder="مثال: Admin أو ahmed"]').fill(u);
  await page.locator('input[placeholder="••••"]').fill(p);
  await page.locator('button[type="submit"]').last().click();
  await page.waitForTimeout(700);
}

try {
  // ---------- employee mode (cashierMode false) ----------
  await seed({ ...base, settings: { shopName: 'صالون محمد رمضان', shopSubtitle: 'MR BARBERS', phone: '01000000000', currency: 'جنيه', cashierMode: false } });
  await login('Admin', 'Mr3770');
  const sidebar1 = await page.locator('aside').innerText();
  check('employee mode: admin sees تصفية الموظفين in the menu', sidebar1.includes('تصفية الموظفين'));
  // وضع الموظفين مالوش قسم كاشير منفصل (فاتورة جديدة موجودة ضمن الإدارة بشكل مقصود)
  check('employee mode: no cashier desk section', !sidebar1.includes('مصروفات الدرج'));
  await page.getByRole('button', { name: /تصفية الموظفين/ }).first().click();
  await page.waitForTimeout(600);
  const body1 = await page.locator('body').innerText();
  check('employee mode: settlement page opens', body1.includes('تصفية حساب الموظفين'));
  await page.locator('select').first().selectOption({ label: 'أحمد محمد' });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/10-employee-mode-settlement.png`, fullPage: true });
  await page.getByRole('button', { name: /^صفّي / }).click();
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: /أيوه، اقفل الشهر/ }).click();
  await page.waitForTimeout(700);
  const stored1 = await page.evaluate(() => JSON.parse(localStorage.getItem('MR_BARBERS_SIMPLE_DB_V3') || '{}'));
  check('employee mode: admin can settle (net = 200 of 400 at 50%)', stored1.settlements?.[0]?.netPayable === 200, `net=${stored1.settlements?.[0]?.netPayable}`);

  // ---------- cashier mode ----------
  await seed({ ...base, settings: { shopName: 'صالون محمد رمضان', shopSubtitle: 'MR BARBERS', phone: '01000000000', currency: 'جنيه', cashierMode: true } });
  await login('Admin', 'Mr3770');
  const sidebar2 = await page.locator('aside').innerText();
  check('cashier mode: admin sees it once (no duplicate)', (sidebar2.match(/تصفية الموظفين/g) || []).length === 1);
  await page.reload();
  await page.waitForTimeout(500);
  await login('cash', '2222');
  const sidebar3 = await page.locator('aside').innerText();
  check('cashier mode: cashier sees تصفية الموظفين', sidebar3.includes('تصفية الموظفين'));
  check('no page errors', errors.length === 0, errors.slice(0, 2).join(' | '));
} catch (e) {
  check('script completed', false, e.message);
  await page.screenshot({ path: `${OUT}/98-failure.png`, fullPage: true }).catch(() => {});
} finally {
  await browser.close();
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length) process.exitCode = 1;
}
