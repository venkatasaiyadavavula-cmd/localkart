const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, 'order-tracking.ts'), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const icon = () => ({});
const fakeRequire = (name) => {
  if (name === 'lucide-react') return { CheckCircle2: icon, Package: icon, ShieldCheck: icon, Truck: icon };
  if (name === '@/lib/order-seller-reasons') return { sellerRejectionMessage: () => 'Seller rejected your order.' };
  throw new Error(`Unexpected import ${name}`);
};
const loaded = { exports: {} };
new Function('require', 'module', 'exports', compiled)(fakeRequire, loaded, loaded.exports);
const { TRACKING_STEPS, getTrackingStepIndex } = loaded.exports;

test('customer timeline groups the existing statuses into five clear English steps', () => {
  assert.deepEqual(TRACKING_STEPS.map((step) => step.label), [
    'Order placed', 'Accepted', 'Preparing', 'Out for delivery', 'Delivered',
  ]);
  for (const [status, index] of [
    ['pending_otp', 0], ['waiting_for_seller', 0], ['confirmed', 1],
    ['processing', 2], ['ready_for_pickup', 2], ['out_for_delivery', 3], ['delivered', 4],
    ['rejected', -1], ['cancelled', -1],
  ]) assert.equal(getTrackingStepIndex(status), index);
});
