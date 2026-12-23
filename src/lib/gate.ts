import type { RetailerProfile, Store, StoreStatus } from './types';

/**
 * The retailer's current "can I work here" gate. Drives the GateNotice banner shown
 * upfront and the disabling of mutation triggers (e.g. New product button).
 *
 * `ready` and `unverified` both let the retailer build products; only `ready` can sell.
 * The server is the authority (publishing, orders, POS and payouts need a verified store
 * and answer 403 `verification_required`); this mirrors it so the user knows in advance.
 */
export type Gate =
  | { state: 'ready' }
  /** Signed up, store not yet verified: drafts and setup yes, going live and orders no. */
  | { state: 'unverified' }
  | { state: 'retailer_terminated' }
  | { state: 'account_closed' }
  | { state: 'no_store' }
  | { state: 'store_blocked'; status: StoreStatus }
  // Banner-only gates. These bubble up to BannerStack for a non-blocking warning
  // instead of disabling the product pages.
  | { state: 'kyc_overdue'; dueAt: string }
  | { state: 'floor_breached'; metric: string }
  | { state: 'suspended'; reason: string | null };

/** Derive the gate from the latest retailer + store snapshot (from `/retailer/me`). */
export function deriveGate(
  retailer: RetailerProfile | null | undefined,
  store: Store | null | undefined,
): Gate {
  // Still loading: nothing can be done yet.
  if (!retailer) return { state: 'no_store' };
  if (retailer.status === 'terminated') return { state: 'retailer_terminated' };
  // Owner-requested closure: the store is offline but the account keeps full access
  // so it can file a reopen request — point there instead of a generic block.
  if (retailer.status === 'closed') return { state: 'account_closed' };
  if (!store) return { state: 'no_store' };
  // onboarding = signed up (or provisioned), retailer adds inventory before going live.
  if (store.status === 'onboarding' || store.status === 'active') {
    return store.verifiedAt ? { state: 'ready' } : { state: 'unverified' };
  }
  return { state: 'store_blocked', status: store.status };
}

/** May the retailer work in the product pages (create, edit, upload)? Going live is the server's call. */
export function canManageProducts(gate: Gate): boolean {
  return gate.state === 'ready' || gate.state === 'unverified';
}

/** Route prefixes an unverified store may open; everything else needs verification (mirrors the backend route policy). */
const OPEN_TO_UNVERIFIED = [
  '/retailer/dashboard',
  '/retailer/listings',
  '/retailer/brands',
  '/retailer/store',
  '/retailer/verification',
  '/retailer/inbox',
  '/retailer/notification-prefs',
  '/retailer/change-requests',
  '/retailer/staff',
  '/retailer/holiday-calendar',
  '/retailer/disputes',
];

export function isOpenToUnverified(pathname: string): boolean {
  return OPEN_TO_UNVERIFIED.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/** A signed-in, active account whose store has not been verified yet. */
export function isUnverified(
  retailer: RetailerProfile | null | undefined,
  store: Store | null | undefined,
): boolean {
  return retailer?.status === 'active' && !!store && !store.verifiedAt;
}
