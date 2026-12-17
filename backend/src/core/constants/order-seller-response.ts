export const SELLER_RESPONSE_MINUTES = 20;
export const MAX_WAITING_ORDERS_PER_CUSTOMER = 3;

export enum SellerOrderReasonCode {
  OUT_OF_STOCK = 'OUT_OF_STOCK',
  PRODUCT_UNAVAILABLE = 'PRODUCT_UNAVAILABLE',
  VARIANT_UNAVAILABLE = 'VARIANT_UNAVAILABLE',
  SHOP_CLOSED = 'SHOP_CLOSED',
  CANNOT_DELIVER_HERE = 'CANNOT_DELIVER_HERE',
  PRICE_OR_LISTING_ERROR = 'PRICE_OR_LISTING_ERROR',
  TOO_MANY_ORDERS = 'TOO_MANY_ORDERS',
  OTHER = 'OTHER',
  SELLER_NO_RESPONSE = 'SELLER_NO_RESPONSE',
}

export const SELLER_REJECTION_REASONS = [
  SellerOrderReasonCode.OUT_OF_STOCK,
  SellerOrderReasonCode.PRODUCT_UNAVAILABLE,
  SellerOrderReasonCode.VARIANT_UNAVAILABLE,
  SellerOrderReasonCode.SHOP_CLOSED,
  SellerOrderReasonCode.CANNOT_DELIVER_HERE,
  SellerOrderReasonCode.PRICE_OR_LISTING_ERROR,
  SellerOrderReasonCode.TOO_MANY_ORDERS,
  SellerOrderReasonCode.OTHER,
] as const;

export function isSellerRejectionReason(value: unknown): value is (typeof SELLER_REJECTION_REASONS)[number] {
  return typeof value === 'string' && (SELLER_REJECTION_REASONS as readonly string[]).includes(value);
}

export function sellerResponseDeadline(now = new Date()): Date {
  return new Date(now.getTime() + SELLER_RESPONSE_MINUTES * 60 * 1000);
}
