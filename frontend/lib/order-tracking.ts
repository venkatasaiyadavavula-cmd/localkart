import {
  CheckCircle2,
  Package,
  Store,
  Truck,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react';
import type { OrderStatus } from '@/types/order';
import { sellerRejectionMessage } from '@/lib/order-seller-reasons';

export interface TrackingStep {
  key: OrderStatus;
  label: string;
  subtitle: string;
  icon: LucideIcon;
  color: string;
}

export const TRACKING_STEPS: TrackingStep[] = [
  {
    key: 'waiting_for_seller',
    label: 'Waiting for seller',
    subtitle: 'The seller will accept or reject your order',
    icon: ShieldCheck,
    color: '#F59E0B',
  },
  {
    key: 'confirmed',
    label: 'Order Confirmed',
    subtitle: 'Your order is confirmed.',
    icon: CheckCircle2,
    color: '#3D5AF1',
  },
  {
    key: 'processing',
    label: 'Being Prepared',
    subtitle: 'Your items are being packed',
    icon: Package,
    color: '#8B5CF6',
  },
  {
    key: 'ready_for_pickup',
    label: 'Ready for Pickup',
    subtitle: 'Delivery partner picking up',
    icon: Store,
    color: '#6366F1',
  },
  {
    key: 'out_for_delivery',
    label: 'Out for Delivery',
    subtitle: 'On the way to you',
    icon: Truck,
    color: '#059669',
  },
  {
    key: 'delivered',
    label: 'Delivered',
    subtitle: 'Enjoy your order!',
    icon: CheckCircle2,
    color: '#10B981',
  },
];

const STATUS_INDEX: Record<string, number> = Object.fromEntries(
  TRACKING_STEPS.map((s, i) => [s.key, i]),
);

export function getTrackingStepIndex(status: string): number {
  if (status === 'cancelled' || status === 'rejected' || status === 'return_requested' || status === 'returned') {
    return -1;
  }
  return STATUS_INDEX[status === 'pending_otp' ? 'waiting_for_seller' : status] ?? -1;
}

export function getTrackingProgress(status: string): number {
  const idx = getTrackingStepIndex(status);
  if (idx < 0) return 0;
  return Math.round(((idx + 1) / TRACKING_STEPS.length) * 100);
}

export function getStatusHeadline(status: string, reason?: string | null): { title: string; subtitle: string } {
  const map: Record<string, { title: string; subtitle: string }> = {
    pending_otp: { title: 'Waiting for seller', subtitle: 'The seller will accept or reject your order.' },
    waiting_for_seller: { title: 'Waiting for seller', subtitle: 'The seller will accept or reject your order.' },
    confirmed: { title: "Seller accepted your order. It's on the way.", subtitle: 'Your order is confirmed.' },
    rejected: { title: sellerRejectionMessage(reason), subtitle: 'Browse similar products to find another option.' },
    processing: { title: 'Preparing Your Order', subtitle: 'Items are being carefully packed' },
    ready_for_pickup: { title: 'Ready for Pickup', subtitle: 'Delivery partner is on the way to shop' },
    out_for_delivery: { title: 'On the Way!', subtitle: 'Your order is heading to you' },
    delivered: { title: 'Delivered!', subtitle: 'Thank you for shopping with LocalKart' },
    cancelled: reason === 'SELLER_NO_RESPONSE'
      ? { title: 'Seller did not respond in time.', subtitle: 'This order was cancelled. No payment was taken.' }
      : { title: 'Order Cancelled', subtitle: 'This order was cancelled' },
  };
  return map[status] ?? { title: 'Tracking Order', subtitle: 'Live updates below' };
}

export const ACTIVE_TRACK_STATUSES = [
  'pending_otp',
  'waiting_for_seller',
  'confirmed',
  'processing',
  'ready_for_pickup',
  'out_for_delivery',
] as const;

export function canTrackLive(status: string): boolean {
  return ACTIVE_TRACK_STATUSES.includes(status as (typeof ACTIVE_TRACK_STATUSES)[number]);
}
