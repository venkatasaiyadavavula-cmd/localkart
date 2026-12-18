const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, 'geocode.ts'), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const loaded = { exports: {} };
new Function('require', 'module', 'exports', compiled)(require, loaded, loaded.exports);
const { getLocationDisplayLabel } = loaded.exports;

test('prefers reverse-geocoded area or city over raw coordinates', () => {
  assert.equal(getLocationDisplayLabel({ address: 'Kadapa, Andhra Pradesh, India', latitude: 14.49, longitude: 78.84 }), 'Kadapa, Andhra Pradesh');
  assert.equal(getLocationDisplayLabel({ city: 'Kadapa', state: 'Andhra Pradesh', latitude: 14.49, longitude: 78.84 }), 'Kadapa, Andhra Pradesh');
});

test('uses coordinates only when no geocoded label is available', () => {
  assert.equal(getLocationDisplayLabel({ latitude: 14.49, longitude: 78.84 }), '14.49°, 78.84°');
});
