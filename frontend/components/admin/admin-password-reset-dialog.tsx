'use client';

import { useRef, useState } from 'react';
import { Copy, KeyRound, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api/errors';
import { unwrapApiData } from '@/lib/utils/api';

export interface ResetTarget {
  id: string;
  name: string;
  phone: string;
  role: 'customer' | 'seller' | 'staff';
}

export function AdminPasswordResetDialog({ target, onClose }: { target: ResetTarget; onClose: () => void }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);

  const reset = async () => {
    setBusy(true);
    setError('');
    try {
      const { data } = await apiClient.post(`/admin/users/${target.id}/reset-password`, { role: target.role }, { skipErrorToast: true, timeout: 15_000 });
      const result = unwrapApiData<{ temporaryPassword?: string }>(data);
      if (!result?.temporaryPassword) throw new Error('No temporary password was returned.');
      setPassword(result.temporaryPassword);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not reset the password. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(password);
      } else {
        input.current?.select();
        if (!document.execCommand?.('copy')) throw new Error('Clipboard unavailable');
      }
      toast.success('Temporary password copied.');
    } catch {
      input.current?.select();
      toast.error('Copy unavailable. Select and copy the password manually.');
    }
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <DialogContent onEscapeKeyDown={(e) => { if (busy) e.preventDefault(); }} onInteractOutside={(e) => { if (busy) e.preventDefault(); }}>
        <DialogHeader>
          <DialogTitle>Reset password</DialogTitle>
          <DialogDescription>{target.name} · {target.phone} · {target.role}</DialogDescription>
        </DialogHeader>
        <p className="text-sm text-amber-800">Verify the account holder&apos;s identity before sharing a temporary password. This action revokes existing sessions.</p>
        {password ? <div className="space-y-3">
          <p className="text-sm font-medium">This temporary password is shown only once. Copy it before closing.</p>
          <Label htmlFor="temporary-password">Temporary password</Label>
          <div className="flex gap-2">
            <Input ref={input} id="temporary-password" readOnly value={password} autoComplete="off" onFocus={(e) => e.target.select()} />
            <Button type="button" variant="outline" onClick={copy}><Copy className="mr-2 h-4 w-4" /> Copy</Button>
          </div>
          <Button type="button" className="w-full" onClick={onClose}>Done</Button>
        </div> : <div className="space-y-3">
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button type="button" className="w-full" onClick={reset} disabled={busy}>
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <KeyRound className="mr-2 h-4 w-4" />} Generate temporary password
          </Button>
        </div>}
      </DialogContent>
    </Dialog>
  );
}
