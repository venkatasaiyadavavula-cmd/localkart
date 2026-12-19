import { useQuery } from '@tanstack/react-query';
import { apiClient } from '@/lib/api/client';
import { unwrapApiData } from '@/lib/utils';
import type { CommissionAccrualData } from '@/types/api';

export function useCommissionAccrual() {
  return useQuery<CommissionAccrualData>({
    queryKey: ['commission-accrual'],
    queryFn: async () => {
      const { data } = await apiClient.get('/commission/my-accrued');
      return unwrapApiData<CommissionAccrualData>(data);
    },
    staleTime: 0,
    refetchInterval: 5_000,
    refetchOnWindowFocus: true,
  });
}
