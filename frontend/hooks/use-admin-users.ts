import { useQuery } from '@tanstack/react-query';
import { apiClient } from '@/lib/api/client';
import { unwrapPaginated } from '@/lib/utils/api';

export interface AdminUser {
  id: string;
  name: string;
  phone: string;
  email?: string | null;
  role: 'customer' | 'seller' | 'staff';
  isActive: boolean;
  createdAt: string;
  staffId?: string;
  shopName?: string;
}

export interface AdminUsersParams { page?: number; limit?: number; search?: string; role?: 'all' | 'customer' | 'seller' | 'staff' }

export function useAdminUsers(params: AdminUsersParams) {
  return useQuery({
    queryKey: ['admin', 'users', params],
    queryFn: async () => {
      const search = new URLSearchParams({ page: String(params.page ?? 1), limit: String(params.limit ?? 20) });
      if (params.search) search.set('search', params.search);
      if (params.role && params.role !== 'all') search.set('role', params.role);
      const { data } = await apiClient.get(`/admin/users?${search}`);
      return unwrapPaginated<AdminUser>(data);
    },
  });
}
