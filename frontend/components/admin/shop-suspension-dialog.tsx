'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { manualSuspensionValidation, type ManualSuspensionReason } from '@/lib/suspension-admin';

export type { ManualSuspensionReason } from '@/lib/suspension-admin';

export function ShopSuspensionDialog({ open, onOpenChange, shopName, busy, error, onConfirm }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  shopName: string;
  busy?: boolean;
  error?: string;
  onConfirm: (reason: ManualSuspensionReason, note?: string) => Promise<void>;
}) {
  const [reason, setReason] = useState<ManualSuspensionReason | ''>('');
  const [note, setNote] = useState('');
  const [validation, setValidation] = useState('');
  const submit = async () => {
    const result = manualSuspensionValidation(reason, 1);
    if (!result.valid || !reason) { setValidation(result.message); return; }
    setValidation('');
    await onConfirm(reason as ManualSuspensionReason, note.trim() || undefined);
  };
  return <Dialog open={open} onOpenChange={(value) => { if (!busy) onOpenChange(value); }}>
    <DialogContent>
      <DialogHeader><DialogTitle>Suspend {shopName}</DialogTitle><DialogDescription>Choose why the shop is being suspended. The reason and optional note will be recorded.</DialogDescription></DialogHeader>
      <label className="grid gap-2 text-sm font-medium">Suspension reason
        <select className="h-10 rounded-md border bg-background px-3" value={reason} onChange={(event) => setReason(event.target.value as ManualSuspensionReason | '')}>
          <option value="">Select a reason</option>
          <option value="commission_overdue">Unpaid commission (seller can pay to reopen)</option>
          <option value="admin">Other (admin must reopen)</option>
        </select>
      </label>
      {reason === 'commission_overdue' && <p className="text-sm text-muted-foreground">This option is available only when the shop has an unpaid amount. If there is nothing to pay, choose “Other (admin must reopen)”.</p>}
      <label className="grid gap-2 text-sm font-medium">Optional note for the seller
        <Textarea maxLength={240} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Add a short explanation (optional)" />
      </label>
      {(validation || error) && <p role="alert" className="text-sm text-destructive">{error || validation}</p>}
      <DialogFooter><Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>Cancel</Button><Button onClick={submit} disabled={busy}>{busy ? 'Suspending…' : 'Suspend shop'}</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}
