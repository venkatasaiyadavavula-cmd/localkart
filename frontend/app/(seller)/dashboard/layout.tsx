import { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { SellerHeader } from '@/components/seller/seller-header';
import { SellerSidebar } from '@/components/seller/seller-sidebar';
import { SellerSuspendedGate } from '@/components/seller/seller-suspended-gate';
import { SellerShopStatusScreen } from '@/components/seller/seller-shop-status-screen';
import { getServerSession, hasAccessTokenCookie } from '@/lib/auth';
import { authTrace } from '@/lib/auth-trace';
import { resolveSellerShopContext } from '@/lib/seller-shop-routing';
import { buildForcedPasswordUrl } from '@/lib/auth-routes';

export const metadata: Metadata = {
  title: {
    default: 'Seller Dashboard',
    template: '%s | Seller Dashboard | LocalKart',
  },
};

export default async function SellerDashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const hasToken = hasAccessTokenCookie();
  const session = await getServerSession();

  if (!session) {
    if (!hasToken) {
      authTrace('seller-layout', { action: 'redirect-login', reason: 'no-token' });
      redirect('/login?intent=seller&redirect=/dashboard');
    }
    // Cookie present but profile could not be validated (transient API failure).
    // Defer to client AuthGuard instead of falsely redirecting a logged-in seller.
    authTrace('seller-layout', { action: 'defer-client', reason: 'session-unresolved' });
  } else if (session.user.mustChangePassword === true) {
    redirect(buildForcedPasswordUrl({ intent: 'seller', redirect: '/dashboard' }));
  } else if (session.user.role !== 'seller') {
    authTrace('seller-layout', { action: 'redirect-onboarding', role: session.user.role });
    redirect('/seller-onboarding');
  } else {
    const hasShop = !!(session.user.shopId ?? session.user.shop?.id);
    if (!hasShop) {
      authTrace('seller-layout', { action: 'redirect-onboarding' });
      redirect('/seller-onboarding');
    }
  }

  const shopCtx = resolveSellerShopContext(session?.user);
  const { shopStatus, shopName, submittedAt } = shopCtx;

  if (shopStatus === 'pending') {
    authTrace('seller-layout', { action: 'pending-screen', shopStatus });
    return (
      <div className="flex min-h-screen bg-muted/20">
        <SellerShopStatusScreen initialStatus="pending" shopName={shopName} submittedAt={submittedAt} />
      </div>
    );
  }

  if (shopStatus === 'rejected') {
    authTrace('seller-layout', { action: 'rejected-screen', shopStatus });
    return (
      <div className="flex min-h-screen bg-muted/20">
        <SellerShopStatusScreen initialStatus="rejected" shopName={shopName} />
      </div>
    );
  }

  if (shopStatus === 'suspended') {
    authTrace('seller-layout', { action: 'suspended-screen', shopStatus });
    return (
      <div className="flex min-h-screen bg-muted/20">
        <SellerShopStatusScreen initialStatus="suspended" shopName={shopName} />
      </div>
    );
  }

  return (
    <SellerSuspendedGate>
      <div className="flex min-h-screen bg-muted/20">
        <SellerSidebar />
        <div className="flex min-w-0 flex-1 flex-col lg:pl-64">
          <SellerHeader />
          <main className="min-w-0 flex-1 p-4 pb-20 md:p-6 md:pb-8 lg:p-8">{children}</main>
        </div>
      </div>
    </SellerSuspendedGate>
  );
}
