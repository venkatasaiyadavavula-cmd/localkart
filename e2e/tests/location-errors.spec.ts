import { test, expect, type Page } from '@playwright/test';

// All API, geocode and tile responses are mocked; these tests never need production.
test.use({ baseURL: process.env.SITE_URL || 'http://127.0.0.1:3000', viewport: { width: 390, height: 844 } });

type Mode = 'success' | 'denied' | 'unavailable' | 'timeout' | 'pending' | 'late-success';

async function setup(page: Page, mode: Mode, checkout = false) {
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname === 'nominatim.openstreetmap.org') {
      const reverse = url.pathname.endsWith('/reverse');
      const city = url.searchParams.get('lat')?.startsWith('17.') ? 'Visakhapatnam' : 'Kadapa';
      const data = reverse
        ? { display_name: `${city}, Andhra Pradesh`, address: { city, state: 'Andhra Pradesh', postcode: city === 'Kadapa' ? '516001' : '530001' } }
        : [{ lat: '14.4673', lon: '78.8242', display_name: 'Kadapa, Andhra Pradesh', address: { city: 'Kadapa', state: 'Andhra Pradesh' } }];
      return route.fulfill({ json: data, headers: { 'access-control-allow-origin': '*' } });
    }
    if (url.pathname.startsWith('/api/v1/')) {
      const data = url.pathname.endsWith('/location/check-serviceability')
        ? { serviceable: true, shopsCount: 1, maxDistance: 1, deliveryCharge: 0 }
        : url.pathname.endsWith('/orders/mock-order')
          ? { id: 'mock-order', orderNumber: 'MOCK', status: 'confirmed', items: [], deliveryAddress: { name: 'Mock', address: 'Mock Street', city: 'Kadapa', latitude: 14.4673, longitude: 78.8242 }, shop: { name: 'Mock Shop', latitude: 14.47, longitude: 78.83 } }
          : [];
      return route.fulfill({ json: { data }, headers: { 'access-control-allow-origin': '*' } });
    }
    if (url.pathname.startsWith('/socket.io/')) return route.abort();
    if (url.hostname === '127.0.0.1' || url.hostname === 'localhost') return route.continue();
    if (url.hostname.endsWith('basemaps.cartocdn.com') || url.hostname.endsWith('tile.openstreetmap.org') || url.hostname === 'cdnjs.cloudflare.com') {
      return route.fulfill({ status: 204 });
    }
    return route.abort();
  });

  await page.addInitScript(({ mode, checkout }) => {
    if (checkout) {
      localStorage.setItem('localkart-auth', JSON.stringify({ state: { user: { id: 'mock', name: 'Mock', phone: '9000000000', role: 'customer', isPhoneVerified: true }, isAuthenticated: true }, version: 0 }));
      localStorage.setItem('localkart-cart', JSON.stringify({ state: { items: [{ productId: 'mock', shopId: 'mock', shopName: 'Mock', name: 'Mock', price: 10, quantity: 1, image: null }], totalItems: 1, totalAmount: 10 }, version: 0 }));
    }
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: {
      getCurrentPosition(success: PositionCallback, failure: PositionErrorCallback) {
        if (mode === 'pending') return;
        if (mode === 'late-success') {
          (window as Window & { __finishLateGeo?: () => void }).__finishLateGeo = () => {
            success({ coords: { latitude: 17.6868, longitude: 83.2185 } } as GeolocationPosition);
          };
          return;
        }
        if (mode === 'success') {
          success({ coords: { latitude: 17.6868, longitude: 83.2185 } } as GeolocationPosition);
          return;
        }
        const code = mode === 'denied' ? 1 : mode === 'unavailable' ? 2 : 3;
        failure({ code } as GeolocationPositionError);
      },
    } });
  }, { mode, checkout });
}

async function openHeader(page: Page) {
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.waitForFunction(() => !!localStorage.getItem('localkart-auth'));
  await page.getByRole('button', { name: /set location/i }).first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
}

test('denied header detection explains Android and browser permissions and allows manual pincode and closing', async ({ page }) => {
  await setup(page, 'denied');
  await openHeader(page);
  await page.getByRole('button', { name: /detect my location/i }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText(/permission was denied.*Android.*LocalKart.*browser/i);
  await page.getByRole('button', { name: /^enter pincode$/i }).click();
  await page.locator('#pincode').fill('516001');
  await page.getByRole('button', { name: /^set location$/i }).click();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('localkart-location') || '{}').state?.location?.pincode)).toBe('516001');
  await page.getByRole('button', { name: /continue shopping/i }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await page.getByRole('button', { name: /delivering to/i }).first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button', { name: /^close$/i }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
});

for (const [mode, message] of [['unavailable', /turn on device location/i], ['timeout', /timed out/i]] as const) {
  test(`${mode} header detection is visible and keeps pincode available`, async ({ page }) => {
    await setup(page, mode);
    await openHeader(page);
    await page.getByRole('button', { name: /detect my location/i }).click();
    await expect(page.getByRole('dialog').getByRole('alert')).toContainText(message);
    await page.getByRole('button', { name: /enter pincode manually/i }).click();
    await expect(page.locator('#pincode')).toBeVisible();
  });
}

