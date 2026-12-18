/** Collapse exact repeated comma-separated components found in legacy saved addresses. */
export function formatSavedAddress(value?: string | null): string {
  const seen = new Set<string>();
  return (value ?? '').split(',').map((part) => part.trim()).filter((part) => {
    if (!part) return false;
    const key = part.normalize('NFKC').toLocaleLowerCase('en-IN').replace(/\s+/g, ' ');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).join(', ');
}
