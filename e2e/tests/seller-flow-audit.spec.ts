// Mocked local-only seller audit. Run with e2e/playwright.local.config.ts and a local frontend.
import { test, expect, type Page } from '@playwright/test';

const site = process.env.SITE_URL || 'http://127.0.0.1:3100';
const fixtureSession = 'local-fixture-session';
const fixturePassword = 'LocalFixture123';
const fixturePhone = '9000000000';
const seller = { id: 'mock-seller', name: 'Mock Seller', phone: fixturePhone, role: 'seller', isPhoneVerified: true };
const customer = { ...seller, role: 'customer' };
const shop = { id: 'mock-shop', name: 'Mock Shop', status: 'approved', createdAt: '2026-01-01T00:00:00Z' };
const product = { id: 'product-1', name: 'Mock Product', slug: 'mock-product', price: 10, stock: 2, categoryType: 'groceries', images: ['http://127.0.0.1:3100/mock-public/existing.jpg'], videos: [], status: 'approved' };
const videoStats = { plan: 'growth', freeLimit: 2, monthlyCount: 0, remaining: 2, totalVideos: 0, chargePerVideo: 25, nextVideoIsFree: true, nextVideoCharge: 0 };

test.use({ baseURL: site, viewport: { width: 390, height: 844 } });

type MockOptions = { profile?: () => unknown; auth?: (path: string, method: string, body: unknown) => { status?: number; data: unknown } | undefined; api?: (path: string, method: string, body: unknown) => { status?: number; data: unknown } | undefined; search?: (query: string) => { status?: number; data: unknown } };

async function mock(page: Page, options: MockOptions = {}) {
  await page.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    const cors = { 'access-control-allow-origin': request.headers().origin || new URL(site).origin, 'access-control-allow-credentials': 'true', 'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS', 'access-control-allow-headers': 'authorization, content-type', vary: 'Origin' };
    const apiFulfill = (options: { status?: number; json?: unknown }) => route.fulfill({ ...options, headers: cors });
    if (url.hostname === 'nominatim.openstreetmap.org') {
      if (url.pathname.endsWith('/search')) {
        const result = options.search?.(url.searchParams.get('q') ?? '') ?? { data: [{ lat: '17.6868', lon: '83.2185', display_name: 'Dwaraka Nagar, Visakhapatnam, Andhra Pradesh' }] };
        return route.fulfill({ status: result.status ?? 200, json: result.data, headers: { 'access-control-allow-origin': '*' } });
      }
      return route.fulfill({ json: { display_name: 'Reverse lookup', address: {} }, headers: { 'access-control-allow-origin': '*' } });
    }
    if (url.hostname.endsWith('basemaps.cartocdn.com') || url.hostname.endsWith('tile.openstreetmap.org') || url.hostname === 'cdnjs.cloudflare.com') return route.fulfill({ status: 204 });
    if (url.pathname.startsWith('/api/v1/') && method === 'OPTIONS') return apiFulfill({ status: 204 });
    if (!url.pathname.startsWith('/api/v1/') && url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') return route.abort();
    if (url.pathname.startsWith('/mock-storage/')) return route.fulfill({ status: 200, body: '' });
    if (url.pathname.startsWith('/mock-public/')) return route.fulfill({ status: 204 });
    if (!url.pathname.startsWith('/api/v1/')) return route.continue();
    const path = url.pathname.slice('/api/v1'.length);
    let body: unknown;
    try { body = request.postDataJSON(); } catch { body = undefined; }
    if (path === '/users/profile') return apiFulfill({ json: { data: options.profile?.() ?? { ...seller, shop } } });
    if (path.startsWith('/auth/')) {
      const response = options.auth?.(path, method, body);
      if (response) return apiFulfill({ status: response.status ?? 200, json: response.data });
      return apiFulfill({ json: { data: {} } });
    }
    const response = options.api?.(path, method, body);
    if (response) return apiFulfill({ status: response.status ?? 200, json: response.data });
    if (path === '/media/video-stats') return apiFulfill({ json: { data: videoStats } });
    if (path === '/seller/shop') return apiFulfill({ json: { data: shop } });
    if (path === '/catalog/seller/products/product-1') return apiFulfill({ json: { data: product } });
    if (path === '/catalog/seller/products') return apiFulfill({ json: { data: [] } });
    if (path === '/seller/dashboard') return apiFulfill({ json: { data: { totalRevenue: 0, totalOrders: 0, productsSold: 0, activeProducts: 0, pendingOrders: 0, lowStockProducts: 0 } } });
    return apiFulfill({ json: { data: [] } });
  });
}

