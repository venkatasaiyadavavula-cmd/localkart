const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const ts = require('typescript');

function load(relative, mocks = {}) {
  const file = path.join(__dirname, '..', relative);
  const source = fs.readFileSync(file, 'utf8');
  const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const module = { exports: {} };
  new Function('require', 'module', 'exports', output)((name) => mocks[name] ?? require(name), module, module.exports);
  return module.exports;
}

const adminValidation = load('lib/suspension-admin.ts');
const payment = load('lib/commission-payment.ts');
const { getSupportWhatsAppUrl } = load('lib/support-whatsapp.ts');
const supportButton = load('components/support-whatsapp-button.tsx', {
  'lucide-react': { MessageCircle: () => null },
  '@/lib/support-whatsapp': { getSupportWhatsAppUrl },
});
const neutral = (name) => ({ [name]: ({ children, ...props }) => React.createElement('div', props, children) })[name];
const sellerSuspended = load('components/seller/seller-suspended-screen.tsx', {
  'lucide-react': { AlertTriangle: () => null },
  'next/link': ({ href, children }) => React.createElement('a', { href }, children),
  '@/components/ui/button': { Button: ({ children }) => React.createElement('button', null, children) },
  '@/components/ui/card': { Card: neutral('Card'), CardContent: neutral('CardContent'), CardHeader: neutral('CardHeader'), CardTitle: neutral('CardTitle') },
  '@/components/seller/seller-support-contact': { SellerSupportContact: () => null },
});
const suspensionDialog = load('components/admin/shop-suspension-dialog.tsx', {
  '@/components/ui/button': { Button: ({ children }) => React.createElement('button', null, children) },
  '@/components/ui/textarea': { Textarea: (props) => React.createElement('textarea', props) },
  '@/components/ui/dialog': Object.fromEntries(['Dialog', 'DialogContent', 'DialogDescription', 'DialogFooter', 'DialogHeader', 'DialogTitle'].map((name) => [name, ({ children }) => React.createElement('div', null, children)])),
  '@/lib/suspension-admin': adminValidation,
});
const commissionSuspended = load('components/seller/commission-suspended-screen.tsx', {
  'next/navigation': { useRouter: () => ({ replace() {}, refresh() {} }) },
  '@tanstack/react-query': { useQuery: () => ({ data: { bills: [{ id: 'b1', billDate: '2026-12-20', weekStartDate: '2026-12-14', weekLabel: 'Dec 14–20', commissionAmount: 100, fineAmount: 25, videoUploadFees: 0, adCampaignFees: 0, totalDue: 125, daysOverdue: 5, status: 'overdue' }] } }), useQueryClient: () => ({ invalidateQueries: async () => {} }) },
  '@/lib/api/client': { apiClient: { post: async () => ({}) } },
  '@/lib/utils': { formatPrice: (v) => `₹${v}`, formatDate: (v) => String(v), unwrapApiData: (v) => v },
  sonner: { toast: { success() {} } },
  '@/components/ui/button': { Button: ({ children, onClick }) => React.createElement('button', { onClick }, children) },
  '@/components/support-whatsapp-button': { SupportWhatsAppButton: () => null },
  '@/lib/commission-payment': payment,
});

const render = (Component, props) => renderToStaticMarkup(React.createElement(Component, props));

test('ADMIN suspension screen shows admin reason and note without any payment action', () => {
  const html = render(sellerSuspended.SellerSuspendedScreen, { shopName: 'Corner Store', reason: 'admin', note: 'Please update your documents.' });
  assert.match(html, /suspended by LocalKart administration/i);
  assert.match(html, /Please update your documents\./);
  assert.doesNotMatch(html, /Pay now/i);
});

test('COMMISSION_OVERDUE screen shows bill window, amount, fine, due date, steps, and Pay now', () => {
  const html = render(commissionSuspended.CommissionSuspendedScreen, { shopName: 'Corner Store' });
  assert.match(html, /Total due \(overdue bills and fines\)/);
  assert.match(html, /Dec 14–20/);
  assert.match(html, /Amount ₹100/);
  assert.match(html, /Fine so far ₹25/);
  assert.match(html, /Due 2026-12-20/);
  assert.match(html, /Pay now/);
  assert.match(html, /Once all overdue bills and fines are paid/);
});

test('suspension dialog reason validation rejects missing reason and unpaid reason with no balance', () => {
  assert.deepEqual(adminValidation.manualSuspensionValidation('', 100), { valid: false, message: 'Choose a suspension reason.' });
  assert.match(adminValidation.manualSuspensionValidation('commission_overdue', 0).message, /nothing to pay.*Other \(admin must reopen\)/);
  assert.equal(adminValidation.manualSuspensionValidation('admin', 0).valid, true);
  assert.equal(adminValidation.manualSuspensionValidation('commission_overdue', 10).valid, true);
});

test('admin suspension dialog offers the required reason choices and an optional short note', () => {
  const html = render(suspensionDialog.ShopSuspensionDialog, { open: true, onOpenChange() {}, shopName: 'Corner Store', onConfirm: async () => {} });
  assert.match(html, /Unpaid commission \(seller can pay to reopen\)/);
  assert.match(html, /Other \(admin must reopen\)/);
  assert.match(html, /Optional note for the seller/);
  assert.match(html, /maxLength="240"/);
});

test('payment callback posts Razorpay verification fields to the existing commission verify route', async () => {
  const calls = [];
  await payment.verifyCommissionPayment({ post: async (...args) => calls.push(args) }, 'bill-9', {
    razorpay_payment_id: 'pay_mock', razorpay_order_id: 'order_mock', razorpay_signature: 'signature_mock',
  });
  assert.deepEqual(calls, [['/commission/verify/bill-9', { razorpayPaymentId: 'pay_mock', razorpayOrderId: 'order_mock', razorpaySignature: 'signature_mock' }]]);
});

test('support WhatsApp button URL is omitted for empty configuration and normalized when configured', () => {
  assert.equal(getSupportWhatsAppUrl(''), null);
  assert.equal(getSupportWhatsAppUrl(' +91 98765-43210 '), 'https://wa.me/919876543210');
  const previous = process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP;
  try {
    delete process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP;
    assert.equal(render(supportButton.SupportWhatsAppButton, {}), '');
    process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP = '+91 98765-43210';
    assert.match(render(supportButton.SupportWhatsAppButton, {}), /href="https:\/\/wa\.me\/919876543210"/);
  } finally { if (previous === undefined) delete process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP; else process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP = previous; }
});
