# ADR 0002: Monthly employee settlement closes the month and carries the balance

Status: implemented (owner reviewed the flow; two details still open, see below)

## Question
How does a barber get paid at the end of the month, and what happens to his account afterwards?

## Options
1. **Keep one running balance forever.** Every advance and every earning stays open. The cashier reads a total and pays what he thinks is due. Nothing is archived, nothing is provable, and a mistake is invisible a month later.
2. **Close each month, pay the net, carry only what is truly left (chosen).** The month is closed once, paid once, stored with its numbers and its jobs, and the next month starts from whatever was left unpaid (or still owed).

## Decision
Option 2.

- **Earnings.** His share = the month's recorded service sales × his percentage. The percentage is computed by the system from the sales already in the app, and the shop keeps the rest. Advances are deducted from his share, never from the shop's total.
- **Net.** `net = share + carried balance - open advances - deductions`. The cashier may pay less than the net; the rest becomes the next month's opening balance. He can never pay more than the net, and never pays anything while the employee still owes.
- **Advances are deducted once.** Every advance taken into a closed month is stored on that month (`advanceIds`). It is never deducted again, and a cash repayment on it is refused afterwards.
- **Closed months are immutable.** The month stores its own numbers and its own itemised list of jobs, so later edits to old sales, prices or percentages never change a closed month.
- **Months close in order.** The next month to close is always the one after the last closed month, so a late settlement (three or four months) is fine but skipping is not. The first settlement chooses its starting month; earlier sales are not counted and earlier open advances are deducted.
- **Work recorded after an early close** (a month closed before its last day) moves into the next settlement instead of being lost.
- **Corrections.** The admin may void a settlement. Nothing is deleted: it stays in the archive marked voided, the advances it consumed become owed again, and the audit log records who voided it and why. Only the employee's newest month can be voided; older mistakes are corrected in the current month.
- **Money out of the drawer.** The paid amount is subtracted from the drawer totals in the dashboard, the reports and the Excel export, on the day it was paid.
- **Who may do it.** The admin always; the cashier when cashier mode is on. Only the admin sets or changes an employee's percentage, may type the earnings by hand, or may void a closed month.

## Still open with the owner
1. Whether the percentage should stay system-computed (current default) or become a number the cashier types per month. The data model keeps a typed override for the admin, so switching is a small change.
2. Whether a wrong closed month should be reopened or corrected by an adjustment in the current month. Current default: no reopen, void + settle again (admin only).