async function authenticated(page: Page, role: 'seller' | 'customer' = 'seller') {
  const user = role === 'seller' ? seller : customer;
  await page.context().addCookies([{ name: 'accessToken', value: fixtureSession, url: site }]);
  await page.addInitScript(({ user, token }) => {
    localStorage.setItem('localkart-auth', JSON.stringify({ state: { user, isAuthenticated: true }, version: 0 }));
    localStorage.setItem('accessToken', token);
  }, { user, token: fixtureSession });
}

async function fillShopDetails(page: Page) {
  await page.locator('#name').fill('Mock Shop');
  await page.locator('#contactPhone').fill(fixturePhone);
  await page.getByRole('button', { name: 'Next' }).click();
  await page.locator('#address').fill('123 Mock Street');
  await page.locator('#city').fill('Visakhapatnam');
  await page.locator('#pincode').fill('530001');
}

test('seller registration preserves API validation and redirects to seller login on success', async ({ page }) => {
  let registrations = 0;
  await mock(page, { auth: (path) => path === '/auth/register' ? (++registrations === 1
    ? { status: 400, data: { message: ['Phone already registered', 'Choose another phone'] } }
    : { data: { data: { id: 'mock-seller' } } }) : undefined });
  await page.goto('/register?intent=seller');
  await page.locator('#name').fill('Mock Seller');
  await page.locator('#phone').fill(fixturePhone);
  await page.locator('#password').fill(fixturePassword);
  await page.locator('#confirmPassword').fill(fixturePassword);
  await page.getByRole('button', { name: 'Create Seller Account' }).click();
  await expect(page.getByText('Phone already registered; Choose another phone')).toBeVisible();
  await page.getByRole('button', { name: 'Create Seller Account' }).click();
  await expect(page).toHaveURL(/\/login\?intent=seller/);
  expect(registrations).toBe(2);
});

test('seller login preserves an API error and a customer without a shop reaches onboarding', async ({ page }) => {
  let logins = 0;
  await mock(page, { profile: () => customer, auth: (path) => path === '/auth/login' ? (++logins === 1
    ? { status: 401, data: { message: 'Invalid phone or password' } }
    : { data: { data: { accessToken: fixtureSession, user: customer } } }) : undefined });
  await page.goto('/login?intent=seller');
  await page.locator('#phone').fill(fixturePhone);
  await page.locator('#password').fill(fixturePassword);
  await page.getByRole('button', { name: /sign in/i }).first().click();
  await expect(page.getByText('Invalid phone or password')).toBeVisible();
  await page.getByRole('button', { name: /sign in/i }).first().click();
  await expect(page).toHaveURL(/\/seller-onboarding/);
  await expect(page.getByRole('heading', { name: 'Set Up Your Shop' })).toBeVisible();
  expect(logins).toBe(2);
});

test('shop pin is required, search uses the entered city and submits explicit coordinates', async ({ page }) => {
  let submitted: Record<string, unknown> | undefined;
  let searched = '';
  await authenticated(page, 'customer');
  await mock(page, {
    profile: () => customer,
    api: (path, method, body) => path === '/seller/shop' && method === 'POST' ? (submitted = body as Record<string, unknown>, { data: { data: { ...shop, status: 'pending' } } }) : undefined,
    search: (query) => { searched = query; return { data: [{ lat: '17.6868', lon: '83.2185', display_name: 'Dwaraka Nagar, Visakhapatnam, Andhra Pradesh' }] }; },
  });
  await page.goto('/seller-onboarding');
  await fillShopDetails(page);
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByText('Please pin your shop location on the map before continuing')).toBeVisible();
  await page.getByRole('button', { name: 'Pin Your Shop Location' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('.leaflet-control-attribution')).toContainText('© OpenStreetMap contributors, © CARTO');
  await expect(dialog.getByRole('button', { name: 'Confirm Location' })).toBeDisabled();
  await dialog.getByPlaceholder('Search for area, street...').fill('Dwaraka Nagar');
  await dialog.getByRole('button', { name: 'Search location' }).click();
  await expect(dialog.getByText('Dwaraka Nagar, Visakhapatnam, Andhra Pradesh')).toBeVisible();
  expect(searched).toContain('Dwaraka Nagar, Visakhapatnam, Andhra Pradesh');
  await dialog.getByRole('button', { name: 'Confirm Location' }).click();
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByText('Shop photo', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByRole('heading', { name: 'Mock Shop' })).toBeVisible();
  await page.getByRole('button', { name: 'Submit for Approval' }).click();
  await expect.poll(() => submitted?.latitude).toBe(17.6868);
  expect(submitted?.longitude).toBe(83.2185);
});

