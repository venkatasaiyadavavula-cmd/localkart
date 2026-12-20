'use client';

import { useState } from 'react';
import { KeyRound, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { getApiErrorMessage } from '@/lib/api/errors';
import { isValidAdminPassword } from '@/lib/admin-password';

interface Props {
  onSubmit: (newPassword: string, currentPassword?: string) => Promise<void>;
  onSignOut?: () => void;
  adminPasswordPolicy?: boolean;
}

export function SetNewPasswordForm({ onSubmit, onSignOut, adminPasswordPolicy = false }: Props) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    if (adminPasswordPolicy && !currentPassword) {
      setError('Enter your current password.');
      return;
    }
    if (adminPasswordPolicy ? !isValidAdminPassword(password) : password.length < 6 || password.length > 50) {
      setError(adminPasswordPolicy
        ? 'Use 12–50 characters with uppercase, lowercase, a number, and a symbol.'
        : 'Password must be between 6 and 50 characters.');
      return;
    }
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      await onSubmit(password, currentPassword || undefined);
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
          {adminPasswordPolicy && <div className="space-y-2">
            <Label htmlFor="current-password">Current password</Label>
            <Input id="current-password" type="password" autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} required />
          </div>}
          <div className="space-y-2">
            <Label htmlFor="new-password">New password</Label>
            <Input id="new-password" name="newPassword" type="password" autoComplete="new-password" minLength={adminPasswordPolicy ? 12 : 6} maxLength={50} value={password} onChange={(e) => setPassword(e.target.value)} required />
            <p className="text-xs text-muted-foreground">{adminPasswordPolicy ? '12–50 characters, including uppercase, lowercase, a number, and a symbol.' : '6–50 characters.'}</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="confirm-password">Confirm new password</Label>
            <Input id="confirm-password" name="confirmPassword" type="password" autoComplete="new-password" minLength={adminPasswordPolicy ? 12 : 6} maxLength={50} value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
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
