import { test, expect, type Page } from '@playwright/test';

const site = process.env.SITE_URL || 'http://127.0.0.1:3100';
const orderId = '05e3815a-ffea-4dfa-9428-e86562276a80';
const productId = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const seller = { id: 'mock-seller', name: 'Mock Seller', phone: '9000000000', role: 'seller', isPhoneVerified: true };
const customer = { id: 'mock-customer', name: 'Mock Customer', phone: '9000000001', role: 'customer', isPhoneVerified: true };
const shop = { id: 'mock-shop', name: 'Mock Shop', status: 'approved', isCurrentlyOpen: true, contactPhone: '9000000000', openingTime: '09:00', closingTime: '18:00' };
const baseOrder = {
  id: orderId, orderNumber: 'LK123', status: 'waiting_for_seller', customerId: customer.id, shopId: shop.id,
  sellerResponseDeadline: new Date(Date.now() + 19 * 60 * 1000).toISOString(), sellerReasonCode: null,
  subtotal: 100, deliveryCharge: 0, totalAmount: 100, paymentMethod: 'cod', paymentStatus: 'pending',
  createdAt: new Date().toISOString(), shippingAddress: { name: 'Mock Customer', phone: '9000000001', address: '1 Main Road', city: 'Kadapa', state: 'AP', pincode: '516001' },
  shop, customer, items: [{ id: 'item-1', productId, productName: 'Rice', quantity: 2, pricePerUnit: 50, totalPrice: 100 }],
};

test.use({ baseURL: site, viewport: { width: 390, height: 844 } });

async function mock(page: Page, role: 'seller' | 'customer', order: Record<string, unknown> = { ...baseOrder }) {
  const user = role === 'seller' ? { ...seller, shop } : customer;
  await page.context().addCookies([{ name: 'accessToken', value: 'mock-session', url: site }]);
  await page.addInitScript((user) => {
    localStorage.setItem('localkart-auth', JSON.stringify({ state: { user, isAuthenticated: true }, version: 0 }));
    localStorage.setItem('accessToken', 'mock-session');
  }, user);
  const updates: Record<string, unknown>[] = [];
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/api/v1', '');
    const method = request.method();
    const headers = { 'access-control-allow-origin': new URL(site).origin, 'access-control-allow-credentials': 'true', 'access-control-allow-methods': 'GET,POST,PUT,OPTIONS', 'access-control-allow-headers': 'authorization,content-type' };
    const fulfill = (data: unknown) => route.fulfill({ json: { data }, headers });
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (path === '/users/profile') return fulfill(user);
    if (path === '/seller/shop') return fulfill(shop);
    if (path === '/seller/dashboard') return fulfill({ shopName: shop.name, totalRevenue: 0, totalOrders: 1, productsSold: 0, activeProducts: 1, pendingOrders: 1, waitingOrders: 1, lowStockProducts: 0 });
    if (path === '/orders/seller/all') return fulfill([order]);
    if (path === `/orders/seller/${orderId}/status` && method === 'PUT') {
      const body = request.postDataJSON(); updates.push(body); Object.assign(order, body); return fulfill(order);
    }
    if (path === `/orders/${orderId}`) return fulfill(order);
    if (path === '/orders') return fulfill([order]);
    return fulfill([]);
  });
  return { updates, order };
}

test('seller dashboard shows badge, countdown and Accept', async ({ page }) => {
  const { updates } = await mock(page, 'seller');
  await page.goto('/dashboard');
  await expect(page.getByText(/1 new order waiting/i)).toBeVisible();
  await expect(page.locator('[aria-label^="Time left to respond"]')).toBeVisible();
  await page.getByRole('button', { name: 'Accept', exact: true }).click();
  await expect.poll(() => updates[0]?.status).toBe('confirmed');
  await expect(page.getByText('Order accepted')).toBeVisible();
});

