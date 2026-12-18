import {
  CheckCircle2,
  Package,
  ShieldCheck,
  Truck,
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
  { key: 'waiting_for_seller', label: 'Order placed', subtitle: 'Waiting for the seller to respond', icon: ShieldCheck, color: '#F59E0B' },
  { key: 'confirmed', label: 'Accepted', subtitle: 'The seller accepted your order', icon: CheckCircle2, color: '#3D5AF1' },
  { key: 'processing', label: 'Preparing', subtitle: 'Your items are being packed', icon: Package, color: '#8B5CF6' },
  { key: 'out_for_delivery', label: 'Out for delivery', subtitle: 'Your order is on its way', icon: Truck, color: '#059669' },
  { key: 'delivered', label: 'Delivered', subtitle: 'Your order was delivered', icon: CheckCircle2, color: '#10B981' },
];

const STATUS_INDEX: Record<string, number> = Object.fromEntries(
  TRACKING_STEPS.map((step, index) => [step.key, index]),
);
STATUS_INDEX.pending_otp = 0;
STATUS_INDEX.ready_for_pickup = 2;

export function getTrackingStepIndex(status: string): number {
  if (status === 'cancelled' || status === 'rejected' || status === 'return_requested' || status === 'returned') return -1;
  return STATUS_INDEX[status] ?? -1;
}

export function getTrackingProgress(status: string): number {
  const idx = getTrackingStepIndex(status);
  if (idx < 0) return 0;
  return Math.round(((idx + 1) / TRACKING_STEPS.length) * 100);
}

export function getStatusHeadline(status: string, reason?: string | null): { title: string; subtitle: string } {
  const map: Record<string, { title: string; subtitle: string }> = {
    pending_otp: { title: 'Order placed', subtitle: 'Waiting for the seller to respond.' },
    waiting_for_seller: { title: 'Order placed', subtitle: 'Waiting for the seller to respond.' },
    confirmed: { title: 'Accepted', subtitle: 'The seller accepted your order.' },
    rejected: { title: sellerRejectionMessage(reason), subtitle: 'This order will not be delivered.' },
    processing: { title: 'Preparing', subtitle: 'Your items are being packed.' },
    ready_for_pickup: { title: 'Preparing', subtitle: 'Your order is ready for the delivery partner.' },
    out_for_delivery: { title: 'Out for delivery', subtitle: 'Your order is on its way.' },
    delivered: { title: 'Delivered', subtitle: 'Your order was delivered.' },
    cancelled: reason === 'SELLER_NO_RESPONSE'
      ? { title: 'Order cancelled', subtitle: 'The seller did not respond in time. No payment was taken.' }
      : { title: 'Order cancelled', subtitle: 'This order will not be delivered.' },
  };
  return map[status] ?? { title: 'Order status', subtitle: 'See the latest update below.' };
}

export const ACTIVE_TRACK_STATUSES = [
  'pending_otp', 'waiting_for_seller', 'confirmed', 'processing', 'ready_for_pickup', 'out_for_delivery',
] as const;

export function canTrackLive(status: string): boolean {
  return ACTIVE_TRACK_STATUSES.includes(status as (typeof ACTIVE_TRACK_STATUSES)[number]);
}
