/** One purchase bill: a draft being typed, or a posted record with its returns. */
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import {
  errorText, EXPENSE_CATEGORIES, newKey, openAttachment, toPaise, toRupees, uploadAttachment,
  type BillDetail, type ExpenseCategory, type Supplier,
} from '@/lib/finance';
import { istToday } from '@/lib/ist';
import { formatPaise } from '@/lib/status';
import { usePermission } from '@/lib/use-permission';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Page, PageHeader } from '@/components/ui/page';
import { Skeleton } from '@/components/ui/skeleton';
import { ReasonDialog, useRefreshBooks } from './dialogs';
import { Choice, Field } from './fields';
import { STATUS_TONE } from './index';

type Line = {
  key: string;
  variantId: string | null;
  expenseCategory: ExpenseCategory | null;
  description: string;
  hsn: string;
  qty: string;
  cost: string;
  discount: string;
  rate: string;
  cess: string;
  itc: 'eligible' | 'ineligible' | 'deferred';
};

const blank = (over: Partial<Line>): Line => ({
  key: newKey(), variantId: null, expenseCategory: null, description: '', hsn: '', qty: '1', cost: '', discount: '', rate: '', cess: '', itc: 'eligible', ...over,
});

const toBody = (l: Line) => ({
  variantId: l.variantId,
  expenseCategory: l.expenseCategory,
  description: l.description.trim(),
  hsn: l.hsn.trim() || null,
  qty: Number(l.qty),
  unitCostPaise: toPaise(l.cost),
  discountPaise: toPaise(l.discount || '0'),
  rateBp: l.rate === '' ? null : Math.round(Number(l.rate) * 100),
  cessPaise: toPaise(l.cess || '0'),
  itcStatus: l.itc,
});
const valid = (l: Line) =>
  Boolean(l.description.trim()) && Number.isInteger(Number(l.qty)) && Number(l.qty) > 0 && toPaise(l.cost) !== null && toPaise(l.discount || '0') !== null && toPaise(l.cess || '0') !== null;

type Found = { id: string; listingName: string; attributesLabel: string; sku: string | null; pricePaise: number };

