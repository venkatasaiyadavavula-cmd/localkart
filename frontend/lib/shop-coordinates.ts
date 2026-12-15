export function toShopCoordinate(value: unknown, axis: 'latitude' | 'longitude'): number | undefined {
  if (typeof value !== 'number' && typeof value !== 'string') return undefined;
  if (typeof value === 'string' && !value.trim()) return undefined;
  const number = Number(value);
  const limit = axis === 'latitude' ? 90 : 180;
  return Number.isFinite(number) && Math.abs(number) <= limit ? number : undefined;
}

export function toShopLocation(latitude: unknown, longitude: unknown): { lat: number; lng: number } | undefined {
  const lat = toShopCoordinate(latitude, 'latitude');
  const lng = toShopCoordinate(longitude, 'longitude');
  return lat !== undefined && lng !== undefined ? { lat, lng } : undefined;
}
