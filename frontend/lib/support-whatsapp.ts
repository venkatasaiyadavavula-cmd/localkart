/** Runtime-only, public support number; never fall back to a different contact. */
export function getSupportWhatsAppUrl(value?: string | null): string | null {
  const raw = value?.trim() ?? '';
  if (!raw) return null;
  const normalized = raw.replace(/^https?:\/\/wa\.me\//i, '').replace(/[\s()+.-]/g, '');
  if (!/^\d{7,15}$/.test(normalized)) return null;
  return `https://wa.me/${normalized}`;
}

export function getRuntimeSupportWhatsAppUrl(): string | null {
  // NEXT_PUBLIC_SUPPORT_WHATSAPP is intentionally read dynamically on the server.
  // Direct static NEXT_PUBLIC references are inlined by Next at build time.
  const key = 'NEXT_PUBLIC_SUPPORT_WHATSAPP';
  return getSupportWhatsAppUrl(Reflect.get(process.env, key));
}
