/** The buy side of a store's books: shapes returned by `/retailer/finance`, and the small helpers its pages share. */
import { getToken } from './auth';
import { api, ApiError, BASE } from './api';

export const EXPENSE_CATEGORIES = [
  'rent', 'utilities', 'salaries', 'freight', 'packaging', 'repairs', 'marketing', 'supplies', 'fees', 'other',
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];
export const PAY_METHODS = ['cash', 'upi', 'bank', 'cheque'] as const;
export type PayMethod = (typeof PAY_METHODS)[number];

export type Supplier = {
  id: string;
  name: string;
  gstin: string | null;
  stateCode: string;
  phone: string | null;
  address: string | null;
  creditDays: number;
  openingBalancePaise: number;
  archivedAt: string | null;
};

export type BillStatus = 'draft' | 'posted' | 'reversed' | 'voided' | 'cancelled';
export type BillLine = {
  id: string;
  variantId: string | null;
  expenseCategory: ExpenseCategory | null;
  description: string;
  hsn: string | null;
  qty: number;
  returnedQty: number;
  unitCostPaise: number;
  discountPaise: number;
  taxablePaise: number;
  rateBp: number | null;
  cessPaise: number;
  itcStatus: 'eligible' | 'ineligible' | 'deferred';
};
export type Bill = {
  id: string;
  supplierId: string | null;
  supplierName: string | null;
  status: BillStatus;
  supplierBillNo: string | null;
  billDate: string | null;
  dueDate: string | null;
  reverseCharge: boolean;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  cessPaise: number;
  roundOffPaise: number;
  totalPaise: number;
  payablePaise: number;
  outstandingPaise: number;
  attachmentId: string | null;
  note: string | null;
};
export type BillDetail = Bill & {
  lines: BillLine[];
  returns: { id: string; number: string; returnDate: string; totalPaise: number; reason: string | null }[];
};

export type Payment = {
  id: string;
  supplierId: string | null;
  direction: 'out' | 'in';
  amountPaise: number;
  method: PayMethod;
  fromDrawer: boolean;
  reference: string | null;
  paidDate: string;
  expenseBillId: string | null;
  voidedAt: string | null;
  unallocatedPaise: number;
};

export type Payable = {
  supplierId: string;
  name: string;
  notDuePaise: number;
  days1to30Paise: number;
  days31to60Paise: number;
  days61to90Paise: number;
  over90Paise: number;
  openingPaise: number;
  advancePaise: number;
  balancePaise: number;
};

export type LedgerEntry = {
  date: string;
  kind: 'opening' | 'bill' | 'return' | 'payment' | 'refund';
  refId: string;
  number: string | null;
  amountPaise: number;
  balancePaise: number;
};

/** A typed rupee amount as paise, or null when it is not a plain non-negative amount. */
export function toPaise(rupees: string): number | null {
  const v = rupees.trim();
  return /^\d{1,10}(\.\d{1,2})?$/.test(v) ? Math.round(Number(v) * 100) : null;
}
export const toRupees = (paise: number) => (paise / 100).toFixed(2).replace(/\.00$/, '');

export const newKey = () => crypto.randomUUID();

export const errorText = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

/** Store a photo or PDF of a bill privately; documents refer to it by the returned id. */
export async function uploadAttachment(file: File): Promise<string> {
  const form = new FormData();
  form.append('file', file);
  const token = getToken();
  const res = await fetch(`${BASE}/retailer/finance/attachments`, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: form,
  });
  const json = (await res.json()) as { success: true; data: { id: string } } | { success: false; error: { code: string; message: string } };
  if (!json.success) throw new ApiError(res.status, json.error.code, json.error.message);
  return json.data.id;
}

export async function openAttachment(id: string): Promise<void> {
  const { url } = await api<{ url: string }>(`/retailer/finance/attachments/${id}`);
  window.open(url, '_blank', 'noopener');
}
