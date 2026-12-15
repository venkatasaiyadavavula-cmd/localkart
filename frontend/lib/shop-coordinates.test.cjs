const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const ts = require('typescript');
const source = fs.readFileSync(path.join(__dirname, 'shop-coordinates.ts'), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const moduleUnderTest = { exports: {} };
new Function('require', 'module', 'exports', compiled)(require, moduleUnderTest, moduleUnderTest.exports);
const { toShopCoordinate, toShopLocation } = moduleUnderTest.exports;

test('Postgres decimal coordinate strings become numbers before sending a shop update', () => {
  assert.deepEqual(toShopLocation('14.4673000', '78.8242000'), { lat: 14.4673, lng: 78.8242 });
  assert.equal(toShopCoordinate('0.0000000', 'latitude'), 0);
});

test('missing and out-of-range coordinates are not sent as fallback zeros', () => {
  assert.equal(toShopCoordinate(null, 'latitude'), undefined);
  assert.equal(toShopCoordinate('', 'longitude'), undefined);
  assert.equal(toShopCoordinate('91', 'latitude'), undefined);
  assert.equal(toShopLocation(undefined, 0), undefined);
});
