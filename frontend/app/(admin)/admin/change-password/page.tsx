'use client';

import { FormEvent, useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { useAuthStore } from '@/hooks/use-auth';
import { isValidAdminPassword } from '@/lib/admin-password';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export default function AdminChangePasswordPage() {
  const router = useRouter();
  const changePassword = useAuthStore((state) => state.changePassword);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    if (!currentPassword) { setError('Enter your current password.'); return; }
    if (!isValidAdminPassword(newPassword)) { setError('Use 12–50 characters with uppercase, lowercase, a number, and a symbol.'); return; }
    if (newPassword !== confirmPassword) { setError('The new password and confirmation do not match.'); return; }
    setSaving(true);
    try {
      await changePassword(newPassword, currentPassword);
      toast.success('Password changed. Other sessions have been signed out.');
      router.replace('/admin');
    } catch (cause: any) {
      const response = cause?.response?.data?.message;
      setError(Array.isArray(response) ? response.join(' ') : response || 'Could not change the password. Check your current password and try again.');
    } finally { setSaving(false); }
  }

  return <div className="mx-auto w-full max-w-2xl space-y-6 p-4 md:p-8">
    <div><h1 className="text-2xl font-bold">Change password</h1><p className="mt-1 text-sm text-muted-foreground">Choose a strong password for your admin account. Other sessions will be signed out.</p></div>
    <Card>
      <CardHeader><CardTitle>Admin password</CardTitle><CardDescription>Your current session will remain active after the change.</CardDescription></CardHeader>
      <CardContent>
        <form className="space-y-5" onSubmit={submit}>
          <div className="space-y-2"><Label htmlFor="current-password">Current password</Label><Input id="current-password" type="password" autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} required /></div>
          <div className="space-y-2"><Label htmlFor="new-password">New password</Label><Input id="new-password" type="password" autoComplete="new-password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} required aria-describedby="password-rules" /><p id="password-rules" className="text-xs text-muted-foreground">12–50 characters; include uppercase and lowercase letters, a number, and a symbol.</p></div>
          <div className="space-y-2"><Label htmlFor="confirm-password">Confirm new password</Label><Input id="confirm-password" type="password" autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} required /></div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Change password'}</Button>
        </form>
      </CardContent>
    </Card>
  </div>;
}
