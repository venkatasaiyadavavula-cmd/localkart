'use client';

import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { isWaitingForSeller, sellerRejectionMessage } from '@/lib/order-seller-reasons';

export function CustomerOrderStatus({ status, reason, cancellationReason, showMessage = true }: { status: string; reason?: string | null; cancellationReason?: string | null; showMessage?: boolean }) {
  if (isWaitingForSeller(status)) return <p className="rounded-xl bg-amber-50 p-3 text-sm font-semibold text-amber-900">Waiting for the seller to accept or reject your order.</p>;
  if (status === 'confirmed') return <p className="rounded-xl bg-blue-50 p-3 text-sm font-semibold text-blue-900">The seller accepted your order.</p>;
  if (status === 'processing' || status === 'ready_for_pickup') return <p className="rounded-xl bg-violet-50 p-3 text-sm font-semibold text-violet-900">Your order is being prepared.</p>;
  if (status === 'cancelled') return <p className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-800">{cancellationReason || (reason === 'SELLER_NO_RESPONSE' ? 'The seller did not respond in time. This order was cancelled.' : 'This order was cancelled.')}</p>;
  if (status === 'rejected') return <div className="space-y-2 rounded-xl bg-red-50 p-3">{showMessage && <p className="text-sm font-semibold text-red-800">{sellerRejectionMessage(reason)}</p>}<Button asChild variant="outline"><Link href="/browse">Browse similar products</Link></Button></div>;
  if (status === 'cancelled' && reason === 'SELLER_NO_RESPONSE') return <div className="space-y-2 rounded-xl bg-red-50 p-3">{showMessage && <p className="text-sm font-semibold text-red-800">Seller did not respond in time.</p>}<Button asChild variant="outline"><Link href="/browse">Browse similar products</Link></Button></div>;
  return null;
}

export function DeliveryCode({ code }: { code?: string }) {
  if (!code) return null;
  return <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4"><p className="text-sm font-semibold text-emerald-900">Delivery Code</p><p className="mt-1 text-2xl font-black tracking-[0.25em] text-emerald-800">{code}</p><p className="mt-2 text-xs text-emerald-800">share this code with the delivery person only when you receive your order.</p></div>;
}
