'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { apiClient } from '@/lib/api/client';
import { unwrapApiData } from '@/lib/utils';
import { SELLER_ONBOARDING_GATE_QUERY_KEY } from '@/lib/seller-onboarding-query';
import {
  resolveSellerShopContext,
  shouldAllowDashboard,
  shouldShowOnboardingForm,
  shouldShowPendingScreen,
  shouldShowRejectedScreen,
  shouldShowSuspendedScreen,
  type SellerShopUser,
} from '@/lib/seller-shop-routing';
import { SellerShopStatusScreen } from '@/components/seller/seller-shop-status-screen';
import { ErrorState } from '@/components/ui/error-state';
import { getApiErrorMessage } from '@/lib/api/errors';
import { Skeleton } from '@/components/ui/skeleton';

export function SellerOnboardingGate({ children }: { children: React.ReactNode }) {
  const router = useRouter();

  const { data: profile, isLoading, isError, error, refetch } = useQuery({
    queryKey: SELLER_ONBOARDING_GATE_QUERY_KEY,
    queryFn: async () => {
      const { data } = await apiClient.get('/users/profile', { skipErrorToast: true, timeout: 15_000 });
      return unwrapApiData<SellerShopUser & { role?: string }>(data);
    },
    retry: false,
    staleTime: 30_000,
  });

  const ctx = resolveSellerShopContext(profile);

  useEffect(() => {
    if (!profile || isLoading) return;
    if (shouldAllowDashboard(ctx)) {
      router.replace('/dashboard');
    }
  }, [profile, isLoading, ctx, router]);

  if (isLoading) {
    return (
      <div className="container flex min-h-screen items-center justify-center py-8">
        <Skeleton className="h-96 w-full max-w-2xl rounded-xl" />
      </div>
    );
  }

  if (isError) {
    return <ErrorState title="Could not load your shop status" message={getApiErrorMessage(error, 'Please retry before submitting another shop.')} onRetry={() => refetch()} />;
  }

  if (!profile || (!profile.id && !profile.role && !ctx.hasShop)) {
    return <ErrorState title="Could not load your shop status" message="Please retry before submitting another shop." onRetry={() => refetch()} />;
  }

  if (shouldShowPendingScreen(ctx)) {
    return <SellerShopStatusScreen initialStatus="pending" shopName={ctx.shopName} submittedAt={ctx.submittedAt} />;
  }

  if (shouldShowRejectedScreen(ctx)) {
    return <SellerShopStatusScreen initialStatus="rejected" shopName={ctx.shopName} />;
  }

  if (shouldShowSuspendedScreen(ctx)) {
    return <SellerShopStatusScreen initialStatus="suspended" shopName={ctx.shopName} />;
  }

  if (shouldAllowDashboard(ctx)) {
    return (
      <div className="container flex min-h-screen items-center justify-center py-8">
        <Skeleton className="h-96 w-full max-w-2xl rounded-xl" />
      </div>
    );
  }

  if (ctx.hasShop && !ctx.shopStatus) {
    return <ErrorState title="Could not determine your shop status" message="Your shop exists, but its approval status is unavailable. Please retry." onRetry={() => refetch()} />;
  }

  if (shouldShowOnboardingForm(ctx)) return <>{children}</>;
  return <>{children}</>;
}
