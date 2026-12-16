/**
 * Mocked phone geometry audit. Run `npm --prefix e2e run test:overflow` against a local Next server.
 * OVERFLOW_WIDTHS overrides the default 360/390/412; OVERFLOW_REPORT_DIR optionally saves JSON snapshots.
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const site = process.env.SITE_URL || 'http://127.0.0.1:3100';
// The spec is mocked and safe to run with the repository's default projects too.
test.use({ baseURL: site });
const widths = process.env.OVERFLOW_WIDTHS
  ? process.env.OVERFLOW_WIDTHS.split(',').map(Number)
  : [360, 390, 412];
const heights: Record<number, number> = { 360: 800, 390: 844, 412: 915 };
const token = 'local-overflow-fixture';
const phone = '9000000000';
const placeholder = '/assets/placeholders/product-placeholder.svg';
const longProductName = 'SuperPremiumKadapaToorDalFamilyPackWithoutSpaces1234567890';
const longShopName = 'SriVenkateswaraGeneralStoresAndSupermarketKadapa516001';
const customer = { id: 'fixture-customer', name: 'Fixture Customer', phone, role: 'customer', isPhoneVerified: true };
const seller = { ...customer, id: 'fixture-seller', name: 'Fixture Seller', role: 'seller' };
const shop = {
  id: 'fixture-shop', slug: 'fixture-shop', name: 'Sri Venkateswara General Stores', status: 'approved',
  address: '12 Railway Station Road, Kadapa', city: 'Kadapa', state: 'Andhra Pradesh', pincode: '516001',
  contactPhone: phone, latitude: '14.4673000', longitude: '78.8242000', deliveryCharge: 0, freeDeliveryAbove: 0,
  isCurrentlyOpen: true, statusMessage: 'Accepting orders now', distance: 1.2,
};
const product = {
  id: 'fixture-product', slug: 'fixture-product', name: 'Premium Kadapa Toor Dal 1kg – Freshly Packed',
  description: 'Freshly packed toor dal from a trusted local store. Suitable for everyday cooking.',
  price: 120, mrp: 150, stock: 10, categoryType: 'groceries', images: Array<string>(7).fill(placeholder),
  videos: [], status: 'approved', shopId: shop.id, shop, rating: 4.5, reviewCount: 3, orderCount: 18,
  attributes: { weight: '1kg' },
};
const cartItem = { productId: product.id, shopId: shop.id, shopName: shop.name, name: product.name, price: product.price, quantity: 2, image: placeholder, maxQuantity: product.stock, slug: product.slug, categoryType: product.categoryType };
const cart = { items: [cartItem], totalItems: 2, totalAmount: product.price * 2 };
const savedAddress = { id: 'fixture-address', label: 'Home', type: 'home', fullAddress: '12 Railway Station Road, near the bus stand, Kadapa', city: 'Kadapa', state: 'Andhra Pradesh', pincode: '516001', isDefault: true };
const savedLocation = { latitude: 14.4673, longitude: 78.8242, address: 'Railway Station Road', city: 'Kadapa', state: 'Andhra Pradesh', pincode: '516001', source: 'manual' };
const categories = ['groceries', 'fashion', 'electronics', 'home_essentials', 'beauty', 'accessories', 'sports', 'books'].map((slug, index) => ({ id: `category-${index}`, slug, name: slug === 'home_essentials' ? 'Home Essentials' : slug[0].toUpperCase() + slug.slice(1) }));
const products = Array.from({ length: 6 }, (_, index) => ({ ...product, id: `fixture-product-${index}`, slug: index === 0 ? product.slug : `fixture-product-${index}` }));
const offers = products.slice(0, 5).map((item) => ({ ...item, daily_offer: { id: `offer-${item.id}`, offerPrice: 99, originalPrice: 150, discountPercentage: 34, expiresAt: '2099-01-01T00:00:00Z' } }));
const featured = products.slice(0, 5).map((item) => ({ id: `video-${item.id}`, videoUrl: '/mock-media/preview.mp4', product: item, expiresAt: '2099-01-01T00:00:00Z' }));
const order = { id: 'fixture-order', orderNumber: 'LK-FIXTURE-1234', status: 'confirmed', items: [{ id: 'fixture-order-item', productName: product.name, quantity: 2, pricePerUnit: product.price }], deliveryAddress: { name: customer.name, phone, address: savedAddress.fullAddress, city: 'Kadapa', state: 'Andhra Pradesh', pincode: '516001', latitude: 14.4673, longitude: 78.8242 }, shop };
const dashboard = { shopName: shop.name, totalRevenue: 12500, totalOrders: 12, productsSold: 25, activeProducts: 8, pendingOrders: 2, lowStockProducts: 1, revenueChange: 12, ordersChange: 5, productsSoldChange: 2, activeProductsChange: 0, isCurrentlyOpen: true, statusMessage: shop.statusMessage, salesChart: [{ date: '2026-12-10', sales: 1000, orders: 2 }, { date: '2026-12-11', sales: 1600, orders: 3 }], recentOrders: [{ id: 'fixture-order', orderNumber: order.orderNumber, customer, status: 'confirmed', totalAmount: 240 }], topProducts: [{ ...product, images: [] }] };

async function setup(page: Page, role: 'guest' | 'customer' | 'seller' = 'guest', options: { location?: boolean; cart?: boolean; splash?: boolean; longText?: boolean } = {}) {
  const activeShop = options.longText ? { ...shop, name: longShopName } : shop;
  const activeProduct = options.longText ? { ...product, name: longProductName } : product;
  const activeCart = options.longText ? { ...cart, items: [{ ...cartItem, name: longProductName, shopName: longShopName }] } : cart;
  const activeAddress = options.longText ? { ...savedAddress, fullAddress: '12RailwayStationRoadNearTheBusStandKadapaAndhraPradesh516001' } : savedAddress;
  if (role !== 'guest') await page.context().addCookies([{ name: 'accessToken', value: token, url: site }]);
  await page.addInitScript(({ role, customer, seller, shop, token, location, cart, withCart, splash }) => {
    if (splash) Object.defineProperty(navigator, 'webdriver', { configurable: true, get: () => false });
    if (role !== 'guest') {
      const user = role === 'seller' ? { ...seller, shop } : customer;
      localStorage.setItem('accessToken', token);
      localStorage.setItem('localkart-auth', JSON.stringify({ state: { user, isAuthenticated: true }, version: 0 }));
    }
    if (location) localStorage.setItem('localkart-location', JSON.stringify({ state: { location, recentLocations: [], permissionStatus: 'granted', isServiceable: true, nearestShopDistance: 1, deliveryCharge: 0 }, version: 0 }));
    if (withCart) localStorage.setItem('localkart-cart', JSON.stringify({ state: cart, version: 0 }));
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition(_success: PositionCallback, failure: PositionErrorCallback) { failure({ code: 1 } as GeolocationPositionError); } } });
  }, { role, customer, seller, shop, token, location: options.location ? savedLocation : undefined, cart: activeCart, withCart: !!options.cart, splash: !!options.splash });

  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname === 'nominatim.openstreetmap.org') {
      const search = url.pathname.endsWith('/search');
      const data = search
        ? [{ lat: '14.4673', lon: '78.8242', display_name: 'Railway Station Road, near the bus stand, Kadapa, Andhra Pradesh 516001, India' }]
        : { display_name: 'Railway Station Road, Kadapa, Andhra Pradesh', address: { city: 'Kadapa', state: 'Andhra Pradesh', postcode: '516001' } };
      return route.fulfill({ json: data, headers: { 'access-control-allow-origin': '*' } });
    }
    if (url.hostname.endsWith('basemaps.cartocdn.com') || url.hostname.endsWith('tile.openstreetmap.org') || url.hostname === 'cdnjs.cloudflare.com') return route.fulfill({ contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+nmLsAAAAASUVORK5CYII=', 'base64') });
    if (url.pathname.startsWith('/socket.io/')) return route.abort();
    if (url.pathname === '/mock-media/preview.mp4') return route.fulfill({ status: 204 });
    if (!url.pathname.startsWith('/api/v1/') && url.origin !== new URL(site).origin) return route.abort();
    if (!url.pathname.startsWith('/api/v1/')) return route.continue();
    const endpoint = url.pathname.slice('/api/v1'.length);
    const cors = { 'access-control-allow-origin': route.request().headers().origin || new URL(site).origin, 'access-control-allow-credentials': 'true', 'access-control-allow-methods': 'GET, POST, PATCH, PUT, DELETE, OPTIONS', 'access-control-allow-headers': 'authorization, content-type', vary: 'Origin' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const json = (data: unknown) => route.fulfill({ json: { data }, headers: cors });
    if (endpoint === '/users/profile') return json(role === 'seller' ? { ...seller, shop: activeShop } : customer);
    if (endpoint === '/cart') return json(activeCart);
    if (endpoint === '/addresses') return json([activeAddress]);
    if (endpoint === '/seller/shop' || endpoint.startsWith('/seller/shop/')) return json(activeShop);
    if (endpoint === '/seller/dashboard') return json({ ...dashboard, shopName: activeShop.name, topProducts: [{ ...activeProduct, images: [] }] });
    if (endpoint === '/seller/earnings/weekly') return json({});
    if (endpoint === '/catalog/categories') return json(categories);
    if (endpoint === '/catalog/featured-videos') return json(featured);
    if (endpoint === '/catalog/today-offers') return json(offers);
    if (endpoint === '/catalog/products') return json({ data: products, meta: { total: 6, page: 1, limit: 20, totalPages: 1 } });
    if (endpoint === '/catalog/products/fixture-product') return json({ ...activeProduct, shop: activeShop });
    if (endpoint === '/catalog/seller/products/fixture-product') return json({ ...product, images: product.images.slice(0, 5) });
    if (endpoint === '/catalog/seller/products') return json([]);
    if (endpoint === '/location/nearby-shops') return json([activeShop]);
    if (endpoint === '/location/check-serviceability') return json({ serviceable: true, shopsCount: 1, maxDistance: 1, deliveryCharge: 0 });
    if (endpoint === '/orders/fixture-order') return json(order);
    if (endpoint === '/reviews/can-review') return json({ canReview: false });
    if (endpoint.startsWith('/reviews/product/')) return json({ reviews: [], total: 0, ratingBreakdown: [] });
    return json([]);
  });
}

async function openCheckoutPicker(page: Page) {
  await page.getByRole('button', { name: /pin location on map/i }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.leaflet-container')).toBeVisible();
  await expect(dialog.locator('.leaflet-tile').first()).toHaveAttribute('src', /basemaps\.cartocdn\.com/);
  return dialog;
}

async function goToOnboardingAddress(page: Page) {
  await expect(page.getByRole('heading', { name: 'Set Up Your Shop' })).toBeVisible();
  await page.locator('#name').fill(shop.name);
  await page.locator('#contactPhone').fill(phone);
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByRole('button', { name: 'Pin Your Shop Location' })).toBeVisible();
}

async function goToOnboardingDocuments(page: Page) {
  await goToOnboardingAddress(page);
  await page.locator('#address').fill('12 Railway Station Road');
  await page.locator('#pincode').fill('516001');
  await page.getByRole('button', { name: 'Pin Your Shop Location' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('.leaflet-container')).toBeVisible();
  await dialog.getByPlaceholder('Search for area, street...').fill('Railway Station Road');
  await dialog.getByRole('button', { name: 'Search location' }).click();
  await expect(dialog.getByText('Selected Location:')).toBeVisible();
  await dialog.getByRole('button', { name: 'Confirm Location' }).click();
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByText('Shop photo', { exact: true })).toBeVisible();
}

const scenarios = [
  { name: 'home', path: '/', role: 'guest', location: true, ready: async (page: Page) => {
    await expect(page.getByRole('heading', { name: 'Shop by Category' })).toBeVisible();
    await expect(page.locator('main a[href="/browse/groceries"]').first()).toBeVisible();
    await expect(page.getByRole('heading', { name: "Today's Offers" })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Watch & Shop' })).toBeVisible();
  } },
  { name: 'home without saved location', path: '/', role: 'guest', ready: async (page: Page) => {
    await expect(page.getByRole('heading', { name: 'Shop by Category' })).toBeVisible();
    await expect(page.locator('main a[href="/browse/groceries"]').first()).toBeVisible();
  } },
  { name: 'logo splash', path: '/', role: 'guest', splash: true, ready: async (page: Page) => {
    await expect(page.getByTestId('logo-splash')).toBeVisible();
    await expect(page.getByTestId('logo-splash').locator('img')).toBeVisible();
  } },
  { name: 'category', path: '/browse/groceries', role: 'guest', ready: async (page: Page) => {
    await expect(page.getByRole('heading', { name: 'Browse Products' })).toBeVisible();
    await expect(page.getByText(product.name, { exact: true }).first()).toBeVisible();
  } },
  { name: 'product', path: '/browse/groceries/product/fixture-product', role: 'guest', ready: async (page: Page) => {
    await expect(page.getByRole('heading', { name: product.name })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Specifications' })).toBeVisible();
  } },
  { name: 'product reviews', path: '/browse/groceries/product/fixture-product', role: 'guest', ready: async (page: Page) => {
    await expect(page.getByRole('heading', { name: product.name })).toBeVisible();
    await page.getByRole('tab', { name: /reviews/i }).click();
    await expect(page.getByText('No reviews yet. Be the first to review!')).toBeVisible();
  } },
  { name: 'product unbroken title', path: '/browse/groceries/product/fixture-product', role: 'guest', longText: true, ready: async (page: Page) => {
    await expect(page.getByRole('heading', { name: longProductName })).toBeVisible();
  } },
  { name: 'cart', path: '/cart', role: 'customer', cart: true, ready: async (page: Page) => {
    await expect(page.getByRole('heading', { name: /shopping cart/i })).toBeVisible();
    await expect(page.getByText(product.name, { exact: true })).toBeVisible();
  } },
  { name: 'checkout with address form open', path: '/checkout', role: 'customer', cart: true, ready: async (page: Page) => {
    await expect(page.getByRole('heading', { name: 'Delivery Address' })).toBeVisible();
    await expect(page.getByLabel('Full Name')).toBeVisible();
    await expect(page.getByText('Saved Addresses', { exact: true })).toBeVisible();
  } },
  { name: 'checkout unbroken saved address', path: '/checkout', role: 'customer', cart: true, longText: true, ready: async (page: Page) => {
    await expect(page.getByText('Saved Addresses', { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Delivery Address' })).toBeVisible();
  } },
  { name: 'delivery location modal', path: '/', role: 'guest', ready: async (page: Page) => {
    await page.waitForFunction(() => !!localStorage.getItem('localkart-auth'));
    await page.getByRole('button', { name: /set location/i }).first().click();
    await expect(page.getByRole('dialog').getByRole('heading', { name: 'Find Shops Near You' })).toBeVisible();
  } },
  { name: 'delivery location modal manual pincode', path: '/', role: 'guest', ready: async (page: Page) => {
    await page.waitForFunction(() => !!localStorage.getItem('localkart-auth'));
    await page.getByRole('button', { name: /set location/i }).first().click();
    await page.getByRole('button', { name: /enter pincode manually/i }).click();
    await expect(page.getByRole('dialog').getByRole('heading', { name: 'Enter your pincode' })).toBeVisible();
  } },
  { name: 'checkout delivery-location picker', path: '/checkout', role: 'customer', cart: true, ready: async (page: Page) => {
    await expect(page.getByRole('heading', { name: 'Delivery Address' })).toBeVisible();
    const dialog = await openCheckoutPicker(page);
    await expect(dialog.locator('.leaflet-control-attribution')).toContainText('© OpenStreetMap contributors, © CARTO');
  } },
  { name: 'checkout delivery-location picker with result', path: '/checkout', role: 'customer', cart: true, ready: async (page: Page) => {
    await expect(page.getByRole('heading', { name: 'Delivery Address' })).toBeVisible();
    const dialog = await openCheckoutPicker(page);
    await dialog.getByPlaceholder('Search for area, street...').fill('Railway Station Road');
    await dialog.getByRole('button', { name: 'Search location' }).click();
    await expect(dialog.getByText('Selected Location:')).toBeVisible();
  } },
  { name: 'login', path: '/login', role: 'guest', ready: async (page: Page) => {
    await expect(page.getByRole('heading', { name: 'Welcome Back' })).toBeVisible();
  } },
  { name: 'register', path: '/register', role: 'guest', ready: async (page: Page) => {
    await expect(page.getByLabel('Full Name')).toBeVisible();
    await expect(page.getByLabel('Confirm Password')).toBeVisible();
  } },
  { name: 'order tracking', path: '/orders/track?id=fixture-order', role: 'customer', ready: async (page: Page) => {
    await expect(page.getByRole('main').getByText('Live Tracking', { exact: true })).toBeVisible();
    await expect(page.locator('.leaflet-container')).toBeVisible();
    await expect(page.locator('.leaflet-control-attribution')).toContainText('© OpenStreetMap contributors, © CARTO');
  } },
  { name: 'seller dashboard', path: '/dashboard', role: 'seller', ready: async (page: Page) => {
    await expect(page.getByRole('heading', { name: 'Seller Dashboard' })).toBeVisible();
    await expect(page.getByText('Sales Overview')).toBeVisible();
    await expect(page.getByText('Recent Orders', { exact: true })).toBeVisible();
  } },
  { name: 'seller dashboard unbroken shop name', path: '/dashboard', role: 'seller', longText: true, ready: async (page: Page) => {
    await expect(page.getByRole('heading', { name: new RegExp(longShopName) })).toBeVisible();
  } },
  { name: 'seller product form', path: '/dashboard/products/new', role: 'seller', ready: async (page: Page) => {
    await expect(page.getByRole('heading', { name: 'Add New Product' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Create Product' })).toBeVisible();
  } },
  { name: 'seller product form variants', path: '/dashboard/products/new', role: 'seller', ready: async (page: Page) => {
    await expect(page.getByRole('heading', { name: 'Add New Product' })).toBeVisible();
    await page.getByRole('switch', { name: 'Use variants' }).click();
    await page.getByPlaceholder('Red, Blue, Black').fill('Red, Blue');
    await page.getByPlaceholder('S, M, L, XL').fill('S, M');
    await page.getByRole('button', { name: 'Generate combinations' }).click();
    await expect(page.getByRole('table')).toBeVisible();
  } },
  { name: 'seller edit product form', path: '/dashboard/products/fixture-product', role: 'seller', ready: async (page: Page) => {
    await expect(page.getByRole('heading', { name: 'Edit Product' })).toBeVisible();
    await expect(page.locator('#name')).toHaveValue(product.name);
  } },
  { name: 'seller shop settings', path: '/dashboard/shop-settings', role: 'seller', ready: async (page: Page) => {
    await expect(page.getByRole('heading', { name: 'Shop Settings' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Weekly Operating Hours' })).toBeVisible();
    await expect(page.locator('#name')).toHaveValue(shop.name);
  } },
  { name: 'seller shop settings picker', path: '/dashboard/shop-settings', role: 'seller', ready: async (page: Page) => {
    await expect(page.locator('#name')).toHaveValue(shop.name);
    await page.getByRole('button', { name: 'Update Shop Pin' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.locator('.leaflet-container')).toBeVisible();
  } },
  { name: 'seller onboarding', path: '/seller-onboarding', role: 'customer', ready: async (page: Page) => {
    await expect(page.getByRole('heading', { name: 'Set Up Your Shop' })).toBeVisible();
    await expect(page.getByLabel('Shop Name')).toBeVisible();
  } },
  { name: 'seller onboarding address', path: '/seller-onboarding', role: 'customer', ready: goToOnboardingAddress },
  { name: 'seller onboarding documents', path: '/seller-onboarding', role: 'customer', ready: goToOnboardingDocuments },
  { name: 'seller onboarding review', path: '/seller-onboarding', role: 'customer', ready: async (page: Page) => {
    await goToOnboardingDocuments(page);
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(page.getByRole('heading', { name: shop.name })).toBeVisible();
  } },
  { name: 'seller onboarding picker', path: '/seller-onboarding', role: 'customer', ready: async (page: Page) => {
    await goToOnboardingAddress(page);
    await page.getByRole('button', { name: 'Pin Your Shop Location' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.locator('.leaflet-container')).toBeVisible();
  } },
] as const;

async function expectLocalScroller(page: Page, selector: string, mustScroll = true) {
  const scroller = page.locator(selector).first();
  await expect(scroller).toBeVisible();
  const before = await scroller.evaluate((element) => ({ width: element.clientWidth, content: element.scrollWidth, overflow: getComputedStyle(element).overflowX }));
  expect(before.overflow).toMatch(/auto|scroll/);
  if (mustScroll) expect(before.content, `${selector} should scroll inside its own container`).toBeGreaterThan(before.width);
  if (before.content > before.width) {
    const moved = await scroller.evaluate((element) => { element.scrollLeft = Math.min(200, element.scrollWidth - element.clientWidth); return element.scrollLeft; });
    expect(moved).toBeGreaterThan(0);
    await scroller.evaluate((element) => { element.scrollLeft = 0; });
  }
}

async function geometry(page: Page) {
  return page.evaluate(() => {
    const viewport = window.innerWidth;
    const root = document.documentElement;
    const label = (element: Element) => {
      const tag = element.tagName.toLowerCase();
      const id = element.id ? `#${element.id}` : '';
      const classes = typeof element.className === 'string' ? element.className.trim().split(/\s+/).filter(Boolean).slice(0, 8).map((name) => `.${name}`).join('') : '';
      return `${tag}${id}${classes}`;
    };
    const ownText = (element: Element) => Array.from(element.childNodes).filter((node) => node.nodeType === Node.TEXT_NODE).map((node) => node.textContent?.trim()).filter(Boolean).join(' ').slice(0, 100);
    const elements = Array.from(document.querySelectorAll('*')).flatMap((element) => {
      const rect = element.getBoundingClientRect();
      if (rect.right <= viewport) return [];
      const style = getComputedStyle(element);
      let parent = element.parentElement;
      let clippedBy: string | null = null;
      let isMap = false;
      while (parent && parent !== root && parent !== document.body) {
        if (parent.classList.contains('leaflet-container')) isMap = true;
        const parentStyle = getComputedStyle(parent);
        if (!clippedBy && ['hidden', 'auto', 'scroll', 'clip'].includes(parentStyle.overflowX) && parent.getBoundingClientRect().right <= viewport + 0.5) clippedBy = label(parent);
        parent = parent.parentElement;
      }
      return [{ selector: label(element), text: ownText(element), right: Math.round(rect.right * 100) / 100, left: Math.round(rect.left * 100) / 100, width: Math.round(rect.width * 100) / 100, parent: element.parentElement ? label(element.parentElement) : null, clippedBy, isMap, display: style.display, position: style.position, minWidth: style.minWidth, overflowX: style.overflowX }];
    });
    const probes = Array.from(document.querySelectorAll('header > div, main > div, form#checkout-form, [role="dialog"] > div, .leaflet-container')).map((element) => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return { selector: label(element), left: Math.round(rect.left * 100) / 100, right: Math.round(rect.right * 100) / 100, width: Math.round(rect.width * 100) / 100, minWidth: style.minWidth, grid: style.gridTemplateColumns, flex: style.flex, padding: style.padding };
    }).filter((element) => element.width > 0);
    return { viewport, scrollWidth: root.scrollWidth, bodyScrollWidth: document.body.scrollWidth, viewportMeta: document.querySelector('meta[name="viewport"]')?.getAttribute('content'), rootOverflow: getComputedStyle(root).overflowX, bodyOverflow: getComputedStyle(document.body).overflowX, dialogOpen: !!document.querySelector('[role="dialog"]'), elements, probes };
  });
}

for (const width of widths) {
  for (const scenario of scenarios) {
    test(`${width}px: ${scenario.name}`, async ({ page }, testInfo) => {
      test.setTimeout(90_000);
      await page.setViewportSize({ width, height: heights[width] || 844 });
      await setup(page, scenario.role, { location: 'location' in scenario && scenario.location, cart: 'cart' in scenario && scenario.cart, splash: 'splash' in scenario && scenario.splash, longText: 'longText' in scenario && scenario.longText });
      await page.goto(scenario.path, { waitUntil: 'domcontentloaded' });
      await scenario.ready(page);
      await page.evaluate(() => document.fonts.ready.then(() => true));
      // Allow entry/resize transitions and Leaflet/ResponsiveContainer to settle; still assert actual page width.
      await page.waitForTimeout(scenario.name === 'logo splash' ? 0 : 400);
      const snapshot = await geometry(page);
      await testInfo.attach('overflow.json', { body: JSON.stringify(snapshot, null, 2), contentType: 'application/json' });
      if (process.env.OVERFLOW_REPORT_DIR) {
        const reportDir = path.resolve(process.env.OVERFLOW_REPORT_DIR);
        mkdirSync(reportDir, { recursive: true });
        writeFileSync(path.join(reportDir, `${width}-${scenario.name.replace(/[^a-z0-9]+/gi, '-')}.json`), JSON.stringify(snapshot, null, 2));
      }
      expect(snapshot.viewportMeta, 'rendered viewport meta').toMatch(/(?:^|,\s*)width=device-width(?:,|$)/i);
      expect(snapshot.viewportMeta, 'rendered initial scale').toMatch(/(?:^|,\s*)initial-scale=1(?:,|$)/i);
      expect(snapshot.rootOverflow, 'do not mask page overflow on html').not.toMatch(/hidden|clip/);
      if (!snapshot.dialogOpen) expect(snapshot.bodyOverflow, 'do not mask page overflow on body').not.toMatch(/hidden|clip/);
      expect(snapshot.scrollWidth, `${scenario.name}: ${JSON.stringify(snapshot.elements.filter((element) => !element.clippedBy).slice(0, 15))}`).toBeLessThanOrEqual(snapshot.viewport);
      expect(snapshot.bodyScrollWidth, 'body should not exceed the viewport either').toBeLessThanOrEqual(snapshot.viewport);
      if (scenario.name === 'home') await expectLocalScroller(page, 'main .no-scrollbar');
      if (scenario.name === 'category') await expectLocalScroller(page, 'main .scrollbar-hide');
      if (scenario.name === 'product') await expectLocalScroller(page, 'main .scrollbar-hide');
      if (scenario.name === 'seller product form variants') await expectLocalScroller(page, 'main div.overflow-x-auto', false);
      if (snapshot.dialogOpen) {
        const dialog = page.getByRole('dialog');
        await expect(dialog).toBeVisible();
        const box = await dialog.boundingBox();
        expect(box).not.toBeNull();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(snapshot.viewport);
      }
      if (snapshot.probes.some((probe) => probe.selector.includes('leaflet-container'))) {
        const map = page.locator('.leaflet-container').first();
        const box = await map.boundingBox();
        expect(box).not.toBeNull();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(snapshot.viewport);
        await expect(map).toHaveCSS('overflow-x', 'hidden');
      }
      if (scenario.name === 'logo splash') {
        const logo = page.getByTestId('logo-splash').locator('img');
        const box = await logo.boundingBox();
        expect(box).not.toBeNull();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(snapshot.viewport);
      }
    });
  }
}
