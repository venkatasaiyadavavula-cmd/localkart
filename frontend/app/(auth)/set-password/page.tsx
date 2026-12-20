'use client';

import { Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import { useAuthStore } from '@/hooks/use-auth';
import { SetNewPasswordForm } from '@/components/auth/set-new-password-form';
import { safeAuthRedirect } from '@/lib/auth-routes';

function SetPassword() {
  const router = useRouter();
  const search = useSearchParams();
  const { changePassword, logout, user } = useAuthStore();

  return <SetNewPasswordForm adminPasswordPolicy={user?.role === 'admin'} onSubmit={async (newPassword, currentPassword) => {
    await changePassword(newPassword, currentPassword);
    toast.success('Password updated.');
    const user = useAuthStore.getState().user;
    const redirect = safeAuthRedirect(search.get('redirect'));
    router.replace(redirect ?? (user?.role === 'seller' ? '/seller-onboarding' : user?.role === 'admin' ? '/admin' : '/'));
  }} onSignOut={() => { logout().catch(() => {}); router.replace('/login'); }} />;
}

export default function SetPasswordPage() {
  return <Suspense fallback={null}><SetPassword /></Suspense>;
}
