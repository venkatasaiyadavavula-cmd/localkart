export interface Coordinates {
  latitude: number;
  longitude: number;
}

export type GeolocationFailureCode = 'permission-denied' | 'unavailable' | 'timeout' | 'unsupported' | 'failed';

const messages: Record<GeolocationFailureCode, string> = {
  'permission-denied': 'Location permission was denied. On Android, allow Location in Settings → Apps → LocalKart → Permissions. In a browser, allow Location for this site in site settings.',
  unavailable: 'Location is unavailable. Turn on device Location (GPS), check your connection or move to an open area, then retry.',
  timeout: 'Location detection timed out. Make sure device Location (GPS) is on and try again.',
  unsupported: 'Location detection is not supported here. Use a browser that supports location or a secure HTTPS connection.',
  failed: 'Could not detect your location. Please try again.',
};

const DEFAULT_TIMEOUT = 15_000;

export const LOCATION_OPTIONS: PositionOptions = {
  enableHighAccuracy: true,
  timeout: DEFAULT_TIMEOUT,
  maximumAge: 0,
};

export class GeolocationFailure extends Error {
  constructor(readonly code: GeolocationFailureCode) {
    super(messages[code]);
    this.name = 'GeolocationFailure';
  }
}

export function toGeolocationFailure(error: unknown): GeolocationFailure {
  if (error instanceof GeolocationFailure) return error;
  if (typeof error === 'string' && Object.prototype.hasOwnProperty.call(messages, error)) {
    return new GeolocationFailure(error as GeolocationFailureCode);
  }
  if (typeof error === 'object' && error !== null) {
    if ('code' in error) {
      if (error.code === 1) return new GeolocationFailure('permission-denied');
      if (error.code === 2) return new GeolocationFailure('unavailable');
      if (error.code === 3) return new GeolocationFailure('timeout');
      if (typeof error.code === 'string' && Object.prototype.hasOwnProperty.call(messages, error.code)) {
        return new GeolocationFailure(error.code as GeolocationFailureCode);
      }
    }
    if ('name' in error && error.name === 'NotAllowedError') return new GeolocationFailure('permission-denied');
    if ('name' in error && error.name === 'SecurityError') return new GeolocationFailure('unsupported');
  }
  return new GeolocationFailure('failed');
}

export function geolocationErrorMessage(error: unknown, fallback = 'You can select a location manually instead.'): string {
  const failure = toGeolocationFailure(error);
  return `${failure.message} ${fallback}`.trim();
}

/** One bounded, typed request shared by the header, map picker and delivery tracking. */
export function requestCurrentLocation(
  geolocation: Geolocation | null | undefined = typeof navigator === 'undefined' ? undefined : navigator.geolocation,
  options: PositionOptions = LOCATION_OPTIONS,
): Promise<Coordinates> {
  if (!geolocation) return Promise.reject(new GeolocationFailure('unsupported'));

  return new Promise<Coordinates>((resolve, reject) => {
    let settled = false;
    const timeout = options.timeout ?? DEFAULT_TIMEOUT;
    const finish = (error: GeolocationFailure | null, coords?: Coordinates) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else if (coords) resolve(coords);
    };
    // A fallback watchdog also covers WebViews that never call the browser error callback.
    const timer = setTimeout(() => finish(new GeolocationFailure('timeout')), timeout + 1_000);

    try {
      geolocation.getCurrentPosition(
        (position) => {
          const latitude = position?.coords?.latitude;
          const longitude = position?.coords?.longitude;
          if (typeof latitude !== 'number' || typeof longitude !== 'number' || !Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
            finish(new GeolocationFailure('failed'));
            return;
          }
          finish(null, { latitude, longitude });
        },
        (error) => finish(toGeolocationFailure(error)),
        options,
      );
    } catch (error) {
      finish(toGeolocationFailure(error));
    }
  }).catch((error: unknown) => {
    const failure = toGeolocationFailure(error);
    if (options.enableHighAccuracy && (failure.code === 'unavailable' || failure.code === 'timeout')) {
      // Android 12+ approximate permission may only provide network/Wi-Fi coordinates.
      return requestCurrentLocation(geolocation, {
        ...options,
        enableHighAccuracy: false,
        timeout: Math.min(options.timeout ?? DEFAULT_TIMEOUT, 5_000),
      });
    }
    throw failure;
  });
}
