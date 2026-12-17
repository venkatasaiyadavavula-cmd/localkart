'use client';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useAuthStore } from '@/hooks/use-auth';
import { Loader2 } from 'lucide-react';
import { buildForcedPasswordUrl, buildLoginUrl, isForcedPasswordPath } from '@/lib/auth-routes';
import { isCustomerProtectedRoute } from '@/lib/customer-protected-routes';
import { authTrace } from '@/lib/auth-trace';

const publicRoutes = [
  '/',
  '/login',
  '/register',
  '/forgot-password',
  '/browse',
  '/shop',
  '/videos',
  '/terms',
  '/privacy',
  '/about',
];

const sellerPublicRoutes: string[] = [];

const sellerRoutes = ['/seller', '/dashboard'];
const adminRoutes = ['/admin'];

function hasStaffBrowserSession(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return !!localStorage.getItem('staffAccessToken');
  } catch {
    return false;
  }
}

function matchesRoute(pathname: string, route: string) {
  return pathname === route || pathname.startsWith(route + '/');
}

function isSellerIntentPath(pathname: string) {
  return pathname === '/seller-onboarding' ||
    sellerRoutes.some((route) => matchesRoute(pathname, route));
}

function subscribeStaffSession(onStoreChange: () => void) {
  if (typeof window === 'undefined') return () => {};
  const onStorage = (e: StorageEvent) => {
    if (e.key === 'staffAccessToken' || e.key === null) onStoreChange();
  };
  window.addEventListener('storage', onStorage);
  return () => window.removeEventListener('storage', onStorage);
}

function getStaffSessionSnapshot(): boolean {
  return hasStaffBrowserSession();
}

function isStaffOwnerLoginRedirect(pathname: string, staffActive: boolean): boolean {
  if (!staffActive || typeof window === 'undefined') return false;
  const isAuthPage = ['/login', '/register', '/forgot-password'].some((route) =>
    matchesRoute(pathname, route),
  );
  if (!isAuthPage || pathname.startsWith('/work/login')) return false;
  const params = new URLSearchParams(window.location.search);
  const loginRedirectTarget = params.get('redirect') ?? '';
  const loginIntent = params.get('intent') ?? '';
  return (
    loginIntent === 'seller' ||
    loginRedirectTarget.startsWith('/dashboard') ||
    loginRedirectTarget.startsWith('/admin')
  );
}

