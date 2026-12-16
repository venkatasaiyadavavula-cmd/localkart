const VOYAGER_TILE_URL = 'https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png';

export const CARTO_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>, &copy; <a href="https://carto.com/attributions">CARTO</a>';

const warningState = globalThis as typeof globalThis & { __localkartCartoKeyWarning?: boolean };

/** Shared by raster maps; also accepts a CARTO style URL if a vector map is added later. */
export function getCartoTileUrl(url = VOYAGER_TILE_URL): string {
  const key = process.env.NEXT_PUBLIC_CARTO_BASEMAPS_KEY?.trim();
  if (!key) {
    if (!warningState.__localkartCartoKeyWarning) {
      warningState.__localkartCartoKeyWarning = true;
      // Next's production removeConsole strips direct console.warn calls, but not globalThis.console.warn.
      globalThis.console.warn('NEXT_PUBLIC_CARTO_BASEMAPS_KEY is empty; CARTO basemap tiles may show a watermark.');
    }
    return url;
  }

  const hashIndex = url.indexOf('#');
  const base = hashIndex === -1 ? url : url.slice(0, hashIndex);
  const hash = hashIndex === -1 ? '' : url.slice(hashIndex);
  const encoded = encodeURIComponent(key);
  if (/[?&]key=/.test(base)) return `${base.replace(/([?&]key=)[^&]*/, `$1${encoded}`)}${hash}`;
  const separator = base.includes('?') ? (/[?&]$/.test(base) ? '' : '&') : '?';
  return `${base}${separator}key=${encoded}${hash}`;
}
