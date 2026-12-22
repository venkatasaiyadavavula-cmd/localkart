import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/lib/api/client';
import { normalizeList, unwrapApiData } from '@/lib/utils';
import type { Product } from '@/types/product';

export function useSellerProducts(params: Record<string, unknown> = {}) {
  const queryClient = useQueryClient();
  const queryParams = { limit: 100, ...params };

  const query = useQuery<Product[]>({
    queryKey: ['seller', 'products', queryParams],
    retry: false,
    queryFn: async () => {
      const searchParams = new URLSearchParams();
      Object.entries(queryParams).forEach(([key, value]) => {
        if (value !== undefined && value !== null) {
          searchParams.append(key, String(value));
        }
      });
      const { data } = await apiClient.get(`/catalog/seller/products?${searchParams.toString()}`, { skipErrorToast: true });
      return normalizeList<Product>(data);
    },
  });

  const deleteMutation = useMutation({
    retry: false,
    mutationFn: async (productId: string) => {
      const { data } = await apiClient.delete(`/catalog/seller/products/${productId}`, { skipErrorToast: true });
      // Products with past orders are archived instead of deleted.
      return unwrapApiData<{ result?: 'deleted' | 'archived' } | undefined>(data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['seller', 'products'] });
    },
  });

  const updateMutation = useMutation({
    retry: false,
    mutationFn: async ({ productId, data: updateData }: { productId: string; data: Record<string, unknown> }) => {
      return apiClient.put(`/catalog/seller/products/${productId}`, updateData, { skipErrorToast: true });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['seller', 'products'] });
    },
  });

  return {
    data: query.data,
    isLoading: query.isLoading,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
    deleteProduct: deleteMutation.mutateAsync,
    updateProduct: (productId: string, data: Record<string, unknown>) =>
      updateMutation.mutateAsync({ productId, data }),
  };
}
