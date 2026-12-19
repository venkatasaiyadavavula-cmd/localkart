const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const ts = require('typescript');
const source = fs.readFileSync(path.join(__dirname, 'suspension-ui.ts'), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const mod = { exports: {} };
new Function('require', 'module', 'exports', compiled)(require, mod, mod.exports);

test('fake IST clock computes 4, 3, 2, and 1 days before the start of late day five', () => {
  const { daysUntilCommissionSuspension } = mod.exports;
  const due = '2026-12-18';
  assert.equal(daysUntilCommissionSuspension(due, new Date('2026-12-19T00:00:00+05:30')), 4);
  assert.equal(daysUntilCommissionSuspension(due, new Date('2026-12-20T12:00:00+05:30')), 3);
  assert.equal(daysUntilCommissionSuspension(due, new Date('2026-12-21T12:00:00+05:30')), 2);
  assert.equal(daysUntilCommissionSuspension(due, new Date('2026-12-22T12:00:00+05:30')), 1);
  assert.equal(daysUntilCommissionSuspension(due, new Date('2026-12-23T00:00:00+05:30')), null);
});

test('pre-suspension warning is staged once per distinct remaining-day count per session', () => {
  const { preSuspensionWarningKey } = mod.exports;
  assert.equal(preSuspensionWarningKey(3), 'commission-suspension-warning:3');
  assert.notEqual(preSuspensionWarningKey(3), preSuspensionWarningKey(2));
});
