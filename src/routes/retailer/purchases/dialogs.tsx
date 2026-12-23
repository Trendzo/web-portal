/** The three small forms used from more than one page: record an expense, pay a supplier, give a reason. */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import {
  errorText, EXPENSE_CATEGORIES, newKey, PAY_METHODS, toPaise, toRupees, uploadAttachment,
  type Bill, type ExpenseCategory, type PayMethod, type Supplier,
} from '@/lib/finance';
import { istToday } from '@/lib/ist';
import { formatPaise } from '@/lib/status';
import { usePermission } from '@/lib/use-permission';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Choice, Field } from './fields';

/** Every money write changes what several pages show. */
export function useRefreshBooks() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ['retailer', 'finance'] });
    void qc.invalidateQueries({ queryKey: ['retailer', 'pos'] });
  };
}

export function ExpenseDialog({ onClose }: { onClose: () => void }) {
  const refresh = useRefreshBooks();
  // Without the books, only petty cash out of the drawer can be recorded.
  const keepsBooks = usePermission('purchases.manage');
  const [key] = useState(newKey);
  const [category, setCategory] = useState<ExpenseCategory>('supplies');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(istToday);
  const [method, setMethod] = useState<PayMethod>('cash');
  const [fromDrawer, setFromDrawer] = useState(true);
  const [file, setFile] = useState<File | null>(null);
  const paise = toPaise(amount);
  const save = useMutation({
    mutationFn: async () => {
      const attachmentId = file ? await uploadAttachment(file) : undefined;
      return api('/retailer/finance/expenses', {
        method: 'POST',
        body: {
          clientKey: key, category, description: description.trim(), amountPaise: paise, expenseDate: date, attachmentId,
          paid: { method, fromDrawer: method === 'cash' && fromDrawer },
        },
      });
    },
    onSuccess: () => {
      toast.success('Expense recorded');
      refresh();
      onClose();
    },
    onError: (e) => toast.error(errorText(e, 'Could not record the expense')),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>Record an expense</DialogTitle></DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Category">
            <Choice value={category} onChange={(e) => setCategory(e.target.value as ExpenseCategory)}>
              {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </Choice>
          </Field>
          <Field label="Amount (₹)"><Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
          <Field label="What for" className="sm:col-span-2"><Input value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
          {keepsBooks && (
            <>
              <Field label="Date"><Input type="date" value={date} max={istToday()} onChange={(e) => setDate(e.target.value)} /></Field>
              <Field label="Paid by">
                <Choice value={method} onChange={(e) => setMethod(e.target.value as PayMethod)}>
                  {PAY_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
                </Choice>
              </Field>
            </>
          )}
          {keepsBooks && method === 'cash' && (
            <label className="flex items-center gap-2 text-[13px] text-ink sm:col-span-2">
              <input type="checkbox" checked={fromDrawer} onChange={(e) => setFromDrawer(e.target.checked)} />
              Taken from the counter drawer
            </label>
          )}
          <Field label="Receipt (photo or PDF)" className="sm:col-span-2">
            <input type="file" accept="image/*,application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="text-[13px]" />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose}>Cancel</Button>
          <Button variant="accent" size="sm" disabled={!paise || !description.trim() || save.isPending} onClick={() => save.mutate()}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Pay a supplier (against their unpaid bills, the rest kept as an advance), or record money they sent back. */
export function PaymentDialog({ supplier, direction, onClose }: { supplier: Supplier; direction: 'out' | 'in'; onClose: () => void }) {
  const refresh = useRefreshBooks();
  const [key] = useState(newKey);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(istToday);
  const [method, setMethod] = useState<PayMethod>('upi');
  const [fromDrawer, setFromDrawer] = useState(false);
  const [reference, setReference] = useState('');
  const paise = toPaise(amount);
  const bills = useQuery({
    queryKey: ['retailer', 'finance', 'bills', 'supplier', supplier.id],
    queryFn: () => api<Bill[]>(`/retailer/finance/purchase-bills?supplierId=${supplier.id}&status=posted&limit=200`),
  });
  const unpaid = (bills.data ?? []).filter((b) => b.outstandingPaise > 0).sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? ''));

  /** Oldest due first, until the money runs out. */
  let left = paise ?? 0;
  const allocations = direction === 'out' ? unpaid.flatMap((b) => {
    const share = Math.min(left, b.outstandingPaise);
    left -= share;
    return share > 0 ? [{ billId: b.id, amountPaise: share, label: b.supplierBillNo ?? b.id }] : [];
  }) : [];

  const save = useMutation({
    mutationFn: () =>
      api('/retailer/finance/payments', {
        method: 'POST',
        body: {
          clientKey: key, supplierId: supplier.id, direction, amountPaise: paise, method, paidDate: date,
          fromDrawer: method === 'cash' && fromDrawer, reference: reference.trim() || null,
          ...(direction === 'out' && { allocations: allocations.map(({ billId, amountPaise }) => ({ billId, amountPaise })) }),
        },
      }),
    onSuccess: () => {
      toast.success(direction === 'out' ? 'Payment recorded' : 'Refund recorded');
      refresh();
      onClose();
    },
    onError: (e) => toast.error(errorText(e, 'Could not record it')),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{direction === 'out' ? `Pay ${supplier.name}` : `Refund from ${supplier.name}`}</DialogTitle></DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Amount (₹)"><Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
          <Field label="Date"><Input type="date" value={date} max={istToday()} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field label="Method">
            <Choice value={method} onChange={(e) => setMethod(e.target.value as PayMethod)}>
              {PAY_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
            </Choice>
          </Field>
          <Field label="Reference"><Input value={reference} onChange={(e) => setReference(e.target.value)} /></Field>
          {method === 'cash' && (
            <label className="flex items-center gap-2 text-[13px] text-ink sm:col-span-2">
              <input type="checkbox" checked={fromDrawer} onChange={(e) => setFromDrawer(e.target.checked)} />
              {direction === 'out' ? 'Taken from the counter drawer' : 'Put into the counter drawer'}
            </label>
          )}
        </div>
        {direction === 'out' && !!paise && (
          <div className="mt-2 text-[12.5px] text-ink-3">
            {allocations.map((a) => <div key={a.billId}>Bill {a.label}: {formatPaise(a.amountPaise)}</div>)}
            {left > 0 && <div>Kept as an advance: ₹{toRupees(left)}</div>}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose}>Cancel</Button>
          <Button variant="accent" size="sm" disabled={!paise || bills.isLoading || save.isPending} onClick={() => save.mutate()}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ReasonDialog({ title, path, onClose }: { title: string; path: string; onClose: () => void }) {
  const refresh = useRefreshBooks();
  const [reason, setReason] = useState('');
  const save = useMutation({
    mutationFn: () => api(path, { method: 'POST', body: { reason: reason.trim() } }),
    onSuccess: () => {
      refresh();
      onClose();
    },
    onError: (e) => toast.error(errorText(e, 'Could not void it')),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{title}</DialogTitle></DialogHeader>
        <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why (kept in the record)" />
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose}>Cancel</Button>
          <Button variant="accent" size="sm" disabled={reason.trim().length < 3 || save.isPending} onClick={() => save.mutate()}>Void</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