test('seller rejection offers exactly eight fixed reasons and optional out-of-stock', async ({ page }) => {
  const { updates } = await mock(page, 'seller');
  await page.goto('/dashboard/orders');
  await page.getByRole('button', { name: 'Reject', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('radio')).toHaveCount(8);
  await expect(dialog.getByRole('button', { name: 'Reject order' })).toBeDisabled();
  await dialog.getByRole('radio', { name: 'Out of stock' }).check();
  await dialog.getByRole('checkbox', { name: 'Rice' }).check();
  await dialog.getByRole('button', { name: 'Reject order' }).click();
  await expect.poll(() => updates[0]).toEqual({ status: 'rejected', reasonCode: 'OUT_OF_STOCK', outOfStockProductIds: [productId] });
});

test('customer sees exact accepted, rejected and timeout messages', async ({ page }) => {
  const state = { ...baseOrder, status: 'confirmed' };
  const { order } = await mock(page, 'customer', state);
  await page.goto(`/orders/${orderId}`);
  await expect(page.getByText("Seller accepted your order. It's on the way.", { exact: true })).toBeVisible();
  Object.assign(order, { status: 'rejected', sellerReasonCode: 'OTHER' });
  await page.reload();
  await expect(page.getByText('Seller rejected your order: The seller could not fulfil this order. No payment was taken.', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Browse similar products' })).toBeVisible();
  Object.assign(order, { status: 'cancelled', sellerReasonCode: 'SELLER_NO_RESPONSE' });
  await page.reload();
  await expect(page.getByText('Seller did not respond in time.', { exact: true })).toBeVisible();
});

test('customer sees Delivery Code only when out for delivery', async ({ page }) => {
  const state = { ...baseOrder, status: 'waiting_for_seller', deliveryOtp: '654321' };
  const { order } = await mock(page, 'customer', state);
  await page.goto(`/orders/${orderId}`);
  await expect(page.getByText('654321', { exact: true })).toHaveCount(0);
  Object.assign(order, { status: 'out_for_delivery' });
  await page.reload();
  await expect(page.getByText('Delivery Code', { exact: true })).toBeVisible();
  await expect(page.getByText('654321', { exact: true })).toBeVisible();
  await expect(page.getByText('share this code with the delivery person only when you receive your order.', { exact: true })).toBeVisible();
});

test('live tracking shows exact accepted and rejection messages with a browse action', async ({ page }) => {
  const state = { ...baseOrder, status: 'confirmed' };
  const { order } = await mock(page, 'customer', state);
  await page.goto(`/orders/track?id=${orderId}`);
  await expect(page.getByText("Seller accepted your order. It's on the way.", { exact: true })).toBeVisible();
  Object.assign(order, { status: 'rejected', sellerReasonCode: 'SHOP_CLOSED' });
  await page.reload();
  await expect(page.getByText('Seller rejected your order: Shop closed. No payment was taken.', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Browse similar products' })).toBeVisible();
});

test('checkout places COD order and routes to waiting tracking', async ({ page }) => {
  const state = { ...baseOrder };
  await mock(page, 'customer', state);
  await page.addInitScript(({ productId, shopId }) => {
    localStorage.setItem('localkart-cart', JSON.stringify({ state: { items: [{ productId, shopId, shopName: 'Mock Shop', name: 'Rice', price: 50, quantity: 2, image: null, maxQuantity: 8 }], totalItems: 2, totalAmount: 100 }, version: 0 }));
  }, { productId, shopId: shop.id });
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/api/v1', '');
    const headers = { 'access-control-allow-origin': new URL(site).origin, 'access-control-allow-credentials': 'true', 'access-control-allow-methods': 'GET,POST,DELETE,OPTIONS', 'access-control-allow-headers': 'authorization,content-type' };
    const fulfill = (data: unknown) => route.fulfill({ json: { data }, headers });
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (path === '/orders' && request.method() === 'POST') return fulfill(state);
    if (path === '/cart') return fulfill({ items: [], totalItems: 0, totalAmount: 0 });
    if (path === '/users/profile') return fulfill(customer);
    if (path === '/seller/shop/slug/mock-shop') return fulfill(shop);
    if (path === `/orders/${orderId}`) return fulfill(state);
    if (path === '/orders') return fulfill([state]);
    return fulfill([]);
  });
  await page.goto('/checkout');
  await page.getByLabel('Full Name').fill('Mock Customer');
  await page.getByLabel('Phone Number').fill('9000000001');
  await page.getByLabel('Address', { exact: true }).fill('1 Main Road');
  await page.getByLabel('Pincode').fill('516001');
  await page.getByRole('button', { name: 'Place COD Order' }).click();
  await expect(page).toHaveURL(new RegExp(`/orders/track\\?id=${orderId}`));
  await expect(page.getByText('Waiting for seller', { exact: true }).first()).toBeVisible();
});
