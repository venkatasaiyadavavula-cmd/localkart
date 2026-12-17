export const SELLER_RESPONSE_MINUTES = 20;

export const SELLER_REJECTION_REASONS = [
  'OUT_OF_STOCK',
  'PRODUCT_UNAVAILABLE',
  'VARIANT_UNAVAILABLE',
  'SHOP_CLOSED',
  'CANNOT_DELIVER_HERE',
  'PRICE_OR_LISTING_ERROR',
  'TOO_MANY_ORDERS',
  'OTHER',
] as const;

export type SellerRejectionReason = (typeof SELLER_REJECTION_REASONS)[number];
export type SellerOrderReason = SellerRejectionReason | 'SELLER_NO_RESPONSE';

/** Single English label map shared by seller options and customer order/tracking screens. */
export const SELLER_ORDER_REASON_LABELS: Record<SellerOrderReason, string> = {
  OUT_OF_STOCK: 'Out of stock',
  PRODUCT_UNAVAILABLE: 'Product unavailable',
  VARIANT_UNAVAILABLE: 'Variant unavailable',
  SHOP_CLOSED: 'Shop closed',
  CANNOT_DELIVER_HERE: 'Cannot deliver here',
  PRICE_OR_LISTING_ERROR: 'Price or listing error',
  TOO_MANY_ORDERS: 'Too many orders',
  OTHER: 'The seller could not fulfil this order.',
  SELLER_NO_RESPONSE: 'Seller did not respond in time.',
};

export function sellerRejectionMessage(reason?: string | null): string {
  if (reason === 'OTHER') return 'Seller rejected your order: The seller could not fulfil this order. No payment was taken.';
  if (reason && (SELLER_REJECTION_REASONS as readonly string[]).includes(reason)) return `Seller rejected your order: ${SELLER_ORDER_REASON_LABELS[reason as SellerOrderReason]}. No payment was taken.`;
  return 'Seller rejected your order. No payment was taken.';
}

export function isWaitingForSeller(status?: string): boolean {
  return status === 'waiting_for_seller' || status === 'pending_otp';
}
