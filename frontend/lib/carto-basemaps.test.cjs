const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, 'carto-basemaps.ts'), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const tile = 'https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png';

function load(key) {
  const warnings = [];
  const exports = {};
  vm.runInNewContext(compiled, {
    exports,
    module: { exports },
    require,
    process: { env: { NEXT_PUBLIC_CARTO_BASEMAPS_KEY: key } },
    console: { warn: (...args) => warnings.push(args) },
  });
  return { ...exports, warnings };
}

test('adds and URL-encodes the build-time key to every tile request', () => {
  const { getCartoTileUrl, warnings } = load('fixture key/+');
  assert.equal(getCartoTileUrl(), `${tile}?key=fixture%20key%2F%2B`);
  assert.equal(getCartoTileUrl(), `${tile}?key=fixture%20key%2F%2B`);
  assert.notEqual(getCartoTileUrl(), load(undefined).getCartoTileUrl());
  assert.deepEqual(warnings, []);
});

test('keeps the original URL without a key and warns only once across calls', () => {
  for (const key of [undefined, '', '   ']) {
    const { getCartoTileUrl, warnings } = load(key);
    assert.equal(getCartoTileUrl(), tile);
    assert.equal(getCartoTileUrl(), tile);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0][0], /NEXT_PUBLIC_CARTO_BASEMAPS_KEY.*watermark/);
  }
});

test('shares the warning across separately loaded map modules', () => {
  const warnings = [];
  const context = vm.createContext({ process: { env: {} }, console: { warn: (...args) => warnings.push(args) } });
  for (let index = 0; index < 2; index++) {
    const exports = {};
    vm.runInContext(`(function(exports, module) { ${compiled}\n })(exports, module);`, Object.assign(context, { exports, module: { exports } }));
    assert.equal(exports.getCartoTileUrl(), tile);
  }
  assert.equal(warnings.length, 1);
});

test('supports existing style queries and never duplicates the key', () => {
  const { getCartoTileUrl } = load('fixture');
  assert.equal(getCartoTileUrl('https://basemaps.cartocdn.com/styles/voyager.json?language=en#map'), 'https://basemaps.cartocdn.com/styles/voyager.json?language=en&key=fixture#map');
  assert.equal(getCartoTileUrl('https://basemaps.cartocdn.com/styles/voyager.json?key=old&language=en'), 'https://basemaps.cartocdn.com/styles/voyager.json?key=fixture&language=en');
});

test('shares visible OpenStreetMap and CARTO attribution', () => {
  const { CARTO_ATTRIBUTION } = load('fixture');
  assert.match(CARTO_ATTRIBUTION, /&copy; <a href="https:\/\/www\.openstreetmap\.org\/copyright">OpenStreetMap contributors<\/a>, &copy; <a href="https:\/\/carto\.com\/attributions">CARTO<\/a>/);
});
