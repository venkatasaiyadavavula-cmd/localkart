const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, 'address-format.ts'), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const loaded = { exports: {} };
new Function('require', 'module', 'exports', compiled)(require, loaded, loaded.exports);
const { formatSavedAddress } = loaded.exports;

test('saved-address display removes legacy repeated locality and pincode components', () => {
  assert.equal(
    formatSavedAddress('12 Main Road, Kadapa, Andhra Pradesh, 516001, Kadapa, Andhra Pradesh, 516001, Kadapa, 516001'),
    '12 Main Road, Kadapa, Andhra Pradesh, 516001',
  );
});
