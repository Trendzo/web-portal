import { useMemo } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, BarChart3, Bell, Building2, CalendarDays, FileText, FileSpreadsheet, LayoutDashboard, Package, Pencil, Receipt, ScanLine, ShieldCheck, ShoppingBag, Tag, TrendingUp, FileCheck, Users, Wallet } from 'lucide-react';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import {
  SidebarShell,
  filterSidebarGroups,
  type SidebarGroup,
} from '@/components/shell/SidebarShell';
import { RoleGate } from '@/components/shell/RoleGate';
import { StoreOnlineToggle } from '@/components/retailer/StoreOnlineToggle';
import { ImpersonationBanner } from '@/components/shell/ImpersonationBanner';
import { ComplianceFloorBanner } from '@/components/shell/ComplianceFloorBanner';
import { Skeleton } from '@/components/ui/skeleton';
import { useRetailerBanners } from '@/lib/banner-triggers';
import { useAuth } from '@/lib/auth';
import { isOpenToUnverified, isUnverified } from '@/lib/gate';
import { VerificationRequired } from '@/components/retailer/verification-required';
import type { RetailerMe, Store } from '@/lib/types';

/**
 * Storefront sits in the sidebar while the retailer still needs to act on it
 * (pre-submission and during admin review). Once the store is approved, it
 * falls out of the daily workflow and we hide it — "View storefront" remains
 * one click away from the Overview page when needed.
 *
 * Brands link is hidden from the sidebar — retailers reach the brand library
 * inline from the New Listing wizard. Route is still registered for that path.
 */
function buildGroups(store: Store | null, opts: { unverified: boolean; verificationOpen: boolean }): SidebarGroup[] {
  const showStorefront = !store || store.status !== 'active';
  // Money surfaces need a verified store; an unverified one only sees what it can use.
  const verified = !opts.unverified;
  const showOrders = verified && store && (store.status === 'active' || store.status === 'paused');
  return [
    {
      label: 'Workspace',
      items: [
        { to: '/retailer/dashboard', label: 'Overview', end: true, icon: LayoutDashboard },
        // The way to get verified (and, once verified, the periodic document check when one is open).
        ...(opts.unverified || opts.verificationOpen
          ? [{ to: '/retailer/verification', label: 'Verification', end: true, icon: ShieldCheck }]
          : []),
        // Storefront stays up top only while onboarding needs attention; once
        // approved it becomes "Store settings" and moves to the bottom of the
        // Settings group with the other configure-once items.
        ...(showStorefront
          ? [{ to: '/retailer/store', label: 'Storefront', end: true, icon: Building2, action: 'store.view_profile' }]
          : []),
      ],
    },
    ...(showOrders
      ? [
          {
            label: 'Orders',
            items: [
              { to: '/retailer/orders', label: 'Orders', end: false, icon: Receipt, action: 'orders.view' },
              { to: '/retailer/disputes', label: 'Disputes', end: true, icon: AlertTriangle, action: 'disputes.view' },
            ],
          },
        ]
      : []),
    {
      label: 'Catalog',
      items: [
        { to: '/retailer/listings', label: 'Products', end: false, icon: Package, action: 'listings.view' },
        // Hidden from sidebar (routes still live) — 2026-07-04
        // { to: '/retailer/inventory', label: 'Inventory', end: true, icon: Warehouse, action: 'inventory.view' },
        // { to: '/retailer/pricing', label: 'Pricing', end: true, icon: Tag, action: 'listings.view' },
        // { to: '/retailer/attribute-templates', label: 'Attribute templates', end: false, icon: SlidersHorizontal, action: 'attribute_templates.view' },
        // { to: '/retailer/ai-catalog', label: 'AI catalog', end: false, icon: Images, action: 'ai_catalog.generate' },
      ],
    },
    ...(verified ? [{
      label: 'Marketing',
      items: [
        { to: '/retailer/voucher-batch', label: 'Voucher batches', end: true, icon: Tag, action: 'vouchers.view' },
      ],
    }] : []),
    ...(verified ? [{
      label: 'Finance',
      items: [
        // Two top-level items; sub-pages absorbed via tabs on the hub pages.
        // Fees moved into Store settings → KYC. Direct routes (tax-invoices,
        // commission-invoices, billing-statements, payouts/upcoming,
        // early-disbursement) stay registered so cross-links and bookmarks work.
        { to: '/retailer/invoices', label: 'Invoices', end: true, icon: FileText, action: 'invoicing.view' },
        { to: '/retailer/payouts', label: 'Payouts', end: true, icon: Wallet, action: 'payouts.view' },
        { to: '/retailer/profit', label: 'Profit', end: false, icon: TrendingUp, action: 'finance.view' },
        { to: '/retailer/itc', label: 'Input credit', end: false, icon: FileCheck, action: 'finance.view' },
        { to: '/retailer/purchases', label: 'Purchases', end: false, icon: ShoppingBag, action: 'finance.view' },
        { to: '/retailer/gst-export', label: 'CA export', end: true, icon: FileSpreadsheet, action: 'gst.export' },
      ],
    }] : []),
    ...(verified ? [{
      label: 'Analytics',
      items: [
        // Single sidebar entry. The hub holds every report as a chart-first
        // tab; old per-report routes redirect in so bookmarks keep working.
        { to: '/retailer/reports', label: 'Analytics', end: true, icon: BarChart3, action: 'reports.view' },
      ],
    }] : []),
    {
      // Consolidated under one heading: store ops, compliance, team, and
      // notifications/holidays/pickup config. These are configure-once items
      // not in the daily flow. Inbox is reachable via the top-bar bell.
      label: 'Settings',
      items: [
        { to: '/retailer/staff', label: 'Staff', end: true, icon: Users, action: 'staff.list' },
        { to: '/retailer/change-requests', label: 'Change requests', end: true, icon: Pencil, action: 'change_requests.view' },
        { to: '/retailer/inbox', label: 'Notifications', end: true, icon: Bell, action: 'notifications.read' },
        { to: '/retailer/holiday-calendar', label: 'Holiday calendar', end: true, icon: CalendarDays, action: 'store.holidays_edit' },
        // Pickup slots hidden for now (route still registered). Uncomment to restore.
        // { to: '/retailer/pickup-slots', label: 'Pickup slots', end: true, icon: CalendarDays, action: 'store.edit_profile' },
        ...(!showStorefront
          ? [{ to: '/retailer/store', label: 'Store settings', end: true, icon: Building2, action: 'store.view_profile' }]
          : []),
      ],
    },
  ];
}

