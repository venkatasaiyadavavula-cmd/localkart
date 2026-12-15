import axios from 'axios';
import { toast } from 'sonner';
import { API_URL } from '@/lib/api-config';
import { getApiErrorMessage } from '@/lib/api/errors';

declare module 'axios' {
  interface AxiosRequestConfig {
    /** Set when the caller renders its own specific error instead of a global toast. */
    skipErrorToast?: boolean;
  }
}

export const apiClient = axios.create({
  baseURL: API_URL,
  headers: {
    'Content-Type': 'application/json',
  },
  withCredentials: true,
});

const publicAuthPaths = new Set([
  '/auth/login',
  '/auth/register',
  '/auth/send-otp',
  '/auth/verify-otp',
  '/auth/reset-password',
  '/auth/refresh',
  '/seller/staff/login',
]);
const authPages = new Set(['/login', '/register', '/forgot-password', '/work/login']);

function normalizePath(path: string) {
  return `/${path.replace(/^\/+|\/+$/g, '')}`;
}

function isPublicAuthRequest(url?: string) {
  if (!url) return false;
  const path = url.split(/[?#]/, 1)[0]
    .replace(/^https?:\/\/[^/]+/, '')
    .replace(/^\/?api\/v1(?=\/)/, '');
  return publicAuthPaths.has(normalizePath(path));
}

// Request interceptor to add auth token
apiClient.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('accessToken');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    if (typeof FormData !== 'undefined' && config.data instanceof FormData) {
      // false suppresses Axios's URL-encoded POST default; the browser supplies multipart + boundary.
      config.headers.set('Content-Type', false, true);
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Response interceptor for error handling and token refresh
apiClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;

    // Public credential failures (including login) must reach the caller unchanged.
    // Only a protected request with an expired session should attempt refresh.
    if (
      error.response?.status === 401 && originalRequest && !originalRequest._retry &&
      !isPublicAuthRequest(originalRequest.url)
    ) {
      originalRequest._retry = true;
      try {
        const storedRefreshToken = localStorage.getItem('refreshToken');
        if (storedRefreshToken) {
          const response = await axios.post(`${API_URL}/auth/refresh`, {
            refreshToken: storedRefreshToken,
          });
          const { accessToken, refreshToken: newRefreshToken } = response.data.data ?? response.data;
          localStorage.setItem('accessToken', accessToken);
          if (newRefreshToken) localStorage.setItem('refreshToken', newRefreshToken);
          document.cookie = `accessToken=${accessToken}; path=/; max-age=${7 * 24 * 60 * 60}; SameSite=Lax`;
          originalRequest.headers.Authorization = `Bearer ${accessToken}`;
          return apiClient(originalRequest);
        }
      } catch (refreshError) {
        // Clear the expired session without disrupting a public auth page (or its redirect query).
        localStorage.removeItem('accessToken');
        localStorage.removeItem('refreshToken');
        document.cookie = 'accessToken=; path=/; max-age=0; SameSite=Lax';
        document.cookie = 'refreshToken=; path=/; max-age=0; SameSite=Lax';
        const path = window.location.pathname;
        if (!authPages.has(normalizePath(path))) {
          const intent = path.startsWith('/dashboard') || path.startsWith('/seller') ? 'seller' : 'customer';
          window.location.href = `/login?intent=${intent}&redirect=${encodeURIComponent(path)}`;
          toast.error('Session expired. Please login again.');
        }
      }
    }

    // Local seller forms can render their own error (and retry) without duplicate toasts.
    if (!originalRequest?.skipErrorToast && error.response?.status !== 401) {
      const context = originalRequest?.url?.includes('/upload-video') ? 'video'
        : originalRequest?.url?.includes('/bulk-upload') ? 'bulk'
        : originalRequest?.url?.includes('/media/upload') ? 'upload' : undefined;
      toast.error(getApiErrorMessage(error, 'An error occurred', context));
    }

    return Promise.reject(error);
  }
);

// Helper function to set auth tokens
export const setAuthTokens = (accessToken: string, refreshToken?: string) => {
  localStorage.setItem('accessToken', accessToken);
  if (refreshToken) {
    localStorage.setItem('refreshToken', refreshToken);
  }
};

// Helper function to clear auth tokens
export const clearAuthTokens = () => {
  if (typeof window === 'undefined') return;
  localStorage.removeItem('accessToken');
  localStorage.removeItem('refreshToken');
  localStorage.removeItem('staffAccessToken');
  // SSR layouts read accessToken from cookies (see lib/auth.ts).
  document.cookie = 'accessToken=; path=/; max-age=0; SameSite=Lax';
  document.cookie = 'refreshToken=; path=/; max-age=0; SameSite=Lax';
};

/** Clear tokens, cookies, and persisted client auth without calling the API. */
export const clearLocalAuthSession = () => {
  clearAuthTokens();
};

// Helper function to get stored token
export const getAccessToken = () =>
  typeof window !== 'undefined' ? localStorage.getItem('accessToken') : null;
