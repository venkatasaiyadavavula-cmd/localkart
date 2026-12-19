export type SellerShopStatus = 'pending' | 'approved' | 'rejected' | 'suspended';

const VALID_STATUSES = new Set<SellerShopStatus>([
  'pending',
  'approved',
  'rejected',
  'suspended',
]);

export interface SellerShopUser {
  id?: string;
  role?: string;
  shopId?: string;
  shopName?: string | null;
  shopStatus?: string | null;
  suspensionReason?: 'commission_overdue' | 'admin' | string | null;
  suspensionNote?: string | null;
  shop?: {
    id?: string;
    name?: string;
    status?: string;
    createdAt?: string;
    suspensionReason?: 'commission_overdue' | 'admin' | string | null;
    suspensionNote?: string | null;
  };
}

export interface SellerShopContext {
  hasShop: boolean;
  shopId?: string;
  shopName?: string;
  shopStatus?: SellerShopStatus | null;
  suspensionReason?: string | null;
  suspensionNote?: string | null;
  submittedAt?: string | null;
}

export function normalizeSellerShopStatus(
  status: string | null | undefined,
): SellerShopStatus | null {
  if (!status) return null;
  return VALID_STATUSES.has(status as SellerShopStatus)
    ? (status as SellerShopStatus)
    : null;
}

export function resolveSellerShopContext(
  user: SellerShopUser | null | undefined,
): SellerShopContext {
  const shopId = user?.shop?.id || user?.shopId;
  const hasShop = !!shopId || !!user?.shop;

  return {
    hasShop,
    shopId,
    shopName: user?.shop?.name ?? user?.shopName ?? undefined,
    shopStatus: normalizeSellerShopStatus(
      user?.shop?.status ?? user?.shopStatus ?? null,
    ),
    suspensionReason: user?.shop?.suspensionReason ?? user?.suspensionReason ?? null,
    suspensionNote: user?.shop?.suspensionNote ?? user?.suspensionNote ?? null,
    submittedAt: user?.shop?.createdAt ?? null,
  };
}

/** True only when the seller has no shop record yet. */
export function shouldShowOnboardingForm(ctx: SellerShopContext): boolean {
  return !ctx.hasShop;
}

export function shouldShowPendingScreen(ctx: SellerShopContext): boolean {
  return ctx.hasShop && ctx.shopStatus === 'pending';
}

export function shouldShowRejectedScreen(ctx: SellerShopContext): boolean {
  return ctx.hasShop && ctx.shopStatus === 'rejected';
}

export function shouldShowSuspendedScreen(ctx: SellerShopContext): boolean {
  return ctx.hasShop && ctx.shopStatus === 'suspended';
}

export function shouldAllowDashboard(ctx: SellerShopContext): boolean {
  return ctx.hasShop && ctx.shopStatus === 'approved';
}