test('pending seller status can refresh to approved without a full page reload', async ({ page }) => {
  let approved = false;
  await authenticated(page);
  await mock(page, { profile: () => ({ ...seller, shop: { ...shop, status: approved ? 'approved' : 'pending' } }) });
  await page.goto('/seller-onboarding');
  await expect(page.getByText('Your shop registration is under review')).toBeVisible();
  approved = true;
  await page.getByRole('button', { name: 'Check status again' }).click();
  await expect(page).toHaveURL(/\/dashboard/);
});

test('product photo and video inputs preserve multipart, selection and storage URLs', async ({ page }) => {
  let submitted: Record<string, unknown> | undefined;
  let photoHeaders: Record<string, string> = {};
  let videoHeaders: Record<string, string> = {};
  let storageHeaders: Record<string, string> = {};
  await authenticated(page);
  await mock(page, { api: (path, method, body) => {
    if (path === '/media/upload' && method === 'POST') return { data: { data: { uploadUrl: `${site}/mock-storage/photo`, publicUrl: `${site}/mock-public/photo.jpg`, fileType: 'image/jpeg' } } };
    if (path === '/media/upload-video' && method === 'POST') return { data: { data: { uploadedByServer: true, publicUrl: `${site}/mock-public/video.mp4` } } };
    if (path === '/catalog/seller/products' && method === 'POST') { submitted = body as Record<string, unknown>; return { data: { data: product } }; }
    return undefined;
  } });
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (path === '/api/v1/media/upload') photoHeaders = request.headers();
    if (path === '/api/v1/media/upload-video') videoHeaders = request.headers();
    if (path === '/mock-storage/photo') storageHeaders = request.headers();
  });
  await page.goto('/dashboard/products/new');
  await expect(page.getByRole('heading', { name: 'Add New Product' })).toBeVisible();
  await page.locator('#name').fill('Mock Product');
  await page.locator('#price').fill('10');
  await page.getByRole('combobox').click();
  await page.getByRole('option', { name: /Groceries/ }).click();
  const photo = page.getByLabel('Add product photos');
  const video = page.getByLabel('Add product videos');
  await expect(photo).toHaveAttribute('multiple', '');
  await expect(video).toHaveAttribute('multiple', '');
  await photo.setInputFiles({ name: 'photo.jpg', mimeType: 'image/jpeg', buffer: Buffer.from([0xff, 0xd8, 0xff, 0xd9]) });
  await video.setInputFiles({ name: 'clip.mp4', mimeType: 'video/mp4', buffer: Buffer.from('mock-video') });
  await page.getByRole('button', { name: 'Create Product' }).click();
  await expect.poll(() => submitted?.name).toBe('Mock Product');
  expect(submitted?.images).toEqual([`${site}/mock-public/photo.jpg`]);
  expect(submitted?.videos).toEqual([`${site}/mock-public/video.mp4`]);
  expect(photoHeaders['content-type']).toMatch(/^multipart\/form-data; boundary=/);
  expect(videoHeaders['content-type']).toMatch(/^multipart\/form-data; boundary=/);
  expect(storageHeaders['content-type']).toBe('image/jpeg');
  expect(storageHeaders.authorization).toBeUndefined();
});

