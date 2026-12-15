const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const ts = require('typescript');

function load(file, mocks = {}) {
  const source = fs.readFileSync(path.join(__dirname, file), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  const module = { exports: {} };
  new Function('require', 'module', 'exports', compiled)((name) => mocks[name] ?? require(name), module, module.exports);
  return module.exports;
}

const errors = load('../api/errors.ts');
const unwrap = { unwrapApiData: (data) => data?.data ?? data };
const file = (name, type, size = 10) => new File([new Uint8Array(size)], name, { type });

function media(api, put = async () => ({})) {
  return load('media.ts', {
    '@/lib/api/client': { apiClient: { post: api } },
    '@/lib/api/errors': errors,
    '@/lib/utils/api': unwrap,
    axios: { put },
  });
}

test('Android generic MIME, PDF and supported video formats are normalized', () => {
  const m = media(async () => ({}));
  assert.equal(m.normalizeMediaMime(file('document.PDF', 'application/octet-stream')), 'application/pdf');
  assert.equal(m.normalizeMediaMime(file('photo.JPEG', '')), 'image/jpeg');
  assert.equal(m.normalizeMediaMime(file('clip.m4v', 'video/x-m4v')), 'video/mp4');
  assert.equal(m.validateMediaFile(file('document.pdf', 'application/pdf'), 'document'), null);
  assert.match(m.validateMediaFile(file('clip.mkv', 'video/x-matroska'), 'video'), /Unsupported video/);
  assert.match(m.validateMediaFile(file('photo.svg', 'image/svg+xml'), 'image'), /Unsupported photo/);
  assert.match(m.validateMediaFile(file('empty.jpg', 'image/jpeg', 0), 'image'), /empty/);
});

test('product photos and documents use the signed PUT without auth headers and report progress', async () => {
  const calls = [];
  const m = media(async (url, body, config) => {
    calls.push({ url, body, config });
    config.onUploadProgress({ loaded: 10, total: 10 });
    return { data: { data: { publicUrl: 'https://example.test/photo', uploadUrl: 'https://example.test/signed', fileType: 'image/jpeg' } } };
  }, async (url, body, config) => {
    calls.push({ url, body, config });
    config.onUploadProgress({ loaded: 10, total: 10 });
  });
  const progress = [];
  const result = await m.uploadMediaFile(file('photo.jpg', 'image/jpeg'), undefined, { kind: 'image', onProgress: (value) => progress.push(value) });
  assert.equal(result, 'https://example.test/photo');
  assert.equal(calls[0].url, '/media/upload');
  assert.equal(calls[0].config.timeout, 60_000);
  assert.equal(calls[1].config.withCredentials, false);
  assert.equal(calls[1].config.headers['Content-Type'], 'image/jpeg');
  assert.equal(progress.at(-1).stage, 'complete');
  assert.equal(progress.at(-1).percent, 100);
});

test('video upload waits for backend storage and does not perform a second PUT when uploadedByServer is true', async () => {
  let puts = 0;
  const m = media(async (url, body, config) => {
    assert.equal(url, '/media/upload-video');
    assert.equal(config.timeout, 300_000);
    config.onUploadProgress({ loaded: 10, total: 10 });
    return { data: { data: { publicUrl: 'https://example.test/video', uploadedByServer: true } } };
  }, async () => { puts++; });
  const progress = [];
  assert.equal(await m.uploadVideoFile(file('clip.mp4', 'video/mp4'), { onProgress: (value) => progress.push(value) }), 'https://example.test/video');
  assert.equal(puts, 0);
  assert.equal(progress.at(-2).stage, 'storage');
  assert.equal(progress.at(-1).stage, 'complete');
});

test('missing upload confirmation is an actionable failure, not a successful URL', async () => {
  const m = media(async () => ({ data: { publicUrl: 'https://example.test/file' } }));
  await assert.rejects(m.uploadVideoFile(file('clip.mp4', 'video/mp4')), /did not confirm the video upload/);
  await assert.rejects(m.uploadMediaFile(file('photo.jpg', 'image/jpeg')), /did not provide a file upload URL/);
});

test('batch uploads are sequential and successful videos are reused on retry', async () => {
  const calls = [];
  const first = file('one.mp4', 'video/mp4');
  const second = file('two.mp4', 'video/mp4');
  const m = media(async (url, body) => {
    const name = body.get('file').name;
    calls.push(name);
    if (name === 'two.mp4' && calls.length === 2) throw { response: { status: 503, data: { message: 'Storage unavailable' } } };
    return { data: { publicUrl: `https://example.test/${name}`, uploadedByServer: true } };
  });
  const cache = new Map();
  await assert.rejects(m.uploadMediaFiles([first, second], undefined, { kind: 'video', cache }), /Storage unavailable/);
  assert.deepEqual(calls, ['one.mp4', 'two.mp4']);
  assert.deepEqual(await m.uploadMediaFiles([first, second], undefined, { kind: 'video', cache }), ['https://example.test/one.mp4', 'https://example.test/two.mp4']);
  assert.deepEqual(calls, ['one.mp4', 'two.mp4', 'two.mp4']);
});
