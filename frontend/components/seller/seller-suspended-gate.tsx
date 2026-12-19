'use client';

import { useQuery } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api/errors';
import { unwrapApiData } from '@/lib/utils/api';
import { useAuthStore } from '@/hooks/use-auth';
import { SellerShopStatusScreen } from '@/components/seller/seller-shop-status-screen';
import { CommissionSuspendedScreen } from '@/components/seller/commission-suspended-screen';
import { ErrorState } from '@/components/ui/error-state';
import { resolveSellerShopContext } from '@/lib/seller-shop-routing';

type ShopProfile = { id?: string; name?: string; status?: string; createdAt?: string; suspensionReason?: string | null; suspensionNote?: string | null };

export function SellerSuspendedGate({ children, initialSuspended, initialShopName }: {
  children: React.ReactNode;
  initialSuspended?: boolean;
  initialShopName?: string;
}) {
  const { isAuthenticated, user, _hasHydrated } = useAuthStore();
  const needsClientCheck = _hasHydrated && isAuthenticated && user?.role === 'seller' && !initialSuspended;
  const { data: shop, isLoading, isError, error, refetch } = useQuery<ShopProfile>({
    queryKey: ['seller', 'shop', 'suspend-gate'],
    queryFn: async () => {
      const { data } = await apiClient.get('/seller/shop', { skipErrorToast: true, timeout: 15_000 });
      return unwrapApiData<ShopProfile>(data);
    },
    enabled: needsClientCheck,
    retry: false,
    refetchInterval: 5_000,
  });

  if (initialSuspended) return <SellerShopStatusScreen initialStatus="suspended" shopName={initialShopName} />;
  if (needsClientCheck && isLoading) {
    return <div className="flex min-h-screen items-center justify-center"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>;
  }
  if (needsClientCheck && isError) {
    return <ErrorState title="Could not verify your shop status" message={getApiErrorMessage(error, 'Please retry before accessing the seller dashboard.')} onRetry={() => refetch()} />;
  }
  if (needsClientCheck && !shop) return <ErrorState title="Could not load your shop status" message="Please retry before accessing the seller dashboard." onRetry={() => refetch()} />;
  if (needsClientCheck && shop) {
    const ctx = resolveSellerShopContext({ shop });
    if (ctx.shopStatus === 'suspended' && shop.suspensionReason === 'commission_overdue') {
      return <CommissionSuspendedScreen shopName={ctx.shopName} onStatusCheck={async () => {
        const result = await refetch();
        return result.data?.status === 'approved';
      }} />;
    }
    if (ctx.shopStatus === 'pending' || ctx.shopStatus === 'rejected' || ctx.shopStatus === 'suspended') {
      return <SellerShopStatusScreen initialStatus={ctx.shopStatus} shopName={ctx.shopName} submittedAt={ctx.submittedAt} />;
    }
    if (!ctx.shopStatus) return <ErrorState title="Could not determine your shop status" message="Please retry before accessing the seller dashboard." onRetry={() => refetch()} />;
  }
  return <>{children}</>;
}
