export const SELLER_ORDER_TABS = [
  { label: 'New', value: 'new' },
  { label: 'Preparing', value: 'preparing' },
  { label: 'Out for delivery', value: 'out_for_delivery' },
  { label: 'Done', value: 'done' },
  { label: 'All', value: 'all' },
] as const;

export type SellerOrderStage = 'new' | 'preparing' | 'out_for_delivery' | 'done' | 'all';

export function sellerOrderStage(status: string): Exclude<SellerOrderStage, 'all'> | null {
  if (status === 'pending_otp' || status === 'waiting_for_seller') return 'new';
  if (status === 'confirmed' || status === 'processing' || status === 'ready_for_pickup') return 'preparing';
  if (status === 'out_for_delivery') return 'out_for_delivery';
  if (status === 'delivered') return 'done';
  return null;
}

export function sellerOrderTabMatches(tab: SellerOrderStage, status: string): boolean {
  return tab === 'all' || sellerOrderStage(status) === tab;
}

export function sellerOrderAction(status: string): 'accept_or_reject' | 'out_for_delivery' | 'mark_delivered' | null {
  const stage = sellerOrderStage(status);
  if (stage === 'new') return 'accept_or_reject';
  if (stage === 'preparing') return 'out_for_delivery';
  if (stage === 'out_for_delivery') return 'mark_delivered';
  return null;
}
