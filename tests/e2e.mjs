// End-to-end smoke test of the built app (dist) in a real browser.
// Seeds a realistic shop (2 barbers, a cashier, sales across two months, one advance),
// then: admin settles a month, prints the statement, checks the archive, reloads to prove
// it persisted, and finally checks what a cashier and a barber can and cannot see/do.
import { chromium } from 'playwright';
import fs from 'node:fs';

const BASE = process.env.BASE || 'http://localhost:5199/';
const OUT = '/downloads/e2e';
fs.mkdirSync(OUT, { recursive: true });

const pad = (n) => String(n).padStart(2, '0');
const monthKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
const now = new Date();
const THIS = monthKey(now);
const PREV = monthKey(new Date(now.getFullYear(), now.getMonth() - 1, 1));
const at = (key, day) => {
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m - 1, day, 13, 0, 0).toISOString();
};

let seq = 0;
const op = (empId, empName, key, day, amount, service = 'حلاقة') => ({
  id: `op_${++seq}`,
  operationNumber: `OP-${1000 + seq}`,
  invoiceId: `inv_${seq}`,
  employeeId: empId,
  employeeName: empName,
  serviceName: service,
  amount,
  createdAt: at(key, day),
});

const DB = {
  version: 3,
  rev: 7,
  savedAt: new Date().toISOString(),
  settings: { shopName: 'صالون محمد رمضان', shopSubtitle: 'MR BARBERS', phone: '01000000000', currency: 'جنيه', cashierMode: true },
  users: [
    { id: 'usr_admin', username: 'Admin', displayName: 'محمد رمضان (المالك)', role: 'ADMIN', pinCode: 'Mr3770', isActive: true },
    { id: 'usr_ahmed', username: 'ahmed', displayName: 'أحمد محمد', role: 'EMPLOYEE', employeeId: 'emp_ahmed', pinCode: '1111', isActive: true },
    { id: 'usr_cash', username: 'cash', displayName: 'سيد الكاشير', role: 'CASHIER', employeeId: 'emp_cash', pinCode: '2222', isActive: true },
  ],
  employees: [
    { id: 'emp_ahmed', name: 'أحمد محمد', phone: '01011111111', pinCode: '1111', isActive: true, joinDate: '2026-01-01', jobRole: 'BARBER', commissionPercent: 50 },
    { id: 'emp_mostafa', name: 'مصطفى', phone: '01022222222', pinCode: '3333', isActive: true, joinDate: '2026-01-01', jobRole: 'BARBER' },
    { id: 'emp_cash', name: 'سيد الكاشير', pinCode: '2222', isActive: true, joinDate: '2026-01-01', jobRole: 'CASHIER' },
  ],
  services: [
    { id: 'srv_1', name: 'حلاقة', defaultPrice: 100, isActive: true },
    { id: 'srv_2', name: 'دقن', defaultPrice: 50, isActive: true },
  ],
  operations: [
    op('emp_ahmed', 'أحمد محمد', PREV, 3, 100, 'حلاقة'),
    op('emp_ahmed', 'أحمد محمد', PREV, 9, 100, 'حلاقة'),
    op('emp_ahmed', 'أحمد محمد', PREV, 15, 50, 'دقن'),
    op('emp_ahmed', 'أحمد محمد', PREV, 22, 150, 'حلاقة'),
    op('emp_ahmed', 'أحمد محمد', THIS, 2, 100, 'حلاقة'),
    op('emp_mostafa', 'مصطفى', PREV, 4, 100, 'حلاقة'),
  ],
  advances: [
    {
      id: 'adv_1',
      advanceNumber: 'ADV-01',
      employeeId: 'emp_ahmed',
      employeeName: 'أحمد محمد',
      amount: 200,
      reason: 'سلفة شخصية',
      status: 'APPROVED',
      repaidAmount: 0,
      remainingAmount: 200,
      createdAt: at(PREV, 10),
      approvedAt: at(PREV, 10),
      recordedByRole: 'ADMIN',
      recordedByName: 'محمد رمضان (المالك)',
      repaymentHistory: [],
    },
  ],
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
const check = (name, ok, extra = '') => {
  results.push({ name, ok, extra });
  console.log(`${ok ? 'PASS' : 'FAIL'} — ${name}${extra ? ' :: ' + extra : ''}`);
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1500, height: 1050 }, locale: 'ar-EG' });
const page = await ctx.newPage();
const consoleErrors = [];
page.on('console', (m) => {
  if (m.type() === 'error') consoleErrors.push(m.text());
});
page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));
const badRequests = [];
page.on('response', (r) => { if (r.status() >= 400) badRequests.push(r.status() + ' ' + r.url()); });

