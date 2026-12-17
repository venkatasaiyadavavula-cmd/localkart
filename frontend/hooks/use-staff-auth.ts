import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import axios from 'axios';

import { API_URL as API } from '@/lib/api-config';
import { normalizeStaffLoginId } from '@/components/work/worker-identity';

export interface StaffSession {
  id: string;
  name: string;
  staffId: string;
  role: string;
  shopName: string;
  permissions: string[];
  mustChangePassword?: boolean;
}

interface StaffAuthState {
  token: string | null;
  staff: StaffSession | null;
  isLoading: boolean;
  _hasHydrated: boolean;
  login: (staffId: string, password: string) => Promise<void>;
  logout: () => void;
  hasPermission: (perm: string) => boolean;
  setHasHydrated: (state: boolean) => void;
  setStaff: (staff: StaffSession) => void;
  changePassword: (newPassword: string) => Promise<void>;
}

export const useStaffAuth = create<StaffAuthState>()(
  persist(
    (set, get) => ({
      token: null,
      staff: null,
      isLoading: false,
      _hasHydrated: false,
      setHasHydrated: (state) => set({ _hasHydrated: state }),
      setStaff: (staff) => set({ staff }),

      login: async (staffId, password) => {
        set({ isLoading: true });
        try {
          const { data } = await axios.post(`${API}/seller/staff/login`, {
            staffId: normalizeStaffLoginId(staffId),
            password,
          });
          const payload = data?.data ?? data;
          localStorage.setItem('staffAccessToken', payload.token);
          set({ token: payload.token, staff: payload.staff, isLoading: false });
        } catch (e) {
          set({ isLoading: false });
          throw e;
        }
      },

      changePassword: async (newPassword) => {
        const token = get().token ?? localStorage.getItem('staffAccessToken');
        const { data } = await axios.post(`${API}/staff/work/password`, { newPassword }, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
        const payload = data?.data ?? data;
        if (!payload?.token || !payload?.staff) throw new Error('Could not save your new password.');
        localStorage.setItem('staffAccessToken', payload.token);
        set({ token: payload.token, staff: { ...payload.staff, mustChangePassword: false } });
      },

      logout: () => {
        localStorage.removeItem('staffAccessToken');
        set({ token: null, staff: null });
      },

      hasPermission: (perm) => {
        const perms = get().staff?.permissions ?? [];
        return perms.includes(perm);
      },
    }),
    {
      name: 'staff-auth',
      partialize: (s) => ({ token: s.token, staff: s.staff }),
      onRehydrateStorage: () => (state) => {
        if (state) state.setHasHydrated(true);
      },
    },
  ),
);

export function staffAuthHeaders() {
  const token =
    typeof window !== 'undefined'
      ? localStorage.getItem('staffAccessToken') ?? useStaffAuth.getState().token
      : null;
  return token ? { Authorization: `Bearer ${token}` } : {};
}
