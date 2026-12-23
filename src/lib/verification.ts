/**
 * Wire types and status presentation for the ONE verification-cycle shape the backend returns
 * from both the retailer (`GET /retailer/verification`) and admin (`/admin/compliance/kyc`)
 * endpoints (`shapeKycCycle` in the backend). Keep this file in step with that serializer.
 */
import type { Tone } from '@/lib/status';

export type VerificationKind = 'initial' | 'renewal';

/** pending → submitted → approved | changes_requested | rejected; `overdue` is renewal-only. */
export type VerificationStatus =
  | 'pending'
  | 'submitted'
  | 'approved'
  | 'changes_requested'
  | 'rejected'
  | 'overdue';

export type FieldReview = { status: 'ok' | 'needs_change'; note?: string | undefined };

export type VerificationFieldKey =
  | 'registered_name'
  | 'owner_name'
  | 'email'
  | 'gstin'
  | 'pan'
  | 'address'
  | 'bank';

export type VerificationAddress = { line: string; pincode: string; stateCode: string; lat: number; lng: number };
export type VerificationBank = { accountHolder: string; accountNumber: string; ifsc: string };

export type VerificationFieldValue = string | VerificationAddress | VerificationBank | null;

export type VerificationField = {
  key: VerificationFieldKey;
  label: string;
  required: boolean;
  value: VerificationFieldValue;
  review: FieldReview | null;
  editable: boolean;
};

export type VerificationDocStatus = 'missing' | 'pending_review' | 'verified' | 'rejected';

export type VerificationDocument = {
  id: string | null;
  kind: string;
  label: string;
  required: boolean;
  status: VerificationDocStatus;
  uploadedAt: string | null;
  fileUrl: string | null;
  reviewedAt: string | null;
  reviewerNote: string | null;
  editable: boolean;
};

export type VerificationCycle = {
  id: string;
  storeId: string;
  storeName: string | null;
  kind: VerificationKind;
  status: VerificationStatus;
  dueAt: string | null;
  gracePeriodEndsAt: string | null;
  createdAt: string;
  submittedAt: string | null;
  decidedAt: string | null;
  decidedByAccountId: string | null;
  /** Why the cycle was sent back or declined. */
  decisionReason: string | null;
  retailerNote: string | null;
  lastVerifiedAt: string | null;
  /** Business details: initial cycles only (renewals re-check documents). */
  fields: VerificationField[];
  documents: VerificationDocument[];
  /** Admin detail only: whether the store is already verified. */
  storeVerified?: boolean;
};

export type VerificationState = {
  verified: boolean;
  verifiedAt: string | null;
  requirements: {
    fields: Array<{ key: VerificationFieldKey; label: string }>;
    requiredDocs: Array<{ kind: string; label: string }>;
    optionalDocs: Array<{ kind: string; label: string }>;
  };
  cycle: VerificationCycle | null;
  lastDecision: {
    kind: VerificationKind;
    status: string;
    reason: string | null;
    decidedAt: string | null;
  } | null;
};

export function verificationStatusMeta(s: VerificationStatus): { label: string; tone: Tone } {
  switch (s) {
    case 'pending':
      return { label: 'In progress', tone: 'warning' };
    case 'submitted':
      return { label: 'Under review', tone: 'info' };
    case 'approved':
      return { label: 'Approved', tone: 'success' };
    case 'changes_requested':
      return { label: 'Changes requested', tone: 'warning' };
    case 'rejected':
      return { label: 'Declined', tone: 'danger' };
    case 'overdue':
      return { label: 'Overdue', tone: 'danger' };
  }
}

export function verificationDocStatusMeta(s: VerificationDocStatus): { label: string; tone: Tone } {
  switch (s) {
    case 'missing':
      return { label: 'Not uploaded', tone: 'neutral' };
    case 'pending_review':
      return { label: 'Pending review', tone: 'warning' };
    case 'verified':
      return { label: 'Verified', tone: 'success' };
    case 'rejected':
      return { label: 'Needs replacing', tone: 'danger' };
  }
}

/** True when a field value counts as provided (mirrors the server's completeness check loosely). */
export function hasValue(v: VerificationFieldValue): boolean {
  if (v == null) return false;
  if (typeof v === 'string') return v.trim() !== '';
  return Object.values(v).every((x) => x !== '' && x != null);
}

export const verificationKindLabel = (k: VerificationKind) => (k === 'initial' ? 'Store verification' : 'Document renewal');

/** One-line, human rendering of a field value for review lists. */
export function formatFieldValue(key: VerificationFieldKey, value: VerificationFieldValue): string {
  if (value == null || value === '') return '—';
  if (typeof value === 'string') return value;
  if (key === 'address' && 'line' in value) {
    return [value.line, value.pincode, value.stateCode && `state ${value.stateCode}`].filter(Boolean).join(', ');
  }
  if ('accountNumber' in value) {
    return [value.accountHolder, value.accountNumber && `A/C ${value.accountNumber}`, value.ifsc].filter(Boolean).join(' · ');
  }
  return '—';
}