test('manual pincode is available while a WebView callback is still pending', async ({ page }) => {
  await setup(page, 'pending');
  await openHeader(page);
  await page.getByRole('button', { name: /detect my location/i }).click();
  await expect(page.getByRole('heading', { name: /detecting your location/i })).toBeVisible();
  await page.getByRole('button', { name: /enter pincode manually/i }).click();
  await expect(page.locator('#pincode')).toBeVisible();
});

test('a late GPS result does not overwrite a manual pincode selection', async ({ page }) => {
  await setup(page, 'late-success');
  await openHeader(page);
  await page.getByRole('button', { name: /detect my location/i }).click();
  await page.getByRole('button', { name: /enter pincode manually/i }).click();
  await page.locator('#pincode').fill('516001');
  await page.getByRole('button', { name: /^set location$/i }).click();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('localkart-location') || '{}').state?.location?.source)).toBe('manual');
  await page.evaluate(() => (window as Window & { __finishLateGeo?: () => void }).__finishLateGeo?.());
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('localkart-location') || '{}').state?.location?.latitude)).toBe(14.4673);
});

test('successful header detection persists GPS immediately and updates the header', async ({ page }) => {
  await setup(page, 'success');
  await openHeader(page);
  await page.getByRole('button', { name: /detect my location/i }).click();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('localkart-location') || '{}').state?.location?.latitude)).toBe(17.6868);
  await page.getByRole('button', { name: /continue shopping/i }).click();
  await expect(page.getByRole('button', { name: /delivering to/i }).first()).toContainText(/visakhapatnam/i);
});

test('the shared checkout/shop picker exposes GPS errors and supports manual map selection', async ({ page }) => {
  await setup(page, 'denied', true);
  await page.goto('/checkout', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /pin location on map/i }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: /use current location/i }).click();
  await expect(dialog.getByRole('alert')).toContainText(/permission was denied.*search for an area/i);
  const map = dialog.locator('.leaflet-container');
  await expect(map).toBeVisible();
  await expect(map.locator('.leaflet-control-attribution')).toContainText('© OpenStreetMap contributors, © CARTO');
  const tile = map.locator('img.leaflet-tile').first();
  await expect(tile).toHaveAttribute('src', /basemaps\.cartocdn\.com/);
  const tileUrl = new URL((await tile.getAttribute('src'))!);
  expect(tileUrl.searchParams.get('key')).toBe(process.env.NEXT_PUBLIC_CARTO_BASEMAPS_KEY?.trim() || null);
  await map.click({ position: { x: 95, y: 100 } });
  await dialog.getByRole('button', { name: /confirm location/i }).click();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('localkart-location') || '{}').state?.location?.source)).toBe('manual');
});

test('the shared picker recenters on GPS coordinates far from its default', async ({ page }) => {
  await setup(page, 'success', true);
  await page.goto('/checkout', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /pin location on map/i }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: /use current location/i }).click();
  await expect(dialog.getByText('Selected Location:')).toBeVisible();
  await expect.poll(() => dialog.evaluate((element) => {
    const map = element.querySelector('.leaflet-container')?.getBoundingClientRect();
    const marker = element.querySelector('.leaflet-marker-icon')?.getBoundingClientRect();
    if (!map || !marker) return false;
    return marker.left >= map.left && marker.right <= map.right && marker.top >= map.top && marker.bottom <= map.bottom;
  })).toBe(true);
  await dialog.getByRole('button', { name: /confirm location/i }).click();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('localkart-location') || '{}').state?.location?.latitude)).toBe(17.6868);
});

test('live tracking uses CARTO tiles and keeps attribution clear of the map overlay', async ({ page }) => {
  await setup(page, 'success', true);
  const tiles: string[] = [];
  const warnings: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.hostname.endsWith('basemaps.cartocdn.com')) tiles.push(url.href);
  });
  page.on('console', (message) => {
    if (message.type() === 'warning' && message.text().includes('NEXT_PUBLIC_CARTO_BASEMAPS_KEY')) warnings.push(message.text());
  });
  await page.goto('/orders/track?id=mock-order', { waitUntil: 'domcontentloaded' });
  const map = page.locator('.leaflet-container');
  await expect(map).toBeVisible();
  await map.scrollIntoViewIfNeeded();
  const attribution = map.locator('.leaflet-control-attribution');
  await expect(attribution).toContainText('© OpenStreetMap contributors, © CARTO');
  await expect(attribution.getByRole('link', { name: 'CARTO' })).toBeVisible();
  await expect.poll(() => tiles.length).toBeGreaterThan(0);
  expect(tiles.every((tile) => new URL(tile).pathname.startsWith('/rastertiles/voyager/'))).toBe(true);
  const key = process.env.NEXT_PUBLIC_CARTO_BASEMAPS_KEY?.trim();
  if (key) {
    expect(tiles.every((tile) => new URL(tile).searchParams.get('key') === key)).toBe(true);
    expect(warnings).toHaveLength(0);
  } else {
    expect(tiles.every((tile) => !new URL(tile).searchParams.has('key'))).toBe(true);
    expect(warnings).toHaveLength(1);
  }
  const overlay = page.getByText('Shop & your location · Live GPS activates when out for delivery').locator('..');
  await expect(overlay).toBeVisible();
  const attributionBox = await attribution.boundingBox();
  const overlayBox = await overlay.boundingBox();
  expect(attributionBox && overlayBox && attributionBox.y >= overlayBox.y + overlayBox.height).toBe(true);
});
