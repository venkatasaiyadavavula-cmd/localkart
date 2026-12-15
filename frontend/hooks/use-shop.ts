import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/lib/api/client';
import { unwrapApiData, fetchApiDataOrNull } from '@/lib/utils';
import type { ManualOverride, OperatingHours } from '@/types/shop-hours';
import type { ShopData } from '@/types/api';
import { SELLER_ONBOARDING_GATE_QUERY_KEY } from '@/lib/seller-onboarding-query';
import { toShopCoordinate } from '@/lib/shop-coordinates';

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

export function useShop(slugOrId?: string, options?: { sellerShop?: boolean }) {
  const queryClient = useQueryClient();
  const isSellerShop = options?.sellerShop === true;

  const query = useQuery<ShopData | null>({
    queryKey: isSellerShop ? ['seller', 'shop'] : isUuid(slugOrId!) ? ['shop', 'id', slugOrId] : ['shop', slugOrId],
    queryFn: async () => {
      if (isSellerShop) {
        const { data } = await apiClient.get('/seller/shop', { skipErrorToast: true });
        return unwrapApiData<ShopData>(data);
      }
      const endpoint = isUuid(slugOrId!)
        ? `/seller/shop/id/${slugOrId}`
        : `/seller/shop/slug/${slugOrId}`;
      return fetchApiDataOrNull<ShopData>(endpoint);
    },
    enabled: isSellerShop
      ? typeof window !== 'undefined' && !!localStorage.getItem('accessToken')
      : !!slugOrId,
    retry: isSellerShop ? false : 2,
  });

  const updateMutation = useMutation({
    retry: false,
    mutationFn: async (shopData: Record<string, unknown>) => {
      const currentShop = queryClient.getQueryData<ShopData>(['seller', 'shop']);
      const latitude = toShopCoordinate(shopData.latitude ?? currentShop?.latitude, 'latitude');
      const longitude = toShopCoordinate(shopData.longitude ?? currentShop?.longitude, 'longitude');
      const payload = { ...shopData, ...(latitude !== undefined && longitude !== undefined ? { latitude, longitude } : {}) };
      const { data } = await apiClient.put('/seller/shop', payload, { skipErrorToast: true });
      return unwrapApiData<ShopData>(data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['seller', 'shop'] });
      queryClient.invalidateQueries({ queryKey: SELLER_ONBOARDING_GATE_QUERY_KEY });
    },
  });

  const updateHoursMutation = useMutation({
    retry: false,
    mutationFn: async (hours: OperatingHours) => {
      const { data } = await apiClient.put('/seller/shop/hours', hours, { skipErrorToast: true });
      return unwrapApiData<ShopData>(data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['seller', 'shop'] });
      queryClient.invalidateQueries({ queryKey: ['seller', 'dashboard'] });
    },
  });

  const toggleMutation = useMutation({
    retry: false,
    mutationFn: async (manualOverride: ManualOverride) => {
      const { data } = await apiClient.put('/seller/shop/toggle', { manualOverride }, { skipErrorToast: true });
      return unwrapApiData<ShopData>(data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['seller', 'shop'] });
      queryClient.invalidateQueries({ queryKey: ['seller', 'dashboard'] });
    },
  });

  return {
    data: query.data,
    isLoading: query.isLoading,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
    updateShop: updateMutation.mutateAsync,
    updateHours: updateHoursMutation.mutateAsync,
    toggleShop: toggleMutation.mutateAsync,
    isToggling: toggleMutation.isPending,
    isSavingHours: updateHoursMutation.isPending,
  };
}