async function login(username, pin) {
  await page.waitForSelector('text=أو تسجيل الدخول باسم المستخدم يدوياً', { timeout: 15000 });
  await page.getByText('أو تسجيل الدخول باسم المستخدم يدوياً').click();
  await page.locator('input[placeholder="مثال: Admin أو ahmed"]').fill(username);
  await page.locator('input[placeholder="••••"]').fill(pin);
  await page.locator('button[type="submit"]').last().click();
  await page.waitForTimeout(700);
}

async function openSettlement() {
  await page.getByRole('button', { name: /تصفية الموظفين/ }).first().click();
  await page.waitForTimeout(500);
}

const stored = async () => page.evaluate(() => JSON.parse(localStorage.getItem('MR_BARBERS_SIMPLE_DB_V3') || '{}'));

try {
  await page.goto(BASE);
  await page.evaluate((db) => localStorage.setItem('MR_BARBERS_SIMPLE_DB_V3', JSON.stringify(db)), DB);
  await page.reload();

  // ---------- admin ----------
  await login('Admin', 'Mr3770');
  check('admin logged in (dashboard visible)', await page.getByText('لوحة التحكم').first().isVisible());
  await page.screenshot({ path: `${OUT}/01-dashboard.png` });

  await openSettlement();
  check('settlement page opened', await page.getByText('تصفية حساب الموظفين').first().isVisible());

  // pick the barber
  await page.locator('select').first().selectOption({ label: 'أحمد محمد' });
  await page.waitForTimeout(400);
  // أول تصفية: اختار شهر الشهر اللي فات بدل الشهر الحالي
  await page.locator('select').nth(1).selectOption(PREV);
  await page.waitForTimeout(400);
  const cardText = await page.locator('text=/حساب أحمد محمد/').first().textContent();
  check('preview card rendered for the barber', !!cardText, cardText?.slice(0, 40));

  const bodyText = await page.locator('body').innerText();
  check('shows his work total 400', bodyText.includes('٤٠٠') || bodyText.includes('400'));
  check('shows his 50% share 200', bodyText.includes('٢٠٠') || bodyText.includes('200'));
  check('shows the deducted advance 200', bodyText.includes('سلف مخصومة'));
  check('shows the shop share', bodyText.includes('نصيب الصالون'));

  // itemised breakdown
  await page.getByRole('button', { name: /تفاصيل شغله في الشهر/ }).click();
  await page.waitForTimeout(300);
  const lines = await page.locator('table tbody tr').count();
  check('itemised sales list opens with 4 jobs', lines >= 4, `rows=${lines}`);
  await page.screenshot({ path: `${OUT}/02-settlement-form.png`, fullPage: true });

  // settle
  await page.getByRole('button', { name: /^صفّي / }).click();
  await page.waitForTimeout(400);
  const confirmText = await page.locator('body').innerText();
  check('confirmation modal shows the net', confirmText.includes('الصافي المستحق'));
  await page.screenshot({ path: `${OUT}/03-confirm.png` });
  await page.getByRole('button', { name: /أيوه، اقفل الشهر/ }).click();
  await page.waitForTimeout(700);
  const afterSettle = await page.locator('body').innerText();
  check('month closed successfully', afterSettle.includes('اتقفل شهر'));

  const after = await stored();
  check('one settlement stored', (after.settlements || []).length === 1, JSON.stringify((after.settlements || [])[0]?.settlementNumber));
  const s0 = (after.settlements || [])[0] || {};
  check('net payable = 200 (share) - 200 (advance)', s0.netPayable === 0, `net=${s0.netPayable}`);
  check('carry forward 0', s0.carryForward === 0, `carry=${s0.carryForward}`);
  check('itemised sales stored on the record', (s0.salesLines || []).length === 4, `lines=${(s0.salesLines || []).length}`);
  check('audit line written', (after.auditLog || [])[0]?.action === 'SETTLE');

  // statement
  await page.getByRole('button', { name: 'قسيمة الطباعة' }).click();
  await page.waitForTimeout(500);
  const sheet = await page.locator('[data-receipt="settlement-a4"]').first().innerText();
  check('statement lists every job', (sheet.match(/حلاقة|دقن/g) || []).length >= 4);
  check('statement shows the advance line', sheet.includes('ADV-01'));
  await page.screenshot({ path: `${OUT}/04-statement.png` });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);

  // archive
  await page.getByRole('button', { name: /الأرشيف/ }).click();
  await page.waitForTimeout(400);
  const archiveText = await page.locator('body').innerText();
  check('archive shows the closed month', archiveText.includes('SET-0001'));
  check('archive marks it closed', archiveText.includes('مقفولة'));
  await page.screenshot({ path: `${OUT}/05-archive.png`, fullPage: true });

  // second settlement attempt for the same month is impossible from the UI (it moves to the next month)
  await page.getByRole('button', { name: 'تصفية شهر' }).click();
  await page.locator('select').first().selectOption({ label: 'أحمد محمد' });
  await page.waitForTimeout(400);
  const nextMonthText = await page.locator('body').innerText();
  check('after closing, the page moves to the next month only', nextMonthText.includes('آخر شهر مقفول'));
  await page.screenshot({ path: `${OUT}/06-next-month.png` });

  // reload → data persisted
  await page.reload();
  await page.waitForTimeout(800);
  const reloaded = await stored();
  check('settlement survived a reload', (reloaded.settlements || []).length === 1);

  // ---------- cashier ----------
  await login('cash', '2222');
  check('cashier reached the cashier home', await page.getByText('اختصارات سريعة').first().isVisible());
  await openSettlement();
  const cashierBody = await page.locator('body').innerText();
  check('cashier sees the settlement page', cashierBody.includes('تصفية حساب الموظفين'));
  await page.locator('select').first().selectOption({ label: 'مصطفى' });
  await page.waitForTimeout(400);
  const cashierBody2 = await page.locator('body').innerText();
  check('cashier cannot edit the percentage (no admin toggle)', !cashierBody2.includes('تعديل مستحقاته يدوياً'));
  check('cashier sees the percent as read-only', cashierBody2.includes('محددة من الأدمن') || cashierBody2.includes('نسبته من الشغل'));
  check('employee with no percent is blocked for the cashier', cashierBody2.includes('ملوش نسبة') || cashierBody2.includes('كلم الأدمن'));
  await page.screenshot({ path: `${OUT}/07-cashier.png`, fullPage: true });

  // ---------- barber ----------
  await page.reload();
  await page.waitForTimeout(600);
  await login('ahmed', '1111');
  const barberBody = await page.locator('body').innerText();
  check('barber lands on his own home', barberBody.includes('حسابي') || barberBody.includes('تسجيلاتي'));
  check('barber has no settlement menu', !barberBody.includes('تصفية الموظفين'));
  await page.screenshot({ path: `${OUT}/08-barber.png` });

  const realErrors = consoleErrors.filter(e => !/Failed to load resource/.test(e));
  check('no console errors', realErrors.length === 0, realErrors.slice(0, 3).join(' | '));
  const unexpected = badRequests.filter(u => !u.includes('/api/db'));
  check('only the data API is missing in preview mode', unexpected.length === 0, unexpected.slice(0, 3).join(' | '));
} catch (e) {
  check('script ran without throwing', false, e.message);
  await page.screenshot({ path: `${OUT}/99-failure.png`, fullPage: true }).catch(() => {});
} finally {
  await browser.close();
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length) {
    console.log('FAILED: ' + failed.map((f) => f.name).join(', '));
    process.exitCode = 1;
  }
}