function ProductSearch({ onPick }: { onPick: (v: Found) => void }) {
  const [q, setQ] = useState('');
  const { data } = useQuery({
    queryKey: ['retailer', 'inventory', 'pick', q],
    queryFn: () => api<{ rows: Found[] }>(`/retailer/inventory?pageSize=8&q=${encodeURIComponent(q)}`),
    enabled: q.trim().length > 1,
  });
  return (
    <div>
      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Add a product: name or SKU" />
      {q.trim().length > 1 && data && (
        <div className="mt-1 rounded-md border border-line bg-bg">
          {data.rows.length === 0 && <div className="px-3 py-2 text-[13px] text-ink-3">No product found.</div>}
          {data.rows.map((v) => (
            <button key={v.id} type="button" className="block w-full px-3 py-1.5 text-left text-[13px] hover:bg-bg-2" onClick={() => { onPick(v); setQ(''); }}>
              {v.listingName} · {v.attributesLabel} <span className="text-ink-4">{v.sku}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Editor({ bill }: { bill: BillDetail | null }) {
  const navigate = useNavigate();
  const refresh = useRefreshBooks();
  const [key] = useState(newKey);
  const [supplierId, setSupplierId] = useState(bill?.supplierId ?? '');
  const [number, setNumber] = useState(bill?.supplierBillNo ?? '');
  // An existing draft without a date (a photographed bill) stays without one until it is read off the paper.
  const [date, setDate] = useState(bill ? (bill.billDate ?? '') : istToday());
  const [due, setDue] = useState(bill?.dueDate ?? '');
  const [note, setNote] = useState(bill?.note ?? '');
  const [reverseCharge, setReverseCharge] = useState(bill?.reverseCharge ?? false);
  const [printed, setPrinted] = useState(bill && bill.roundOffPaise !== 0 ? toRupees(bill.totalPaise) : '');
  const [attachmentId, setAttachmentId] = useState(bill?.attachmentId ?? null);
  const [lines, setLines] = useState<Line[]>(() =>
    (bill?.lines ?? []).map((l) => blank({
      variantId: l.variantId, expenseCategory: l.expenseCategory, description: l.description, hsn: l.hsn ?? '',
      qty: String(l.qty), cost: toRupees(l.unitCostPaise), discount: l.discountPaise ? toRupees(l.discountPaise) : '',
      rate: l.rateBp === null ? '' : String(l.rateBp / 100), cess: l.cessPaise ? toRupees(l.cessPaise) : '', itc: l.itcStatus,
    })),
  );
  const suppliers = useQuery({ queryKey: ['retailer', 'finance', 'suppliers'], queryFn: () => api<Supplier[]>('/retailer/finance/suppliers') });
  const edit = (k: string, over: Partial<Line>) => setLines((all) => all.map((l) => (l.key === k ? { ...l, ...over } : l)));
  const ready = lines.every(valid) && (!printed || toPaise(printed) !== null);

  async function store(): Promise<string> {
    const body = {
      supplierId: supplierId || null, supplierBillNo: number.trim() || null, billDate: date || null, dueDate: due || null, reverseCharge, attachmentId, note: note.trim() || null,
      ...(printed && { statedTotalPaise: toPaise(printed) }), lines: lines.map(toBody),
    };
    const saved = bill
      ? await api<BillDetail>(`/retailer/finance/purchase-bills/${bill.id}`, { method: 'PUT', body })
      : await api<BillDetail>('/retailer/finance/purchase-bills', { method: 'POST', body: { ...body, clientKey: key } });
    return saved.id;
  }
  const save = useMutation({
    mutationFn: async (post: boolean) => {
      const id = await store();
      // A new draft has an address from here on, even if posting it fails.
      if (!bill) navigate(`/retailer/purchases/bills/${id}`, { replace: true });
      if (post) await api(`/retailer/finance/purchase-bills/${id}/post`, { method: 'POST' });
      return post;
    },
    onSuccess: (post) => {
      toast.success(post ? 'Posted: stock and cost updated' : 'Draft saved');
      refresh();
    },
    onError: (e) => {
      toast.error(errorText(e, 'Could not save the bill'));
      refresh();
    },
  });
  const cancel = useMutation({
    mutationFn: () => api(`/retailer/finance/purchase-bills/${bill!.id}/cancel`, { method: 'POST' }),
    onSuccess: () => {
      refresh();
      navigate('/retailer/purchases');
    },
    onError: (e) => toast.error(errorText(e, 'Could not cancel')),
  });
  async function attach(file: File) {
    try {
      setAttachmentId(await uploadAttachment(file));
    } catch (e) {
      toast.error(errorText(e, 'Could not upload the file'));
    }
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="grid gap-3 p-4 sm:grid-cols-3">
          <Field label="Supplier">
            <Choice value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
              <option value="">Choose…</option>
              {(suppliers.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Choice>
          </Field>
          <Field label="Their bill number"><Input value={number} onChange={(e) => setNumber(e.target.value)} /></Field>
          <Field label="Bill date"><Input type="date" value={date} max={istToday()} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field label="Due date (blank: from their credit days)"><Input type="date" value={due} min={date || undefined} onChange={(e) => setDue(e.target.value)} /></Field>
          <Field label="Total printed on the bill (₹, if it rounds)"><Input inputMode="decimal" value={printed} onChange={(e) => setPrinted(e.target.value)} /></Field>
          <Field label="Note"><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          <Field label="Bill photo or PDF">
            <input type="file" accept="image/*,application/pdf" onChange={(e) => e.target.files?.[0] && void attach(e.target.files[0])} className="text-[13px]" />
            {attachmentId && <button type="button" className="ml-2 text-[12px] underline" onClick={() => void openAttachment(attachmentId)}>View</button>}
          </Field>
          <label className="flex items-center gap-2 self-end text-[13px] text-ink">
            <input type="checkbox" checked={reverseCharge} onChange={(e) => setReverseCharge(e.target.checked)} />
            Reverse charge
          </label>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="space-y-3 p-4">
          {lines.map((l) => (
            <div key={l.key} className="grid gap-2 border-b border-line pb-3 sm:grid-cols-12">
              {l.expenseCategory ? (
                <Field label="Category" className="sm:col-span-2">
                  <Choice value={l.expenseCategory} onChange={(e) => edit(l.key, { expenseCategory: e.target.value as ExpenseCategory })}>
                    {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                  </Choice>
                </Field>
              ) : null}
              <Field label={l.variantId ? 'Product' : 'Description'} className={l.expenseCategory ? 'sm:col-span-2' : 'sm:col-span-4'}>
                <Input value={l.description} onChange={(e) => edit(l.key, { description: e.target.value })} />
              </Field>
              <Field label="HSN" className="sm:col-span-1"><Input value={l.hsn} onChange={(e) => edit(l.key, { hsn: e.target.value })} /></Field>
              <Field label="Qty" className="sm:col-span-1"><Input inputMode="numeric" value={l.qty} onChange={(e) => edit(l.key, { qty: e.target.value })} /></Field>
              <Field label="Rate ₹" className="sm:col-span-2"><Input inputMode="decimal" value={l.cost} onChange={(e) => edit(l.key, { cost: e.target.value })} /></Field>
              <Field label="Discount ₹" className="sm:col-span-1"><Input inputMode="decimal" value={l.discount} onChange={(e) => edit(l.key, { discount: e.target.value })} /></Field>
              <Field label="GST %" className="sm:col-span-1">
                <Choice value={l.rate} onChange={(e) => edit(l.key, { rate: e.target.value })}>
                  <option value="">Choose…</option>
                  {['0', '0.25', '3', '5', '12', '18', '28', '40'].map((r) => <option key={r} value={r}>{r}</option>)}
                </Choice>
              </Field>
              <Field label="Cess ₹" className="sm:col-span-2"><Input inputMode="decimal" value={l.cess} onChange={(e) => edit(l.key, { cess: e.target.value })} /></Field>
              <div className="flex items-end justify-between gap-2 sm:col-span-10">
                <Choice className="w-56" value={l.itc} onChange={(e) => edit(l.key, { itc: e.target.value as Line['itc'] })} aria-label="Input tax credit">
                  <option value="eligible">Input credit allowed</option>
                  <option value="ineligible">Input credit not allowed</option>
                  <option value="deferred">Input credit claimed later</option>
                </Choice>
                <Button variant="outline" size="sm" onClick={() => setLines((all) => all.filter((x) => x.key !== l.key))}>Remove</Button>
              </div>
            </div>
          ))}
          <ProductSearch onPick={(v) => setLines((all) => [...all, blank({ variantId: v.id, description: `${v.listingName} ${v.attributesLabel}` })])} />
          <Button variant="outline" size="sm" onClick={() => setLines((all) => [...all, blank({ expenseCategory: 'freight' })])}>
            Add a charge (freight, packing…)
          </Button>
        </CardContent>
      </Card>

      {bill && <Totals bill={bill} />}
      <div className="flex flex-wrap justify-end gap-2">
        {bill && <Button variant="outline" size="sm" disabled={cancel.isPending} onClick={() => cancel.mutate()}>Cancel draft</Button>}
        <Button variant="outline" size="sm" disabled={!ready || save.isPending} onClick={() => save.mutate(false)}>Save draft</Button>
        <Button variant="accent" size="sm" disabled={!ready || !supplierId || !lines.length || save.isPending} onClick={() => save.mutate(true)}>
          Save and post
        </Button>
      </div>
    </div>
  );
}

function Totals({ bill }: { bill: BillDetail }) {
  const rows: [string, number][] = [
    ['Taxable', bill.taxablePaise], ['CGST', bill.cgstPaise], ['SGST', bill.sgstPaise], ['IGST', bill.igstPaise],
    ['Cess', bill.cessPaise], ['Round-off', bill.roundOffPaise], ['Total', bill.totalPaise],
  ];
  return (
    <div className="ml-auto max-w-xs text-[13px]">
      {rows.filter(([label, v]) => v !== 0 || label === 'Total').map(([label, v]) => (
        <div key={label} className="flex justify-between"><span className="text-ink-3">{label}</span><span className="tabular-nums">{formatPaise(v)}</span></div>
      ))}
      {bill.status !== 'draft' && <div className="flex justify-between font-medium"><span>Still owed</span><span className="tabular-nums">{formatPaise(bill.outstandingPaise)}</span></div>}
    </div>
  );
}

function ReturnDialog({ bill, onClose }: { bill: BillDetail; onClose: () => void }) {
  const refresh = useRefreshBooks();
  const [key] = useState(newKey);
  const [qty, setQty] = useState<Record<string, string>>({});
  const [date, setDate] = useState(istToday);
  const [noteNo, setNoteNo] = useState('');
  const [reason, setReason] = useState('');
  const lines = Object.entries(qty).flatMap(([billLineId, v]) => (Number(v) > 0 ? [{ billLineId, qty: Number(v) }] : []));
  const save = useMutation({
    mutationFn: () =>
      api(`/retailer/finance/purchase-bills/${bill.id}/returns`, {
        method: 'POST',
        body: { clientKey: key, returnDate: date, lines, reason: reason.trim() || undefined, supplierNoteNo: noteNo.trim() || undefined },
      }),
    onSuccess: () => {
      toast.success('Return recorded');
      refresh();
      onClose();
    },
    onError: (e) => toast.error(errorText(e, 'Could not record the return')),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>Return to supplier</DialogTitle></DialogHeader>
        <div className="space-y-2">
          {bill.lines.filter((l) => l.qty > l.returnedQty).map((l) => (
            <div key={l.id} className="flex items-center gap-2 text-[13px]">
              <span className="min-w-0 flex-1 truncate">{l.description}</span>
              <span className="text-ink-3">of {l.qty - l.returnedQty}</span>
              <Input className="w-20" inputMode="numeric" value={qty[l.id] ?? ''} onChange={(e) => setQty({ ...qty, [l.id]: e.target.value })} />
            </div>
          ))}
          <Field label="Date"><Input type="date" value={date} min={bill.billDate ?? undefined} max={istToday()} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field label="Their credit note number"><Input value={noteNo} onChange={(e) => setNoteNo(e.target.value)} /></Field>
          <Field label="Reason"><Input value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        </div>
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose}>Cancel</Button>
          <Button variant="accent" size="sm" disabled={!lines.length || save.isPending} onClick={() => save.mutate()}>Record return</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Record({ bill }: { bill: BillDetail }) {
  const canManage = usePermission('purchases.manage');
  const [dialog, setDialog] = useState<'return' | 'void' | null>(null);
  const expenseOnly = bill.lines.every((l) => !l.variantId);
  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="space-y-1 p-4 text-[13px]">
          <div className="text-ink">{bill.supplierName ?? 'No supplier'} {bill.supplierBillNo && `· bill ${bill.supplierBillNo}`}</div>
          <div className="text-ink-3">Dated {bill.billDate ?? '-'}{bill.dueDate && ` · due ${bill.dueDate}`}{bill.reverseCharge && ' · reverse charge'}</div>
          {bill.attachmentId && <button type="button" className="underline" onClick={() => void openAttachment(bill.attachmentId!)}>View the bill</button>}
        </CardContent>
      </Card>
      <Card>
        <CardContent className="p-4 text-[13px]">
          {bill.lines.map((l) => (
            <div key={l.id} className="flex flex-wrap justify-between gap-2 border-b border-line py-1.5">
              <span className="min-w-0 flex-1">{l.description}</span>
              <span className="text-ink-3 tabular-nums">{l.qty} × {formatPaise(l.unitCostPaise)}{l.returnedQty > 0 && ` · ${l.returnedQty} returned`}</span>
              <span className="w-28 text-right tabular-nums">{formatPaise(l.taxablePaise)}</span>
            </div>
          ))}
        </CardContent>
      </Card>
      <Totals bill={bill} />
      {bill.returns.map((r) => (
        <div key={r.id} className="text-[13px] text-ink-3">Return {r.number} on {r.returnDate}: {formatPaise(r.totalPaise)} {r.reason}</div>
      ))}
      {canManage && bill.status === 'posted' && (
        <div className="flex justify-end gap-2">
          {bill.supplierId && <Button variant="outline" size="sm" onClick={() => setDialog('return')}>Return goods</Button>}
          {expenseOnly && bill.returns.length === 0 && <Button variant="outline" size="sm" onClick={() => setDialog('void')}>Void expense</Button>}
        </div>
      )}
      {dialog === 'return' && <ReturnDialog bill={bill} onClose={() => setDialog(null)} />}
      {dialog === 'void' && <ReasonDialog title="Void this expense" path={`/retailer/finance/purchase-bills/${bill.id}/void`} onClose={() => setDialog(null)} />}
    </div>
  );
}

export default function RetailerPurchaseBill() {
  const { id } = useParams();
  const isNew = !id || id === 'new';
  const canManage = usePermission('purchases.manage');
  const { data } = useQuery({
    queryKey: ['retailer', 'finance', 'bill', id],
    queryFn: () => api<BillDetail>(`/retailer/finance/purchase-bills/${id}`),
    enabled: !isNew,
  });
  return (
    <Page>
      <PageHeader
        kicker="Purchases"
        title={isNew ? 'New purchase bill' : 'Purchase bill'}
        actions={data && <Badge tone={STATUS_TONE[data.status]}>{data.status}</Badge>}
      />
      {!isNew && !data ? <Skeleton className="h-64" />
        : data && !(data.status === 'draft' && canManage) ? <Record bill={data} />
        : <Editor key={data?.id ?? 'new'} bill={data ?? null} />}
    </Page>
  );
}
