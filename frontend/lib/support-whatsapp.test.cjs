const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const ts = require('typescript');

function load(file, mocks = {}) {
  const source = fs.readFileSync(file, 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const module = { exports: {} };
  new Function('require', 'module', 'exports', compiled)((name) => mocks[name] ?? require(name), module, module.exports);
  return module.exports;
}

const support = load(path.join(__dirname, 'support-whatsapp.ts'));
const routes = load(path.join(__dirname, 'auth-routes.ts'));
const page = load(path.join(__dirname, '../app/(auth)/forgot-password/page.tsx'), {
  'next/link': ({ href, children, ...props }) => React.createElement('a', { href, ...props }, children),
  'lucide-react': { ChevronLeft: () => null, KeyRound: () => null, MessageCircle: () => null },
  '@/lib/auth-routes': routes,
  '@/lib/support-whatsapp': support,
});

function render() { return renderToStaticMarkup(React.createElement(page.default)); }

test('forgot password uses exact support text and hides chat when the runtime value is empty', () => {
  const previous = process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP;
  delete process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP;
  try {
    const html = render();
    assert.match(html, /To reset your password, please contact LocalKart support\./);
    assert.match(html, /Back to login/);
    assert.match(html, /href="\/login\?intent=customer"/);
    assert.doesNotMatch(html, /Chat on WhatsApp|OTP|wa\.me/i);
  } finally { if (previous === undefined) delete process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP; else process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP = previous; }
});

test('forgot password reads a changed runtime number without a build and never uses a fallback', () => {
  const previous = process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP;
  try {
    process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP = '+91 98765-43210';
    assert.match(render(), /href="https:\/\/wa\.me\/919876543210"/);
    process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP = 'invalid';
    assert.doesNotMatch(render(), /Chat on WhatsApp|wa\.me/i);
    process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP = 'https://wa.me/919876543210';
    assert.match(render(), /href="https:\/\/wa\.me\/919876543210"/);
  } finally { if (previous === undefined) delete process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP; else process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP = previous; }
});

test('forced password redirects preserve safe internal targets without loops', () => {
  assert.equal(routes.buildForcedPasswordUrl({ intent: 'seller', redirect: '/dashboard' }), '/set-password?intent=seller&redirect=%2Fdashboard');
  assert.equal(routes.safeAuthRedirect('//example.test'), undefined);
  assert.equal(routes.safeAuthRedirect('/set-password'), undefined);
  assert.equal(routes.safeAuthRedirect('/orders?tab=active'), '/orders?tab=active');
});
