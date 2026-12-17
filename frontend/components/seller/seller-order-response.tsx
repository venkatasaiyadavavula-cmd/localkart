'use client';

import { useEffect, useState } from 'react';
import { Clock, Volume2, VolumeX } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { getApiErrorMessage } from '@/lib/api/errors';
import { SELLER_ORDER_REASON_LABELS, SELLER_REJECTION_REASONS, type SellerRejectionReason } from '@/lib/order-seller-reasons';

export function SellerResponseCountdown({ deadline }: { deadline?: string | null }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  if (!deadline) return <span className="text-xs text-amber-800">Waiting for the response window</span>;
  const remaining = Math.max(0, Math.ceil((new Date(deadline).getTime() - now) / 1000));
  const label = remaining > 0 ? `${Math.floor(remaining / 60).toString().padStart(2, '0')}:${(remaining % 60).toString().padStart(2, '0')}` : 'Response window ended';
  return <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-800" aria-label={`Time left to respond: ${label}`}><Clock className="h-3.5 w-3.5" />{label}</span>;
}

export function SellerOrderSoundToggle({ enabled, onToggle }: { enabled: boolean; onToggle: () => Promise<void> }) {
  return <Button type="button" variant="outline" size="sm" onClick={() => void onToggle().catch(() => toast.error('Sound could not be enabled. Visual alerts are still on.'))}>
    {enabled ? <Volume2 className="mr-1 h-4 w-4" /> : <VolumeX className="mr-1 h-4 w-4" />}
    {enabled ? 'Sound on' : 'Enable sound'}
  </Button>;
}

interface Props {
  deadline?: string | null;
  items?: Array<{ productId?: string; productName?: string }>;
  onAccept: () => Promise<unknown>;
  onReject: (reason: SellerRejectionReason, outOfStockProductIds?: string[]) => Promise<unknown>;
}

export function SellerOrderResponse({ deadline, items = [], onAccept, onReject }: Props) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<SellerRejectionReason | ''>('');
  const [selectedProducts, setSelectedProducts] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const accept = async () => {
    setBusy(true);
    try { await onAccept(); toast.success('Order accepted'); }
    catch (error) { toast.error(getApiErrorMessage(error, 'Could not accept this order.')); }
    finally { setBusy(false); }
  };

  const reject = async () => {
    if (!reason) return;
    setBusy(true);
    try {
      await onReject(reason, reason === 'OUT_OF_STOCK' ? selectedProducts : undefined);
      toast.success('Order rejected');
      setOpen(false);
      setReason('');
      setSelectedProducts([]);
    } catch (error) { toast.error(getApiErrorMessage(error, 'Could not reject this order.')); }
    finally { setBusy(false); }
  };

  return <div className="mt-3 space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3">
    <div className="flex items-center justify-between gap-2"><p className="text-xs font-bold text-amber-900">Waiting for your response</p><SellerResponseCountdown deadline={deadline} /></div>
    <div className="flex gap-2">
      <Button type="button" className="flex-1 bg-green-600 hover:bg-green-700" disabled={busy} onClick={() => void accept()}>Accept</Button>
      <Button type="button" variant="destructive" className="flex-1" disabled={busy} onClick={() => setOpen(true)}>Reject</Button>
    </div>
    <Dialog open={open} onOpenChange={(value) => { if (!busy) setOpen(value); }}>
      <DialogContent className="max-h-[85vh] overflow-y-auto">
        <DialogHeader><DialogTitle>Reject order</DialogTitle><DialogDescription>Select one reason. The customer will see this reason.</DialogDescription></DialogHeader>
        <fieldset className="space-y-2"><legend className="sr-only">Rejection reason</legend>
          {SELLER_REJECTION_REASONS.map((code) => <label key={code} className="flex cursor-pointer items-center gap-2 rounded-lg border p-2 text-sm">
            <input type="radio" name="seller-rejection-reason" value={code} checked={reason === code} onChange={() => { setReason(code); setSelectedProducts([]); }} />{SELLER_ORDER_REASON_LABELS[code]}
          </label>)}
        </fieldset>
        {reason === 'OUT_OF_STOCK' && items.some((item) => item.productId) && <div className="space-y-2"><p className="text-sm font-semibold">Mark product out of stock (optional)</p>
          {items.filter((item) => item.productId).map((item) => <label key={item.productId} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={selectedProducts.includes(item.productId!)} onChange={(event) => setSelectedProducts((previous) => event.target.checked ? [...previous, item.productId!] : previous.filter((id) => id !== item.productId))} />{item.productName || 'Product'}</label>)}
        </div>}
        <DialogFooter><Button variant="outline" disabled={busy} onClick={() => setOpen(false)}>Cancel</Button><Button variant="destructive" disabled={!reason || busy} onClick={() => void reject()}>Reject order</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </div>;
}
