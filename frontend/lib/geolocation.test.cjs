const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, 'geolocation.ts'), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const moduleUnderTest = { exports: {} };
new Function('require', 'module', 'exports', compiled)(require, moduleUnderTest, moduleUnderTest.exports);
const { GeolocationFailure, LOCATION_OPTIONS, geolocationErrorMessage, requestCurrentLocation, toGeolocationFailure } = moduleUnderTest.exports;

const position = (latitude = 14.4673, longitude = 78.8242) => ({ coords: { latitude, longitude } });
const expectFailure = (request, code) => assert.rejects(request, (error) => {
  assert.ok(error instanceof GeolocationFailure);
  assert.equal(error.code, code);
  return true;
});

test('returns coordinates and bounds every native/browser request', async () => {
  let options;
  const service = { getCurrentPosition(success, failure, passedOptions) { options = passedOptions; success(position()); } };
  assert.deepEqual(await requestCurrentLocation(service), { latitude: 14.4673, longitude: 78.8242 });
  assert.deepEqual(options, { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 });
  assert.deepEqual(options, LOCATION_OPTIONS);
});

test('zero coordinates are valid', async () => {
  const service = { getCurrentPosition(success) { success(position(0, 0)); } };
  assert.deepEqual(await requestCurrentLocation(service), { latitude: 0, longitude: 0 });
});

test('permission denied, unavailable and timeout are distinct and actionable', async () => {
  for (const [code, name, hint] of [
    [1, 'permission-denied', /Settings.*LocalKart.*browser/],
    [2, 'unavailable', /Turn on device Location/],
    [3, 'timeout', /timed out/],
  ]) {
    const service = { getCurrentPosition(success, failure) { failure({ code }); } };
    await expectFailure(requestCurrentLocation(service), name);
    assert.match(geolocationErrorMessage({ code }, 'Enter a pincode.'), hint);
    assert.match(geolocationErrorMessage({ code }, 'Enter a pincode.'), /Enter a pincode/);
  }
});

test('unavailable and timeout retry once with approximate accuracy, but denial does not retry', async () => {
  for (const code of [2, 3]) {
    const calls = [];
    const service = { getCurrentPosition(success, failure, options) {
      calls.push(options);
      if (calls.length === 1) failure({ code });
      else success(position());
    } };
    assert.deepEqual(await requestCurrentLocation(service), { latitude: 14.4673, longitude: 78.8242 });
    assert.deepEqual(calls.map((call) => call.enableHighAccuracy), [true, false]);
    assert.equal(calls[1].timeout, 5_000);
  }
  let calls = 0;
  const denied = { getCurrentPosition(success, failure) { calls++; failure({ code: 1 }); } };
  await expectFailure(requestCurrentLocation(denied), 'permission-denied');
  assert.equal(calls, 1);
});

test('unsupported, unknown and synchronous failures do not silently succeed', async () => {
  await expectFailure(requestCurrentLocation(null), 'unsupported');
  const unknown = { getCurrentPosition(success, failure) { failure({ code: 99 }); } };
  await expectFailure(requestCurrentLocation(unknown), 'failed');
  const throws = { getCurrentPosition() { throw new Error('native failure'); } };
  await expectFailure(requestCurrentLocation(throws), 'failed');
  assert.equal(toGeolocationFailure('unavailable').code, 'unavailable');
  assert.equal(toGeolocationFailure({ name: 'NotAllowedError' }).code, 'permission-denied');
  assert.equal(toGeolocationFailure({ name: 'SecurityError' }).code, 'unsupported');
});

test('invalid coordinates are rejected', async () => {
  for (const coords of [[NaN, 78], [14, Infinity], [91, 78], [14, 181]]) {
    const service = { getCurrentPosition(success) { success(position(...coords)); } };
    await expectFailure(requestCurrentLocation(service), 'failed');
  }
});

test('a watchdog rejects if the WebView never invokes either callback', async () => {
  const service = { getCurrentPosition() {} };
  await expectFailure(requestCurrentLocation(service, { enableHighAccuracy: false, timeout: 1 }), 'timeout');
});
