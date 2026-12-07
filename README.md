# MR Barbers

A point-of-sale and shop management app for a single barber shop (Mohamed Ramadan Salon). It runs in the browser on one shop laptop, works without internet, and is fully in Arabic (right-to-left).

It is built for the owner (admin), a cashier, and the barbers. It records haircuts and product sales on invoices, tracks stock, advances and drawer expenses, and shows the cash that should be in the drawer at any moment.

Stack: React, TypeScript, Vite. Data lives in one JSON file on the laptop, written by a small local server script (no account, no subscription, no internet).

![Cashier home](docs/screenshots/02-cashier-home.png)

## Contents

- [Features](#features)
- [Roles and permissions](#roles-and-permissions)
- [Employee mode and cashier mode](#employee-mode-and-cashier-mode)
- [Screenshots](#screenshots)
- [Architecture](#architecture)
- [Download and update](#download-and-update)
- [Run on a Windows laptop](#run-on-a-windows-laptop)
- [Desktop icon on Windows](#desktop-icon-on-windows)
- [Demo logins](#demo-logins)
- [Data, backup and export](#data-and-backup)
- [Project structure](#project-structure)
- [Operations guide in Arabic (docs/دليل-التشغيل.md)](docs/%D8%AF%D9%84%D9%8A%D9%84-%D8%A7%D9%84%D8%AA%D8%B4%D8%BA%D9%8A%D9%84.md): step-by-step for the shop owner

## Features

### Cashier pages

| Page | What it does |
| --- | --- |
| Home | Today's figures (sales, invoices, drawer cash, expenses), shortcuts, latest invoices, stock alerts. |
| New invoice (فاتورة جديدة) | Services only. Pick services, assign an employee to each line, record the invoice. |
| Product sale (بيع منتجات) | Products only. Sold-out products show "نفد المخزون" and cannot be sold. |
| Invoices (الفواتير) | Invoice history with search, employee filter and date filter. Reprint receipts, process product returns. |
| Advances (السلف) | Advances to employees, partial repayment, and history. |
| Drawer expenses (مصروفات الدرج) | Expenses paid from the drawer, with an optional photo of the receipt. |
| Inventory (المخزون) | Products, quantities, stock movements and adjustments. |
| Purchases (المشتريات) | Buy products into stock. Cash leaves the drawer. |

The admin also gets an "الإدارة" group: dashboard, employees, operations, services and prices, reports, safety and backup, settings.

### Invoice screen

- Catalog and search on the right, items table in the middle, totals panel on the left.
- Each line has its own employee.
- Payment is cash only.
- Only the admin can change prices. The cashier sells at list price.
- The stock service refuses to sell more than what is in stock.

![New invoice](docs/screenshots/03-new-invoice.png)

### Receipts: 80mm and A4

After an invoice is recorded the app shows two documents: the customer receipt and a detailed employee copy. Each has an 80mm / A4 toggle and a print button. Printing uses the browser print dialog, so you can also choose "Save as PDF" there. The same receipts can be reprinted from invoice history.

![Receipts 80mm](docs/screenshots/04-receipts-80mm.png)
![Receipts A4](docs/screenshots/05-receipts-a4.png)

### Product sale

![Product sale](docs/screenshots/06-product-sale.png)

### Invoice history and product returns

- Search, employee filter, date filter.
- The invoice details window shows the receipts and a "المنتجات والمرتجعات" section.
- Product returns are allowed for the admin and the cashier. Partial returns work. Each return is linked to its sale and invoice.
- A return puts the quantity back in stock and takes the cash out of the drawer at the sale price. The invoice then shows the return and the net after returns.
- Services can never be returned.
- A sale that has a return on it cannot be voided.
- Barbers cannot process returns, and the cashier cannot in employee mode.

![Invoice history](docs/screenshots/07-invoice-history.png)
![Invoice after a return](docs/screenshots/08-invoice-after-return.png)

### Advances

Advances to employees with partial repayment and a history of each advance. In cashier mode the cashier records them.

![Advances](docs/screenshots/09-advances.png)

### Drawer expenses

![Drawer expenses](docs/screenshots/10-drawer-expenses.png)

### Inventory and purchases

![Inventory](docs/screenshots/11-inventory.png)
![Purchases](docs/screenshots/12-purchases.png)

Every stock change is a stock movement (sale, purchase, return, adjustment), so quantities can always be traced.

### Admin: edit a service line

In Operations, the admin can correct a recorded service line (name, price, employee). A reason is required, the change is written to the audit log, and the invoice snapshot follows the correction.

![Edit service line](docs/screenshots/13-admin-edit-service-line.png)

### Other admin features

- Dashboard and per-employee performance.
- Employees page (create users, set job role, PIN).
- Optional employee profile for the admin (Employees page, off by default). When on, the admin appears in the employee pickers on the invoice screen and product sales like a barber, and the revenue counts on that profile. The invoice still records him as the cashier. When off, he appears in no employee picker or employee report.
- Services and prices.
- Reports for a period, with Excel export.
- Monthly employee settlement (تصفية الموظفين): close a month, pay the barber his share minus advances, carry the balance to the next month, and print the statement.
- Soft delete with a trash bin, and an audit log.
- Safety and backup: automatic rolling snapshots, manual backup and restore.

![Admin in cashier mode](docs/screenshots/17-admin-cashier-mode.png)

## Roles and permissions

| Action | Admin | Cashier | Barber |
| --- | --- | --- | --- |
| Record service invoices | Yes | Yes (cashier mode) | No |
| Sell products | Yes | Yes (cashier mode) | Own name only (employee mode) |
| Buy existing products into stock | Yes | Yes (cashier mode) | Yes (employee mode) |
| Add a new product | Yes | No | No |
| Change prices | Yes | No | No |
| Product returns | Yes | Yes (cashier mode) | No |
| Return a service | Never | Never | Never |
| Edit a recorded service line | Yes | No | No |
| Void and restore movements | Yes | No | No |
| Change mode, manage employees, reports, backup | Yes | No | No |

The interface hides what a role cannot do, and the service layer enforces the same rules (`src/lib/permissions.ts`, `src/services/modeGuard.ts`).

## Employee mode and cashier mode

The admin switches the mode in Settings.

![Settings, modes](docs/screenshots/14-settings-modes.png)

**Employee mode (وضع الموظفين).** Each barber logs in to his own account and sees "حسابي وتسجيلاتي", product sale and product purchase. A barber's product sale is in his own name, at list price. It goes into the drawer, it is not credited to his service revenue, and it creates no service operation. He can buy existing products. A new product is admin only.

![Employee mode login](docs/screenshots/15-login-employee-mode.png)
![Employee mode product sale](docs/screenshots/16-employee-mode-product-sale.png)

**Cashier mode (وضع الكاشير).** The cashier records everything. Barbers cannot record. The login screen shows only the admin and the cashier.

![Cashier mode login](docs/screenshots/01-login-cashier-mode.png)

In both modes the admin can sell and buy products.

## Screenshots

All screenshots in this file come from the app running with demo data and are stored in `docs/screenshots/`.

## Architecture

![Architecture](docs/architecture.png)

- **Screens** (`src/features`) call services only.
- **Guards** check role and mode before every action.
- **Services** (`src/services`): `invoiceService`, `productService`, `operationService`, `serviceService`, `advanceService`, `expenseService`, `reportService`, `cashierStats`, `trashService`, `adminService`, `backupService`, `modeGuard`.
- **Storage** (`src/lib/db/storage.ts`): the data file on the machine (`%LOCALAPPDATA%\MRBarbers\mr-barbers-db.json`, served by `scripts\server.ps1`). The browser's localStorage is a crash journal, and IndexedDB keeps rolling snapshots.

### How invoices, stock and the drawer connect

- Recording an invoice (`checkoutInvoice`) writes the service operations, the product SALE stock movements and the invoice snapshot in one write.
- Purchases write PURCHASE movements. Returns write RETURN movements linked to the sale.
- Advances and expenses are their own records.
- The drawer is not stored as a running total. It is computed on read:

```
drawer = service revenue
       - advances paid out
       + advance repayments
       - expenses
       + product sales (SALE minus RETURN)
       - purchases
```

This is computed in `reportService.getDashboardSummary`, `getPeriodReport`, `getDailyFinancialRecords` and in `cashierStats.todayFigures`, so every screen shows the same number.

## Download and update

**Download**

- With git: `git clone https://github.com/M12803/MR-barber-Project.git`
- Or as a ZIP: on the GitHub page press Code, then Download ZIP, and extract it.

The prebuilt app (`dist/`) is committed on purpose, so the shop laptop does not need Node.js.

**Update**

- With git: open a terminal in the project folder and run `git pull`. Then start the app again.
- With a ZIP: download the new ZIP and extract it over a new folder. Browser data is not in the folder, so it is kept as long as you open the app at the same address in the same browser (see [Data](#data-and-backup)). Take a backup first.

If you changed the source code, rebuild before running (see the developer path below).

## Run on a Windows laptop

### Path 1: no installation (prebuilt `dist/`)

Needs: Windows with PowerShell (included in Windows) and Microsoft Edge or Google Chrome. No admin rights, no Node.js.

1. Download or clone the project (see above), then extract the ZIP (right-click, Extract All) into a fixed folder such as `C:\MR-Barbers`. Do not run anything from inside the ZIP.
2. Double-click `START.bat` (or `تشغيل_الصالون.bat`, the same thing). The ASCII name still works if a ZIP extractor mangles the Arabic file names.
3. `scripts\launch.ps1` checks port 5173:
   - Free: it starts the server from `scripts\server.ps1` on 5173.
   - Held by this same app serving this same folder: it does not start a second copy; it just opens the window on that address.
   - Held by an older server of this app (a copy started before the latest build): it stops that old server and starts a fresh one on 5173, so the address and the saved data stay the same and you never see an old build.
   - Held by another program: it serves on the next free port (5174, 5175, ... up to 5182) and says so. The data file is not tied to the address, so nothing is lost.
4. The server runs hidden on `127.0.0.1` over a plain socket, not `HttpListener`, so it needs no administrator rights and no `netsh urlacl` reservation. The launcher prints, in its own window, the address it opened and the folder it is serving, and that window stays about 8 seconds so you can read it. The app opens in its own window (Edge app mode; if Edge is missing it tries Chrome, then the default browser).
5. To stop the app, double-click `scripts\stop-server.bat`. Closing the browser window alone does not stop the server, and that is fine: the next launch reuses it.
6. If it does not start, run `scripts\diagnose.bat`. It writes `diagnostics.txt` in the project folder (folders, ports, a server self-test, the last log lines). Send that file.

Every path is resolved from the script's own folder, so the app works from any working directory and from any folder it was copied to.

### Path 2: developer path

Needs: Node.js 20 or 22 LTS (Vite 6 accepts 18, 20 or 22; 18 is out of support), and internet for the first install (the `xlsx` package is fetched from cdn.sheetjs.com).

```
npm install
npm run dev      # development server on http://localhost:5173
npm run build    # type-check and build into dist/
```

`scripts\start-windows.bat` does the same for the dev server: it runs `npm install` if `node_modules` is missing, then `npm run dev`.

`npm run dev` and `npm run preview` have no data API, so they keep the data in the browser only. The data file is written only when the app is served by `scripts\server.ps1` (START.bat, تشغيل_الصالون.bat, or the shortcut).

After `npm run build`, commit the new `dist/` if you want the no-install path to get the change.

## Desktop icon on Windows

The app is meant to be used as a desktop app: its own window, no tabs, no address bar, and the salon logo as the icon.

1. Open the project folder, then the `scripts` folder.
2. Double-click `create-shortcut.bat` (or `انشاء_اختصار_سطح_المكتب.bat`, the same thing).
3. A shortcut named "صالون محمد رمضان" appears on the Desktop with the salon logo (`dist\brand\logo.ico`, generated from the app's own logo). It uses the Desktop folder Windows reports, so a OneDrive-redirected Desktop works too.
4. Double-click it. Nothing installs and no black window appears: the shortcut runs `scripts\launch.ps1` hidden, the launcher waits until the app answers, then opens `http://localhost:5173` in Edge app mode (`msedge --app=...`). If Edge is missing it uses Chrome app mode, then the default browser.
5. If Windows refuses to create the `.lnk`, the script writes `صالون محمد رمضان.bat` to the Desktop instead, which opens the same app.
6. If the shortcut does nothing, run `scripts\diagnose.bat` and send `diagnostics.txt`.

To remove it, double-click `scripts\مسح_اختصار_سطح_المكتب.bat`. That deletes the shortcut only; the data file is not touched.

If you move the project folder, run the shortcut script again so the shortcut points at the new location.

### Install it from the browser (PWA)

The app also ships a web manifest (`public/manifest.webmanifest`, icons in `public/brand/`), so it can be installed as a standalone app without the shortcut:

1. Open the app, then the browser menu.
2. In Edge choose **Apps** then **Install this site as an app**. In Chrome choose **Cast, save and share** then **Install page as app**.
3. Name it "صالون محمد رمضان" and confirm. It then opens in its own window from the Start menu.

To uninstall it, open `edge://apps` (or `chrome://apps`), right-click the app and choose **Uninstall**.

The service worker (`public/sw.js`) is network-first for every request, so a new build after a pull always wins; an old bundle is never pinned.

Note: these Windows and browser steps were taken from the scripts and the manifest in this repository. They were not run on a Windows machine when this README was written.

## Demo logins

The seeded data includes these accounts. Login is by clicking the account card and entering the PIN.

| Account | PIN |
| --- | --- |
| Admin (the owner) | `Mr3770` |
| Barbers: ahmed, mahmoud, mohamed, ali | `1111`, `2222`, `3333`, `4444` |

The cashier account is not seeded. The admin creates it on the employees page with the job role "كاشير". Change all PINs before real use.

## Data and backup

- Data lives in one file on the machine, written by `scripts\server.ps1`: `%LOCALAPPDATA%\MRBarbers\mr-barbers-db.json`. It is not tied to a browser or to an address, so clearing the browser or opening the app on another port does not lose anything.
- Every save is written to a temporary file, flushed to disk and swapped in with an atomic replace, so a crash, a killed process or a power cut leaves either the previous file or the new one, never half a file. The previous version is kept as `mr-barbers-db.bak`.
- A copy per day is kept in `%LOCALAPPDATA%\MRBarbers\backups\` (newest 30). The launcher writes its log to `%LOCALAPPDATA%\MRBarbers\launcher.log`.
- Moving an existing installation: follow the cutover checklist in the guide (section 24, Arabic): export a backup from the old version first, open the new shortcut, import the file if the screen looks empty, then restart Windows and check again.
- The browser keeps a copy only as a crash journal: if the app dies before a write reaches the file, the next start pushes the newer copy to the file.
- Backup and restore are in Settings. Rolling snapshots are kept automatically (IndexedDB).
- Excel export is in the reports page and the dashboard.
- The browser copy is only a crash journal: clearing the browser's site data does not touch the data file. Deleting the data file does, so keep the downloaded backups.

## Project structure

```
src/
  features/    screens: auth, cashier, dashboard, employee-home, employees,
               inventory, operations, pricing, reports, safety, settings
  services/    business rules (see Architecture)
  lib/         permissions, storage, seeded demo data
  types/       shared types
dist/          prebuilt app (committed so Node.js is not needed to run it)
scripts/       Windows launcher and shortcut scripts
docs/          architecture.png and screenshots/
```

## Other documents

`CHANGELOG.md` is in the repo root. Documents in `docs/` other than the images, and the Arabic guide in the root, were written for an earlier version and may not match the current app.