export function AuthGuard({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { user, isAuthenticated, isLoading, _hasHydrated } = useAuthStore();
  const [authResolved, setAuthResolved] = useState(false);

  const staffSessionActive = useSyncExternalStore(
    subscribeStaffSession,
    getStaffSessionSnapshot,
    () => false,
  );

  const isWorkRoute = pathname.startsWith('/work');
  const isForcedRoute = isForcedPasswordPath(pathname);
  const isSellerRoute = sellerRoutes.some((route) => matchesRoute(pathname, route));
  const isAdminRoute = adminRoutes.some((route) => matchesRoute(pathname, route));

  const isPublicRoute =
    publicRoutes.some((route) => matchesRoute(pathname, route)) ||
    sellerPublicRoutes.some((route) => matchesRoute(pathname, route));

  const isAuthPage = ['/login', '/register', '/forgot-password'].some((route) =>
    matchesRoute(pathname, route),
  );

  const staffRedirectedToOwnerLogin = isStaffOwnerLoginRedirect(pathname, staffSessionActive);

  const staffOnOwnerRoute =
    staffSessionActive &&
    !isWorkRoute &&
    (isSellerRoute || isAdminRoute || staffRedirectedToOwnerLogin);

  // Staff sessions must never load seller/admin shells — redirect immediately.
  useEffect(() => {
    if (isWorkRoute) return;
    if (staffSessionActive && (isSellerRoute || isAdminRoute || staffRedirectedToOwnerLogin)) {
      authTrace('guard-redirect', { pathname, reason: 'staff-on-owner-route' });
      router.replace('/work');
    }
  }, [
    staffSessionActive,
    isWorkRoute,
    isSellerRoute,
    isAdminRoute,
    staffRedirectedToOwnerLogin,
    pathname,
    router,
  ]);

  useEffect(() => {
    if (isWorkRoute) return;

    if (staffSessionActive && (isSellerRoute || isAdminRoute || staffRedirectedToOwnerLogin)) {
      setAuthResolved(true);
      return;
    }

    if (!_hasHydrated || isLoading) {
      authTrace('guard-effect', {
        pathname,
        phase: 'waiting-store',
        _hasHydrated,
        isLoading,
      });
      // Do not reset authResolved here — flipping false unmounts the entire route tree
      // (admin layout + page) and can trigger React hook-order errors (#310) on remount.
      return;
    }

    authTrace('guard-effect', {
      pathname,
      phase: 'checking',
      isAuthenticated,
      role: user?.role ?? null,
    });

    if (isAuthenticated && user?.mustChangePassword === true && !isForcedRoute) {
      const search = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
      const redirect = pathname === '/login' ? search?.get('redirect') : `${pathname}${search?.toString() ? `?${search}` : ''}`;
      router.replace(buildForcedPasswordUrl({ intent: pathname.startsWith('/dashboard') || pathname.startsWith('/seller') || search?.get('intent') === 'seller' ? 'seller' : undefined, redirect }));
      return;
    }

    if (isForcedRoute) {
      if (!isAuthenticated) router.replace('/login');
      else if (user?.mustChangePassword !== true) router.replace(user?.role === 'seller' ? '/seller-onboarding' : user?.role === 'admin' ? '/admin' : '/');
      else setAuthResolved(true);
      return;
    }

    if (!isAuthenticated && !isPublicRoute && !isAuthPage) {
      const intent = isSellerIntentPath(pathname) ? 'seller' : 'customer';
      const redirectPath =
        typeof window !== 'undefined'
          ? `${window.location.pathname}${window.location.search}`
          : pathname;
      authTrace('guard-redirect', { pathname, reason: 'unauthenticated', intent });
      router.push(buildLoginUrl({ intent, redirect: redirectPath }));
      return;
    }

    if (isAuthenticated && isSellerRoute && user?.role !== 'seller' && user?.role !== 'admin') {
      authTrace('guard-redirect', { pathname, reason: 'not-seller' });
      router.push('/seller-onboarding');
      setAuthResolved(true);
      return;
    }

    if (isAuthenticated && isAdminRoute && user?.role !== 'admin') {
      authTrace('guard-redirect', { pathname, reason: 'not-admin' });
      router.push('/');
      setAuthResolved(true);
      return;
    }

    authTrace('guard-resolved', { pathname, isAuthenticated, role: user?.role ?? null });
    setAuthResolved(true);
  }, [
    isWorkRoute,
    isForcedRoute,
    isSellerRoute,
    isAdminRoute,
    _hasHydrated,
    isLoading,
    isAuthenticated,
    user,
    pathname,
    router,
    isPublicRoute,
    staffSessionActive,
    staffRedirectedToOwnerLogin,
    isAuthPage,
  ]);

  if (isWorkRoute) {
    return <>{children}</>;
  }

  if (staffOnOwnerRoute || (isForcedRoute && (!isAuthenticated || user?.mustChangePassword !== true)) || (isAuthenticated && user?.mustChangePassword === true && !isForcedRoute)) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  const needsCustomerAuth =
    !isAuthenticated && isCustomerProtectedRoute(pathname);

  const awaitingAuth =
    !isPublicRoute &&
    !isAuthPage &&
    !authResolved &&
    (!_hasHydrated || isLoading || needsCustomerAuth);

  if (awaitingAuth) {
    authTrace('guard-await', {
      pathname,
      _hasHydrated,
      isLoading,
      authResolved,
    });
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  return <>{children}</>;
}
