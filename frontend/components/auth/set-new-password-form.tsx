'use client';

import { useState } from 'react';
import { KeyRound, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { getApiErrorMessage } from '@/lib/api/errors';

interface Props {
  onSubmit: (newPassword: string) => Promise<void>;
  onSignOut?: () => void;
}

export function SetNewPasswordForm({ onSubmit, onSignOut }: Props) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    if (password.length < 6 || password.length > 50) {
      setError('Password must be between 6 and 50 characters.');
      return;
    }
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      await onSubmit(password);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not save your new password. Please try again.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center px-4">
      <div className="w-full max-w-md space-y-6 rounded-2xl border bg-card p-6 shadow-sm">
        <div className="text-center">
          <div className="mb-4 inline-flex rounded-full bg-primary/10 p-4"><KeyRound className="h-8 w-8 text-primary" /></div>
          <h1 className="text-xl font-bold">Set new password</h1>
          <p className="mt-2 text-sm text-muted-foreground">For your security, choose a new password before continuing. It must differ from your temporary password.</p>
        </div>
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="new-password">New password</Label>
            <Input id="new-password" name="newPassword" type="password" autoComplete="new-password" minLength={6} maxLength={50} value={password} onChange={(e) => setPassword(e.target.value)} required />
            <p className="text-xs text-muted-foreground">6–50 characters.</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="confirm-password">Confirm new password</Label>
            <Input id="confirm-password" name="confirmPassword" type="password" autoComplete="new-password" minLength={6} maxLength={50} value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button className="w-full" type="submit" disabled={submitting}>
            {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Set new password
          </Button>
        </form>
        {onSignOut && <button type="button" className="w-full text-sm text-primary" onClick={onSignOut}>Sign out</button>}
      </div>
    </div>
  );
}