export default function RetailerLayout() {
  // Reuses the same query key as dashboard.tsx — React Query dedups, so this adds
  // no extra network round-trip when both are mounted.
  const { data, isPending } = useQuery({
    queryKey: ['retailer', 'me'],
    queryFn: () => api<RetailerMe>('/retailer/me'),
  });
  const { pathname } = useLocation();
  const permissions = useAuth((s) =>
    s.session?.kind === 'retailer' ? s.session.permissions : undefined,
  );
  const setPermissions = useAuth((s) => s.setPermissions);
  // Re-fetch permissions on every layout mount so admin sub-role matrix edits
  // take effect on the next nav without forcing a fresh sign-in. Login flow
  // hydrates these once; this query keeps them current with a 5-minute stale
  // window so we don't hammer the endpoint on tab switches.
  useQuery({
    queryKey: ['retailer', 'me', 'permissions'],
    queryFn: async () => {
      const res = await api<{ permissions: Record<string, boolean> }>('/retailer/me/permissions');
      setPermissions(res.permissions);
      return res.permissions;
    },
    staleTime: 5 * 60 * 1000,
    refetchOnMount: 'always',
  });
  const unverified = isUnverified(data?.retailer, data?.store);
  const verificationOpen = data?.verification != null && data.verification.status !== 'none' && data.verification.verified;
  const groups = useMemo(() => {
    const built = buildGroups(data?.store ?? null, { unverified, verificationOpen });
    return filterSidebarGroups(built, permissions);
  }, [data?.store, permissions, unverified, verificationOpen]);
  useRetailerBanners();

  // Counter (offline POS) is a per-retailer opt-in on top of the store being
  // live. Lives in the top bar rather than the sidebar — it's a mode switch
  // into the selling screen, not a page in the daily browse flow.
  const store = data?.store ?? null;
  const showRegister =
    store &&
    (store.status === 'active' || store.status === 'paused') &&
    store.posBillingEnabled === true &&
    (!permissions || permissions['pos.sell'] === true);
  // Online/offline (accepting orders) switch — only meaningful on a live store.
  const showOnlineToggle = store != null && store.status === 'active';

  return (
    <RoleGate kind="retailer">
      <ImpersonationBanner />
      {/* Performance floors are a verified-only report. */}
      {data?.store?.verifiedAt ? <ComplianceFloorBanner /> : null}
      <SidebarShell
        kindLabel="Retailer"
        groups={groups}
        searchHint="Search pages, products, orders…"
        paletteScope="retailer"
        content={
          // Until /me says whether the store is verified, a page that needs it must not
          // mount: its requests would be refused and it would flash before the prompt.
          isOpenToUnverified(pathname) ? undefined
          : isPending ? <Skeleton className="m-8 h-12 w-2/3" />
          : unverified ? <VerificationRequired />
          : undefined
        }
        headerActions={
          showOnlineToggle || showRegister ? (
            <>
              {showOnlineToggle && store && <StoreOnlineToggle store={store} />}
              {showRegister && (
                <NavLink
                  to="/retailer/pos"
                  className={({ isActive }) =>
                    cn(
                      'flex h-9 items-center gap-2 rounded-full px-3.5 text-[13px] font-medium press',
                      isActive ? 'bg-ink text-bg' : 'bg-bg-3 text-ink-2 hover:bg-bg-4',
                    )
                  }
                >
                  <ScanLine className="size-4" />
                  <span className="hidden sm:inline">Register</span>
                </NavLink>
              )}
            </>
          ) : undefined
        }
      />
    </RoleGate>
  );
}
