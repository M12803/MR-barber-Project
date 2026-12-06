# Changelog

## Unreleased
- Added inventory: products, sales to customers, purchases for stock, stock adjustments, voiding (admin only).
- Product sales and purchases are included in drawer totals and shown as separate lines in reports and Excel export.
- README and architecture docs now describe what the app actually does.
- Added monthly employee settlement (تصفية): his share of the month's services by his percentage, minus advances and deductions, paid once, with whatever is left carried to the next month. Closed months are archived with their itemised jobs and printed as a statement.
- New "تصفية الموظفين" page in the cashier desk: pick the employee, see the full breakdown and the jobs behind it, settle, then print. Plus a "needs settlement" list and an archive of closed months.
- The paid settlement amount is subtracted from the drawer in the dashboard, the daily records and the Excel export (new "تصفيات_الموظفين" sheet).
- Only the admin can set an employee's percentage, type his earnings by hand, or void a closed month.
- Tests: `npm test` runs the settlement suite (29 cases); `node tests/e2e.mjs` drives the built app in a browser (30 checks).
