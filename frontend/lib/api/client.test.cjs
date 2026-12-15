const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const path = require('node:path');
const { test } = require('node:test');
const axios = require('axios');
const ts = require('typescript');

const clientPath = path.join(__dirname, 'client.ts');
const requireFromClient = createRequire(clientPath);
const API_URL = 'https://api.example.test/api/v1';

function loadClient(notices) {
  const compiled = ts.transpileModule(fs.readFileSync(clientPath, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const module = { exports: {} };
  const localRequire = (name) => {
    if (name === '@/lib/api-config') return { API_URL };
    if (name === '@/lib/api/errors') {
      const source = fs.readFileSync(path.join(__dirname, 'errors.ts'), 'utf8');
      const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
      const module = { exports: {} };
      new Function('require', 'module', 'exports', compiled)(require, module, module.exports);
      return module.exports;
    }
    if (name === 'sonner') return { toast: { error: (message) => notices.push(message) } };
    return requireFromClient(name);
  };
  new Function('require', 'module', 'exports', compiled)(localRequire, module, module.exports);
  return module.exports.apiClient;
}

function setup(t, handler, pathname = '/login') {
  const original = new Map();
  function global(name, value) {
    original.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }

  const values = new Map();
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  };
  const cookieWrites = [];
  const location = { pathname, href: pathname };
  global('localStorage', storage);
  global('window', { location });
  global('document', { set cookie(value) { cookieWrites.push(value); } });

  const previousAdapter = axios.defaults.adapter;
  const calls = [];
  const notices = [];
  axios.defaults.adapter = async (config) => {
    calls.push({ url: config.url, headers: config.headers, data: config.data });
    const result = handler(config, calls);
    const response = {
      config,
      status: result.status ?? 200,
      statusText: '',
      headers: {},
      data: result.data ?? {},
    };
    if (response.status >= 400) {
      throw new axios.AxiosError('Request failed', 'ERR_BAD_RESPONSE', config, undefined, response);
    }
    return response;
  };

  t.after(() => {
    axios.defaults.adapter = previousAdapter;
    for (const [name, descriptor] of original) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  });

  return { apiClient: loadClient(notices), calls, cookieWrites, location, notices, storage };
}

function storedSession(storage) {
  storage.setItem('accessToken', 'old-access-marker');
  storage.setItem('refreshToken', 'old-refresh-marker');
}

const invalidCredentials = { status: 401, data: { message: 'Invalid credentials' } };
const invalidRefresh = { status: 401, data: { message: 'Invalid refresh token' } };
const refreshed = { data: { data: { accessToken: 'new-access-marker', refreshToken: 'new-refresh-marker' } } };

async function expect401(request, message) {
  await assert.rejects(request, (error) => {
    assert.equal(error.response.status, 401);
    assert.equal(error.response.data.message, message);
    return true;
  });
}

test('public login 401 preserves the backend error and stale session without refreshing or redirecting', async (t) => {
  const { apiClient, calls, cookieWrites, location, notices, storage } = setup(t, (config) =>
    config.url.endsWith('/auth/refresh') ? invalidRefresh : invalidCredentials,
  );
  storedSession(storage);
  await expect401(apiClient.post('/auth/login', {}), 'Invalid credentials');
  assert.deepEqual(calls.map((call) => call.url), ['/auth/login']);
  assert.equal(storage.getItem('accessToken'), 'old-access-marker');
  assert.equal(storage.getItem('refreshToken'), 'old-refresh-marker');
  assert.equal(location.href, '/login');
  assert.deepEqual(cookieWrites, []);
  assert.deepEqual(notices, []);
});

test('public login 401 is not retried even when an old refresh token could succeed', async (t) => {
  const { apiClient, calls, cookieWrites, location, storage } = setup(t, (config) =>
    config.url.endsWith('/auth/refresh') ? refreshed : invalidCredentials,
  );
  storedSession(storage);
  await expect401(apiClient.post('/auth/login', {}), 'Invalid credentials');
  assert.deepEqual(calls.map((call) => call.url), ['/auth/login']);
  assert.equal(storage.getItem('accessToken'), 'old-access-marker');
  assert.equal(storage.getItem('refreshToken'), 'old-refresh-marker');
  assert.equal(location.href, '/login');
  assert.deepEqual(cookieWrites, []);
});

test('all public credential endpoints preserve 401, including full API URLs and query strings', async (t) => {
  const { apiClient, calls, location, storage } = setup(t, () => invalidCredentials);
  storedSession(storage);
  for (const url of [
    '/auth/register', '/auth/send-otp', '/auth/verify-otp', '/auth/reset-password',
    '/auth/refresh', '/seller/staff/login', `${API_URL}/auth/login?source=app`,
  ]) {
    await expect401(apiClient.post(url, {}), 'Invalid credentials');
  }
  assert.equal(calls.length, 7);
  assert.equal(storage.getItem('refreshToken'), 'old-refresh-marker');
  assert.equal(location.href, '/login');
});

test('protected 401 still refreshes and retries exactly once', async (t) => {
  const { apiClient, calls, cookieWrites, location, storage } = setup(t, (config) => {
    if (config.url.endsWith('/auth/refresh')) return refreshed;
    return calls.length === 1 ? invalidCredentials : { data: { ok: true } };
  }, '/dashboard');
  storedSession(storage);
  assert.deepEqual((await apiClient.get('/users/profile')).data, { ok: true });
  assert.deepEqual(calls.map((call) => call.url), ['/users/profile', `${API_URL}/auth/refresh`, '/users/profile']);
  assert.equal(calls[2].headers.get('Authorization'), 'Bearer new-access-marker');
  assert.equal(storage.getItem('accessToken'), 'new-access-marker');
  assert.equal(storage.getItem('refreshToken'), 'new-refresh-marker');
  assert.match(cookieWrites[0], /^accessToken=new-access-marker;/);
  assert.equal(location.href, '/dashboard');
});

test('protected 401 clears expired tokens and cookie, then redirects away from protected pages', async (t) => {
  const { apiClient, calls, cookieWrites, location, notices, storage } = setup(t, (config) =>
    config.url.endsWith('/auth/refresh') ? invalidRefresh : invalidCredentials,
  '/dashboard');
  storedSession(storage);
  await expect401(apiClient.get('/users/profile'), 'Invalid credentials');
  assert.deepEqual(calls.map((call) => call.url), ['/users/profile', `${API_URL}/auth/refresh`]);
  assert.equal(storage.getItem('accessToken'), null);
  assert.equal(storage.getItem('refreshToken'), null);
  assert.ok(cookieWrites.some((cookie) => cookie.startsWith('accessToken=;')));
  assert.equal(location.href, '/login?intent=seller&redirect=%2Fdashboard');
  assert.deepEqual(notices, ['Session expired. Please login again.']);
});

test('a failed background refresh on a login page preserves seller/admin intent and redirect', async (t) => {
  const { apiClient, cookieWrites, location, notices, storage } = setup(t, (config) =>
    config.url.endsWith('/auth/refresh') ? invalidRefresh : invalidCredentials,
  '/login?intent=seller&redirect=%2Fdashboard');
  // The browser pathname omits the query, while href preserves it.
  location.pathname = '/login';
  storedSession(storage);
  await expect401(apiClient.get('/users/profile'), 'Invalid credentials');
  assert.equal(location.href, '/login?intent=seller&redirect=%2Fdashboard');
  assert.equal(storage.getItem('refreshToken'), null);
  assert.ok(cookieWrites.some((cookie) => cookie.startsWith('accessToken=;')));
  assert.deepEqual(notices, []);
});

test('a failed background refresh preserves the admin login redirect as well', async (t) => {
  const { apiClient, location, notices, storage } = setup(t, (config) =>
    config.url.endsWith('/auth/refresh') ? invalidRefresh : invalidCredentials,
  '/login?redirect=%2Fadmin');
  location.pathname = '/login';
  storedSession(storage);
  await expect401(apiClient.get('/users/profile'), 'Invalid credentials');
  assert.equal(location.href, '/login?redirect=%2Fadmin');
  assert.deepEqual(notices, []);
});

test('logout is still protected and may refresh instead of being treated as a public auth endpoint', async (t) => {
  const { apiClient, calls, storage } = setup(t, (config) => {
    if (config.url.endsWith('/auth/refresh')) return refreshed;
    return calls.length === 1 ? invalidCredentials : { data: { ok: true } };
  }, '/dashboard');
  storedSession(storage);
  assert.deepEqual((await apiClient.post('/auth/logout', {})).data, { ok: true });
  assert.deepEqual(calls.map((call) => call.url), ['/auth/logout', `${API_URL}/auth/refresh`, '/auth/logout']);
});

test('public login 429 passes through without refresh and retains its rate-limit message', async (t) => {
  const { apiClient, calls, location, notices, storage } = setup(t, () => ({
    status: 429, data: { message: 'ThrottlerException: Too Many Requests' },
  }));
  storedSession(storage);
  await assert.rejects(apiClient.post('/auth/login', {}), (error) => error.response.status === 429);
  assert.deepEqual(calls.map((call) => call.url), ['/auth/login']);
  assert.equal(location.href, '/login');
  assert.deepEqual(notices, ['ThrottlerException: Too Many Requests']);
});


test('seller mutations can suppress duplicate global toasts and preserve validation arrays', async (t) => {
  const { apiClient, notices } = setup(t, () => ({ status: 400, data: { message: ['name is required', 'phone is invalid'] } }));
  await assert.rejects(apiClient.post('/seller/shop', {}, { skipErrorToast: true }), (error) => {
    assert.deepEqual(error.response.data.message, ['name is required', 'phone is invalid']);
    return true;
  });
  assert.deepEqual(notices, []);
});

test('multipart requests clear JSON content type so the browser supplies the boundary', async (t) => {
  const { apiClient, calls } = setup(t, () => ({ data: { ok: true } }));
  const form = new FormData();
  form.append('file', new Blob(['x']), 'file.pdf');
  await apiClient.post('/media/upload', form);
  assert.equal(calls[0].headers.get('Content-Type'), false);
});
