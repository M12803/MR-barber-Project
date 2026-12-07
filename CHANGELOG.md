# Changelog

## Windows launcher fix (December 7, 2026)

The app never started from a freshly extracted ZIP on Windows. The launcher compared the folder
path it had built (`...\scripts\..\dist`) with the path the server reports (`...\dist`) as raw
text, so its "is this my own server?" check never matched and every launch ended in
"the server could not start". Fixed, and the whole Windows path was hardened:

- Paths are normalised before comparing, and every path is resolved from the script's own folder,
  never from the current directory, so the app starts from any folder and any working directory.
- The local server listens with a plain TCP socket on `127.0.0.1` instead of
  `System.Net.HttpListener`. HttpListener goes through HTTP.sys and a normal (non-administrator)
  Windows account can be refused with "Access is denied" unless a `netsh urlacl` reservation was
  added first. A plain socket needs neither admin rights nor a reservation.
- A failed start now shows the real reason and the log path instead of a generic message; the
  server writes `server-out.log` and `server-err.log` next to the data file.
- ASCII entry points that survive a ZIP extractor mangling Arabic file names: `START.bat`,
  `scripts\start-app.bat`, `scripts\create-shortcut.bat`, `scripts\remove-shortcut.bat`,
  `scripts\diagnose.bat`.
- Shortcut creation falls back to a `.bat` on the Desktop when Windows refuses the `.lnk`, and
  uses the Desktop folder Windows reports, so a OneDrive-redirected Desktop works.
- New `scripts\diagnose.bat` writes `diagnostics.txt` (folders, ports, a server self-test, the
  last log lines) for support.
- New `tests/server-api.ps1` drives the real endpoints (16 checks) without a browser.
- All PowerShell files are UTF-8 with BOM and CRLF, so PowerShell 5.1 reads the Arabic strings
  correctly.
- README and the Arabic guide updated: START.bat first, the demo-data reset step, and the data
  file described as a file on the machine instead of "per browser address".

## Unreleased
- Added inventory: products, sales to customers, purchases for stock, stock adjustments, voiding (admin only).
- Product sales and purchases are included in drawer totals and shown as separate lines in reports and Excel export.
- README and architecture docs now describe what the app actually does.
- Added monthly employee settlement (تصفية): his share of the month's services by his percentage, minus advances and deductions, paid once, with whatever is left carried to the next month. Closed months are archived with their itemised jobs and printed as a statement.
- New "تصفية الموظفين" page in the cashier desk: pick the employee, see the full breakdown and the jobs behind it, settle, then print. Plus a "needs settlement" list and an archive of closed months.
- The paid settlement amount is subtracted from the drawer in the dashboard, the daily records and the Excel export (new "تصفيات_الموظفين" sheet).
- Only the admin can set an employee's percentage, type his earnings by hand, or void a closed month.
- Tests: `npm test` runs the settlement suite (29 cases); `node tests/e2e.mjs` drives the built app in a browser (30 checks).
