const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, 'errors.ts'), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const moduleUnderTest = { exports: {} };
new Function('require', 'module', 'exports', compiled)(require, moduleUnderTest, moduleUnderTest.exports);
const { getApiErrorMessage, getApiStatus } = moduleUnderTest.exports;

test('Nest validation arrays are joined and preserve their specific messages', () => {
  assert.equal(getApiErrorMessage({ response: { status: 400, data: { message: ['name is required', 'phone is invalid'] } } }), 'name is required; phone is invalid');
  assert.equal(getApiStatus({ response: { status: 404 } }), 404);
});

test('HTML proxy 413 and generic Multer messages become route-specific limits', () => {
  const html = '<html><h1>413 Request Entity Too Large</h1></html>';
  assert.match(getApiErrorMessage({ response: { status: 413, data: html } }, 'fallback', 'video'), /200 MB/);
  assert.match(getApiErrorMessage({ response: { status: 413, data: { message: 'File too large' } } }, 'fallback', 'document'), /50 MB/);
  assert.match(getApiErrorMessage({ response: { status: 413, data: html } }, 'fallback', 'bulk'), /5 MB/);
});

test('timeouts, network and specific 5xx errors remain actionable', () => {
  assert.match(getApiErrorMessage({ code: 'ECONNABORTED', message: 'timeout of 300000ms exceeded' }, 'fallback', 'video'), /upload timed out/i);
  assert.match(getApiErrorMessage({ message: 'Network Error' }, 'fallback', 'storage'), /file storage/i);
  assert.equal(getApiErrorMessage({ response: { status: 503, data: { message: 'Storage unavailable' } } }), 'Storage unavailable');
  assert.equal(getApiErrorMessage({ response: { status: 500, data: { message: 'Internal server error' } } }), 'Server error. Please try again later.');
});

test('signed URLs and raw HTML are never echoed', () => {
  assert.equal(getApiErrorMessage(new Error('Storage failed https://example.test/object?signature=private')), 'Storage failed [link]');
  assert.equal(getApiErrorMessage({ response: { status: 500, data: '<html>private</html>' } }, 'fallback'), 'Server error. Please try again later.');
});
