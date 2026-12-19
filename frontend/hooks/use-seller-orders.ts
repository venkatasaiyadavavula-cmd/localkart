import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/lib/api/client';
import { normalizeList } from '@/lib/utils';
import { ordersApi } from '@/lib/api/orders';
import type { Order } from '@/types/order';

export function useSellerOrders(params: { status?: string; search?: string } = {}) {
  const queryClient = useQueryClient();

  const query = useQuery<Order[]>({
    queryKey: ['seller', 'orders', params],
    refetchInterval: 15000,
    queryFn: async () => {
      const searchParams = new URLSearchParams();
      searchParams.append('limit', '100');
      if (params.status) searchParams.append('status', params.status);
      if (params.search) searchParams.append('search', params.search);
      const { data } = await apiClient.get(`/orders/seller/all?${searchParams.toString()}`);
      let orders = normalizeList<Order>(data);
      if (params.search) {
        const q = params.search.toLowerCase();
        orders = orders.filter((o) => o.orderNumber?.toLowerCase().includes(q));
      }
      return orders;
    },
  });

  const updateStatusMutation = useMutation({
    mutationFn: async ({ orderId, status, reasonCode, outOfStockProductIds }: { orderId: string; status: string; reasonCode?: string; outOfStockProductIds?: string[] }) => {
      return ordersApi.updateOrderStatus(orderId, status, { reasonCode, outOfStockProductIds });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['seller', 'orders'] });
      queryClient.invalidateQueries({ queryKey: ['seller', 'dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['commission-accrual'] });
      queryClient.invalidateQueries({ queryKey: ['commission-bills'] });
    },
  });

  const verifyOtpMutation = useMutation({
    mutationFn: async ({ orderId, otp }: { orderId: string; otp: string }) => {
      return ordersApi.verifyDeliveryOtp(orderId, otp);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['seller', 'orders'] });
      queryClient.invalidateQueries({ queryKey: ['seller', 'dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['commission-accrual'] });
      queryClient.invalidateQueries({ queryKey: ['commission-bills'] });
    },
  });

  return {
    data: query.data,
    isLoading: query.isLoading,
    isError: query.isError,
    refetch: query.refetch,
    updateOrderStatus: (orderId: string, status: string, options: { reasonCode?: string; outOfStockProductIds?: string[] } = {}) =>
      updateStatusMutation.mutateAsync({ orderId, status, ...options }),
    verifyOrderOtp: (orderId: string, otp: string) =>
      verifyOtpMutation.mutateAsync({ orderId, otp }),
  };
}