test('seller document upload accepts PDF and shows a retryable storage error', async ({ page }) => {
  let attempts = 0;
  await authenticated(page, 'customer');
  await mock(page, { profile: () => customer, api: (path, method) => {
    if (path !== '/media/upload' || method !== 'POST') return undefined;
    attempts++;
    if (attempts === 1) return { status: 503, data: { message: 'Storage unavailable' } };
    return { data: { data: { uploadUrl: `${site}/mock-storage/document`, publicUrl: `${site}/mock-public/document.pdf`, fileType: 'application/pdf' } } };
  } });
  await page.goto('/seller-onboarding');
  await fillShopDetails(page);
  await page.getByRole('button', { name: 'Pin Your Shop Location' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByPlaceholder('Search for area, street...').fill('Dwaraka Nagar');
  await dialog.getByRole('button', { name: 'Search location' }).click();
  await expect(dialog.getByText('Dwaraka Nagar, Visakhapatnam, Andhra Pradesh')).toBeVisible();
  await dialog.getByRole('button', { name: 'Confirm Location' }).click();
  await page.getByRole('button', { name: 'Next' }).click();
  const pdf = page.getByLabel('FSSAI certificate (optional)');
  await expect(pdf).toHaveAttribute('accept', /application\/pdf/);
  await expect(pdf).not.toHaveAttribute('multiple');
  const file = { name: 'certificate.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 mock') };
  await pdf.setInputFiles(file);
  await expect(page.getByText('Storage unavailable', { exact: true })).toBeVisible();
  await pdf.setInputFiles(file);
  await expect(page.getByText('Document uploaded')).toBeVisible();
  expect(attempts).toBe(2);
});

test('bulk spreadsheet selection reports empty files and submits uppercase extensions', async ({ page }) => {
  let uploads = 0;
  await authenticated(page);
  await mock(page, { api: (path, method) => {
    if (path === '/catalog/seller/product-limit') return { data: { data: { plan: 'starter', limit: 40, used: 0, remaining: 40 } } };
    if (path === '/catalog/seller/bulk-upload' && method === 'POST') { uploads++; return { data: { data: { total: 1, created: 1, skipped: 0, errors: [] } } }; }
    return undefined;
  } });
  await page.goto('/dashboard/products/bulk-upload');
  const input = page.getByLabel('Upload Excel spreadsheet');
  await input.setInputFiles({ name: 'empty.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.alloc(0) });
  await expect(page.getByText('The selected spreadsheet is empty. Choose another file.')).toBeVisible();
  await input.setInputFiles({ name: 'products.XLSX', mimeType: 'application/octet-stream', buffer: Buffer.from('mock spreadsheet') });
  await expect(page.getByText('Upload Result')).toBeVisible();
  expect(uploads).toBe(1);
});

test('shop settings can update a pin and sends Postgres decimal coordinates as numbers', async ({ page }) => {
  let submitted: Record<string, unknown> | undefined;
  const settingsShop = { ...shop, address: '123 Mock Street', city: 'Kadapa', state: 'Andhra Pradesh', pincode: '516001', contactPhone: fixturePhone, latitude: '14.4673000', longitude: '78.8242000', deliveryCharge: 0, freeDeliveryAbove: 0 };
  await authenticated(page);
  await mock(page, { api: (path, method, body) => {
    if (path === '/seller/shop' && method === 'GET') return { data: { data: settingsShop } };
    if (path === '/seller/shop' && method === 'PUT') { submitted = body as Record<string, unknown>; return { data: { data: settingsShop } }; }
    return undefined;
  } });
  await page.goto('/dashboard/shop-settings');
  await expect(page.getByRole('heading', { name: 'Shop Settings' })).toBeVisible();
  await page.getByRole('button', { name: 'Update Shop Pin' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('.leaflet-container').click({ position: { x: 95, y: 100 } });
  await dialog.getByRole('button', { name: 'Confirm Location' }).click();
  const save = page.getByRole('button', { name: 'Save Profile' });
  await expect(save).toBeEnabled();
  await save.click();
  await expect.poll(() => typeof submitted?.latitude).toBe('number');
  expect(typeof submitted?.longitude).toBe('number');
});

test('standalone seller video panel preserves a failed upload and allows retry', async ({ page }) => {
  let attempts = 0;
  let submitted: Record<string, unknown> | undefined;
  await authenticated(page);
  await mock(page, { api: (path, method, body) => {
    if (path === '/catalog/seller/products' && method === 'GET') return { data: { data: [product] } };
    if (path === '/media/upload-video' && method === 'POST') {
      attempts++;
      return attempts === 1 ? { status: 413, data: { message: 'File too large' } } : { data: { data: { uploadedByServer: true, publicUrl: `${site}/mock-public/video.mp4` } } };
    }
    if (path === '/catalog/seller/products/product-1' && method === 'PUT') { submitted = body as Record<string, unknown>; return { data: { data: product } }; }
    return undefined;
  } });
  await page.goto('/dashboard/videos');
  await page.getByRole('combobox').click();
  await page.getByRole('option', { name: 'Mock Product' }).click();
  await page.getByLabel('Add product videos').setInputFiles({ name: 'clip.mp4', mimeType: 'video/mp4', buffer: Buffer.from('mock-video') });
  await page.getByRole('button', { name: 'Save videos to product' }).click();
  await expect(page.locator('p[role="alert"]').filter({ hasText: /maximum is 200 MB per video/ })).toBeVisible();
  await page.getByRole('button', { name: 'Save videos to product' }).click();
  await expect.poll(() => submitted?.videos).toEqual([`${site}/mock-public/video.mp4`]);
  expect(attempts).toBe(2);
});

test('changing only the product category enables Save and submits the new category', async ({ page }) => {
  let submitted: Record<string, unknown> | undefined;
  await authenticated(page);
  await mock(page, { api: (path, method, body) => path === '/catalog/seller/products/product-1' && method === 'PUT' ? (submitted = body as Record<string, unknown>, { data: { data: { status: 'pending' } } }) : undefined });
  await page.goto('/dashboard/products/product-1');
  await expect(page.getByRole('heading', { name: 'Edit Product' })).toBeVisible();
  const save = page.getByRole('button', { name: 'Save Changes' });
  await expect(save).toBeDisabled();
  await page.getByRole('combobox').click();
  await page.getByRole('option', { name: 'Fashion' }).click();
  await expect(save).toBeEnabled();
  await save.click();
  await expect.poll(() => submitted?.categoryType).toBe('fashion');
});

test('seller product forms, videos and subscription show the API upload price', async ({ page }) => {
  await authenticated(page);
  await mock(page, { api: (path) => {
    if (path === '/catalog/seller/products') return { data: { data: [product] } };
    if (path === '/seller/subscription') return { data: { data: { plan: 'starter', productLimit: 40, price: 0, status: 'active', productCount: 0 } } };
    return undefined;
  } });
  const fee = 'Rs 25 per video after your plan’s free allowance';

  await page.goto('/dashboard/products/new');
  await expect(page.getByText(fee, { exact: true })).toBeVisible();
  await page.goto('/dashboard/products/product-1');
  await expect(page.getByText(fee, { exact: true })).toBeVisible();
  await page.goto('/dashboard/videos');
  await page.getByRole('combobox').click();
  await page.getByRole('option', { name: 'Mock Product' }).click();
  await expect(page.getByText(fee, { exact: true })).toBeVisible();
  await page.goto('/dashboard/subscription');
  await expect(page.getByRole('heading', { name: 'Available Plans' })).toBeVisible();
  await expect(page.getByText(fee, { exact: true })).toBeVisible();
  await expect(page.getByText('2 free video uploads/month')).toBeVisible();
  await expect(page.getByText('5 free video uploads/month')).toBeVisible();
});

test('seller ads show the upload fee separately from the featured-video promotion fee', async ({ page }) => {
  await authenticated(page);
  await mock(page);
  await page.goto('/dashboard/ads');
  await page.getByRole('button', { name: /Feature Video/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Rs 25 per video after your plan’s free allowance', { exact: true })).toHaveCount(2);
  await expect(dialog.getByText(/₹29 is charged/)).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Promote for ₹29' })).toBeDisabled();
});

test('seller pricing copy does not invent a rate when stats are unavailable', async ({ page }) => {
  let requested = false;
  await authenticated(page);
  await mock(page, { api: (path) => {
    if (path !== '/media/video-stats') return undefined;
    requested = true;
    return { status: 503, data: { message: 'Unavailable' } };
  } });
  await page.goto('/dashboard/products/new');
  await expect.poll(() => requested).toBe(true);
  await expect(page.getByText('Video uploads are charged after your plan’s free allowance', { exact: true })).toBeVisible();
  await expect(page.getByText(/Rs (10|25) per video/)).toHaveCount(0);
});
