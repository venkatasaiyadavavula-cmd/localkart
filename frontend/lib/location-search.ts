export function buildLocationSearchQuery(query: string, city?: string, state?: string): string {
  const text = query.trim();
  if (!text) return '';
  if (text.includes(',')) return text;
  const contextCity = (city ?? 'Kadapa').trim();
  const contextState = (state ?? 'Andhra Pradesh').trim();
  const lower = text.toLowerCase();
  const parts = [text];
  if (contextCity && !lower.includes(contextCity.toLowerCase())) parts.push(contextCity);
  if (contextState && !lower.includes(contextState.toLowerCase())) parts.push(contextState);
  return parts.join(', ');
}

export function locationSearchError(status?: number): string {
  if (status === 429) return 'Location search is busy. Try again shortly or tap a point on the map.';
  if (status && status >= 500) return 'Location search is unavailable. Try again or tap a point on the map.';
  return 'Could not search for that location. Try again or tap a point on the map.';
}
