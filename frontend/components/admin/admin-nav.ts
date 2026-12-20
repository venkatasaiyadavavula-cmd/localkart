import {
  LayoutDashboard,
  Store,
  Package,
  ShoppingBag,
  DollarSign,
  AlertTriangle,
  Users,
  Megaphone,
  Settings,
  KeyRound,
  type LucideIcon,
} from 'lucide-react';

export interface AdminNavItem {
  icon: LucideIcon;
  label: string;
  href: string;
}

export const adminNavItems: AdminNavItem[] = [
  { icon: LayoutDashboard, label: 'Dashboard', href: '/admin' },
  { icon: Store, label: 'Sellers', href: '/admin/sellers' },
  { icon: Package, label: 'Products', href: '/admin/products' },
  { icon: ShoppingBag, label: 'Orders', href: '/admin/orders' },
  { icon: DollarSign, label: 'Commissions', href: '/admin/commissions' },
  { icon: Megaphone, label: 'Ad campaigns', href: '/admin/ad-campaigns' },
  { icon: AlertTriangle, label: 'Disputes', href: '/admin/disputes' },
  { icon: Users, label: 'Users', href: '/admin/users' },
  { icon: Users, label: 'Customers', href: '/admin/customers' },
  { icon: Settings, label: 'Settings', href: '/admin/settings' },
  { icon: KeyRound, label: 'Change password', href: '/admin/change-password' },
];
