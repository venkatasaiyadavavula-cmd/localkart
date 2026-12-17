import { redirect } from 'next/navigation';
import { SellerOnboardingGate } from '@/components/seller/seller-onboarding-gate';
import { SellerShopStatusScreen } from '@/components/seller/seller-shop-status-screen';
import { getServerSession, hasAccessTokenCookie } from '@/lib/auth';
import { buildForcedPasswordUrl } from '@/lib/auth-routes';
import { authTrace } from '@/lib/auth-trace';
import {
  resolveSellerShopContext,
  shouldAllowDashboard,
  shouldShowPendingScreen,
  shouldShowRejectedScreen,
  shouldShowSuspendedScreen,
} from '@/lib/seller-shop-routing';

export default async function SellerOnboardingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const hasToken = hasAccessTokenCookie();
  const session = await getServerSession();

  if (!session) {
    if (!hasToken) {
      authTrace('seller-layout', { action: 'redirect-login', route: 'onboarding' });
      redirect('/login?intent=seller&redirect=/seller-onboarding');
    }
    return <SellerOnboardingGate>{children}</SellerOnboardingGate>;
  }

  if (session.user.mustChangePassword === true) redirect(buildForcedPasswordUrl({ intent: 'seller', redirect: '/seller-onboarding' }));

  // Authenticated customers without a shop are expected here — role upgrades after createShop.
  const ctx = resolveSellerShopContext(session.user);

  if (shouldAllowDashboard(ctx)) {
    authTrace('seller-layout', { action: 'redirect-dashboard', route: 'onboarding', shopStatus: ctx.shopStatus });
    redirect('/dashboard');
  }

  if (shouldShowPendingScreen(ctx)) {
    authTrace('seller-layout', { action: 'pending-screen', route: 'onboarding', shopStatus: ctx.shopStatus });
    return (
      <SellerShopStatusScreen initialStatus="pending" shopName={ctx.shopName} submittedAt={ctx.submittedAt} />
    );
  }

  if (shouldShowRejectedScreen(ctx)) {
    authTrace('seller-layout', { action: 'rejected-screen', route: 'onboarding', shopStatus: ctx.shopStatus });
    return <SellerShopStatusScreen initialStatus="rejected" shopName={ctx.shopName} />;
  }

  if (shouldShowSuspendedScreen(ctx)) {
    authTrace('seller-layout', { action: 'suspended-screen', route: 'onboarding', shopStatus: ctx.shopStatus });
    return <SellerShopStatusScreen initialStatus="suspended" shopName={ctx.shopName} />;
  }

  return <SellerOnboardingGate>{children}</SellerOnboardingGate>;
}
