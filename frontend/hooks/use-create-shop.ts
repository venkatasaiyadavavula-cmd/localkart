import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api/errors';
import { SELLER_ONBOARDING_GATE_QUERY_KEY } from '@/lib/seller-onboarding-query';
import { useAuthStore } from './use-auth';

type CreatedShop = { id: string; name?: string; status?: string; createdAt?: string };

export function useCreateShop() {
  const router = useRouter();
  const queryClient = useQueryClient();

  const mutation = useMutation({
    retry: false,
    mutationFn: async (shopData: Record<string, unknown>) => {
      const { data } = await apiClient.post('/seller/shop', shopData, { skipErrorToast: true, timeout: 20_000 });
      return (data?.data ?? data) as CreatedShop;
    },
    onSuccess: async (shop) => {
      // The shop was saved. A failed profile/refresh must not turn success into a retryable create.
      if (shop?.id) {
        queryClient.setQueryData(SELLER_ONBOARDING_GATE_QUERY_KEY, (existing: Record<string, unknown> | undefined) => ({
          ...existing,
          role: 'seller',
          shopId: shop.id,
          shopName: shop.name,
          shopStatus: shop.status,
          shop,
        }));
        const { user, setUser } = useAuthStore.getState();
        if (user) setUser({ ...user, role: 'seller', shopId: shop.id });
      }
      toast.success('Shop submitted for approval!');
      router.push('/seller-onboarding');
      try {
        await useAuthStore.getState().refreshSession();
        void queryClient.invalidateQueries({ queryKey: SELLER_ONBOARDING_GATE_QUERY_KEY });
      } catch (error) {
        toast.warning(`Shop submitted, but account refresh failed: ${getApiErrorMessage(error, 'Reload if your seller dashboard is not available.')}`);
      }
    },
  });

  return {
    createShop: mutation.mutateAsync,
    isLoading: mutation.isPending,
  };
}
