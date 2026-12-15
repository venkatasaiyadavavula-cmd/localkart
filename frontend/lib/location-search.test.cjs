const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const ts = require('typescript');
const source = fs.readFileSync(path.join(__dirname, 'location-search.ts'), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const moduleUnderTest = { exports: {} };
new Function('require', 'module', 'exports', compiled)(require, moduleUnderTest, moduleUnderTest.exports);
const { buildLocationSearchQuery, locationSearchError } = moduleUnderTest.exports;

test('seller pin search uses the entered city and does not duplicate it', () => {
  assert.equal(buildLocationSearchQuery('Dwaraka Nagar', 'Visakhapatnam', 'Andhra Pradesh'), 'Dwaraka Nagar, Visakhapatnam, Andhra Pradesh');
  assert.equal(buildLocationSearchQuery('Visakhapatnam', 'Visakhapatnam', 'Andhra Pradesh'), 'Visakhapatnam, Andhra Pradesh');
  assert.equal(buildLocationSearchQuery('Hyderabad, Telangana', 'Kadapa', 'Andhra Pradesh'), 'Hyderabad, Telangana');
});

test('search errors preserve actionable manual fallback', () => {
  assert.match(locationSearchError(429), /busy.*tap a point/i);
  assert.match(locationSearchError(503), /unavailable.*tap a point/i);
});
