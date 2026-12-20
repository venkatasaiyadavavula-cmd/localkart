const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const ts = require('typescript');

function loadTypeScript(file) {
  const source = fs.readFileSync(file, 'utf8');
  const output = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const loaded = { exports: {} };
  new Function('module', 'exports', output)(loaded, loaded.exports);
  return loaded.exports;
}

const routes = loadTypeScript(path.join(__dirname, 'auth-routes.ts'));
const sourceRoot = path.join(__dirname, '../app/(auth)');

test('registration chooser is used only when intent is absent and preserves legacy customer/seller URLs', () => {
  assert.equal(routes.getRegisterMode(new URLSearchParams()), 'chooser');
  assert.equal(routes.getRegisterMode(new URLSearchParams('intent=customer')), 'customer');
  assert.equal(routes.getRegisterMode(new URLSearchParams('intent=seller')), 'seller');
  assert.equal(routes.getRegisterMode(new URLSearchParams('intent=other')), 'customer');
  assert.equal(routes.buildRegisterUrl({ intent: 'customer' }), '/register?intent=customer');
  assert.equal(routes.buildRegisterUrl({ intent: 'seller', redirect: '/seller-onboarding' }), '/register?intent=seller&redirect=%2Fseller-onboarding');
  assert.equal(routes.buildLoginUrl({ intent: 'seller', redirect: '/dashboard' }), '/login?intent=seller&redirect=%2Fdashboard');
});

test('chooser cards carry explicit intent URLs and required customer-facing labels', () => {
  const source = fs.readFileSync(path.join(sourceRoot, 'register/page.tsx'), 'utf8');
  for (const copy of [
    'How do you want to use LocalKart?',
    'Shop from local stores near you',
    'Sell your products to customers nearby',
    'Continue as Customer',
    'Continue as Seller',
    'Already have an account?',
    'Own a shop? Register as a seller',
    'Want to shop? Register as a customer',
    "Use your shop&apos;s phone number. One phone number can have only one account.",
    'This number is registered as a customer account. Enter your password to turn it into a seller account.',
    'After this, this number works as a seller account. To shop as a customer you will need a different number.',
  ]) assert.ok(source.includes(copy), `Missing signup copy: ${copy}`);
  assert.ok(source.includes("buildRegisterUrl({ intent: 'customer'"));
  assert.ok(source.includes("buildRegisterUrl({ intent: 'seller'"));
});

test('header, footer, and mobile auth links route into the intended signup flows', () => {
  const header = fs.readFileSync(path.join(__dirname, '../components/layout/header.tsx'), 'utf8');
  const mobile = fs.readFileSync(path.join(__dirname, '../components/layout/mobile-header.tsx'), 'utf8');
  const footer = fs.readFileSync(path.join(__dirname, '../components/layout/footer.tsx'), 'utf8');
  assert.ok(header.includes("buildRegisterUrl({ intent: 'seller', redirect: SELLER_ONBOARDING_PATH })"));
  assert.ok(header.includes('<Link href="/register">'));
  assert.ok(mobile.includes('href="/register"'));
  assert.ok(mobile.includes("buildRegisterUrl({ intent: 'seller', redirect: SELLER_ONBOARDING_PATH })"));
  assert.ok(footer.includes("buildRegisterUrl({ intent: 'seller', redirect: SELLER_ONBOARDING_PATH })"));
});

test('registration inputs declare distinct autofill purposes so phone autofill cannot target email', () => {
  const source = fs.readFileSync(path.join(sourceRoot, 'register/page.tsx'), 'utf8');
  assert.match(source, /id="name" type="text" autoComplete="name"/);
  assert.match(source, /id="phone" type="tel" inputMode="numeric" autoComplete="tel"/);
  assert.match(source, /id="email" type="email" inputMode="email" autoComplete="email"/);
  assert.match(source, /id="password"\s+autoComplete="new-password"/);
  assert.match(source, /id="confirmPassword"\s+autoComplete="new-password"/);
  assert.doesNotMatch(source, /id="email"[^>]*autoComplete="tel"/);
});

test('login phone and password use telephone and current-password autofill fields', () => {
  const source = fs.readFileSync(path.join(sourceRoot, 'login/page.tsx'), 'utf8');
  assert.match(source, /id="phone" type="tel" inputMode="numeric" autoComplete="tel"/);
  assert.match(source, /id="password"\s+autoComplete="current-password"/);
});
