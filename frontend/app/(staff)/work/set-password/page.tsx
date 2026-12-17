'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { useStaffAuth } from '@/hooks/use-staff-auth';
import { SetNewPasswordForm } from '@/components/auth/set-new-password-form';

export default function StaffSetPasswordPage() {
  const router = useRouter();
  const { staff, _hasHydrated, changePassword, logout } = useStaffAuth();

  useEffect(() => {
    if (!_hasHydrated) return;
    if (!staff) router.replace('/work/login');
    else if (staff.mustChangePassword !== true) router.replace('/work');
  }, [_hasHydrated, staff, router]);

  if (!_hasHydrated || !staff || staff.mustChangePassword !== true) return null;
  return <SetNewPasswordForm onSubmit={async (newPassword) => {
    await changePassword(newPassword);
    toast.success('Password updated.');
    router.replace('/work');
  }} onSignOut={() => { logout(); router.replace('/work/login'); }} />;
}
