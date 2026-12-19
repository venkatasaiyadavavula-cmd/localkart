const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, 'commission-ui.ts'), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const loaded = { exports: {} };
new Function('require', 'module', 'exports', compiled)(require, loaded, loaded.exports);
const { accruedCommissionCardText, outstandingCommissionBanner, commissionPopupForNow, whatsappReminderUrl } = loaded.exports;

const accrued = { orderCount: 3, commissionAmount: 36 };

test('commission accrual card shows the same unbilled Rs 36 / three-order figure', () => {
  assert.equal(accruedCommissionCardText(accrued), 'Pending commission (not billed yet): Rs 36 from 3 delivered orders');
});

test('dashboard banner picks an unpaid bill and its due date and fine', () => {
  const banner = outstandingCommissionBanner([
    { id: 'paid', billDate: '2026-12-11', status: 'paid', commissionAmount: 36 },
    { id: 'unpaid', billDate: '2026-12-18', status: 'pending', commissionAmount: 36, fineAmount: 25, totalDue: 61 },
  ]);
  assert.equal(banner.amount, 61);
  assert.equal(banner.dueDate, '2026-12-18');
  assert.equal(banner.fineAmount, 25);
  assert.equal(outstandingCommissionBanner([{ id: 'paid', billDate: '2026-12-18', status: 'paid', commissionAmount: 36 }]), null);
});

test('fake IST clock selects the pre-bill reminder on Thursday and just before Friday generation', () => {
  const thursday = commissionPopupForNow(new Date('2026-12-17T12:00:00Z'), accrued, []);
  assert.equal(thursday.stage, 'prebill');
  assert.match(thursday.message, /generated at 12 AM Friday.*Rs 36/);
  const beforeFridayJob = commissionPopupForNow(new Date('2026-12-17T18:32:00Z'), accrued, []);
  assert.equal(beforeFridayJob.stage, 'prebill');
});

test('fake IST clock selects bill-ready and overdue popup stages with exact English copy', () => {
  const ready = commissionPopupForNow(new Date('2026-12-18T04:30:00Z'), accrued, [
    { id: 'friday-bill', billDate: '2026-12-18', status: 'pending', commissionAmount: 36, fineAmount: 0 },
  ]);
  assert.equal(ready.stage, 'bill-ready');
  assert.equal(ready.message, 'Pay before midnight tonight to avoid the Rs 25/day fine.');

  const overdue = commissionPopupForNow(new Date('2026-12-19T02:00:00Z'), accrued, [
    { id: 'friday-bill', billDate: '2026-12-18', status: 'overdue', commissionAmount: 36, fineAmount: 25, daysOverdue: 1 },
  ]);
  assert.equal(overdue.stage, 'overdue');
  assert.equal(overdue.message, 'Your bill is 1 day overdue. Fine so far: Rs 25.');
});

test('WhatsApp reminder is a prefilled wa.me link and does not send a provider request', () => {
  const url = new URL(whatsappReminderUrl({
    sellerName: 'A Seller', sellerPhone: '9000000001', shopName: 'Shop', weekLabel: '11 Dec – 17 Dec', amount: 61, fineAmount: 25,
  }));
  assert.equal(url.hostname, 'wa.me');
  assert.equal(url.pathname, '/919000000001');
  assert.match(url.searchParams.get('text'), /LocalKart commission bill/);
  assert.match(url.searchParams.get('text'), /Fine so far: Rs 25/);
});
