'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { SellerPendingScreen } from '@/components/seller/seller-pending-screen';
import { SellerRejectedScreen } from '@/components/seller/seller-rejected-screen';
import { SellerSuspendedScreen } from '@/components/seller/seller-suspended-screen';
import { CommissionSuspendedScreen } from '@/components/seller/commission-suspended-screen';
import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api/errors';
import { unwrapApiData } from '@/lib/utils/api';
import { SELLER_ONBOARDING_GATE_QUERY_KEY } from '@/lib/seller-onboarding-query';
import { resolveSellerShopContext, type SellerShopStatus, type SellerShopUser } from '@/lib/seller-shop-routing';

export function SellerShopStatusScreen({ initialStatus, shopName, submittedAt }: {
  initialStatus: Exclude<SellerShopStatus, 'approved'>;
  shopName?: string;
  submittedAt?: string | null;
}) {
  const router = useRouter();
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: SELLER_ONBOARDING_GATE_QUERY_KEY,
    queryFn: async () => {
      const { data } = await apiClient.get('/users/profile', { skipErrorToast: true, timeout: 15_000 });
      return unwrapApiData<SellerShopUser>(data);
    },
    retry: false,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
    refetchInterval: (query) => {
      const status = resolveSellerShopContext(query.state.data).shopStatus ?? initialStatus;
      return status === 'pending' ? 60_000 : false;
    },
  });
  const latest = data ? resolveSellerShopContext(data) : null;
  const status = latest?.shopStatus ?? initialStatus;
  const name = latest?.shopName ?? shopName;
  const submitted = latest?.submittedAt ?? submittedAt;
  const suspensionReason = latest?.suspensionReason;
  const suspensionNote = latest?.suspensionNote;
  const checkShopStatus = async () => {
    const result = await refetch();
    return resolveSellerShopContext(result.data).shopStatus === 'approved';
  };

  useEffect(() => {
    if (status === 'approved') {
      router.replace('/dashboard');
      router.refresh();
    }
  }, [status, router]);

  const controls = (
    <div className="space-y-2">
      <Button type="button" variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching}>
        {isFetching ? 'Checking status…' : 'Check status again'}
      </Button>
      {error ? <p role="alert" className="text-xs text-destructive">{getApiErrorMessage(error, 'Could not refresh your shop status. Please try again.')}</p> : null}
    </div>
  );

  if (status === 'approved') return <div className="container flex min-h-screen items-center justify-center py-8"><Skeleton className="h-96 w-full max-w-2xl rounded-xl" /></div>;
  if (status === 'rejected') return <SellerRejectedScreen shopName={name} statusControls={controls} />;
  if (status === 'suspended' && suspensionReason === 'commission_overdue') return <CommissionSuspendedScreen shopName={name} onStatusCheck={checkShopStatus} />;
  if (status === 'suspended') return <SellerSuspendedScreen shopName={name} reason={suspensionReason} note={suspensionNote} statusControls={controls} />;
  return <SellerPendingScreen shopName={name} submittedAt={submitted} statusControls={controls} />;
}
