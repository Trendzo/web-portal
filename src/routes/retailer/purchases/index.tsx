import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { errorText, toPaise, type Bill, type Payable, type Payment, type Supplier } from '@/lib/finance';
import { istToday } from '@/lib/ist';
import { formatPaise } from '@/lib/status';
import { usePermission } from '@/lib/use-permission';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Empty } from '@/components/ui/empty';
import { Input } from '@/components/ui/input';
import { Page, PageHeader } from '@/components/ui/page';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ExpenseDialog, ReasonDialog, useRefreshBooks } from './dialogs';
import { Field } from './fields';

export const STATUS_TONE = { draft: 'warning', posted: 'success', reversed: 'neutral', voided: 'neutral', cancelled: 'neutral' } as const;

function BillList({ type }: { type: 'goods' | 'expense' }) {
  const { data, isLoading } = useQuery({
    queryKey: ['retailer', 'finance', 'bills', type],
    queryFn: () => api<Bill[]>(`/retailer/finance/purchase-bills?type=${type}&limit=200`),
  });
  // A draft with no lines yet (a photographed bill) has no goods, so it is listed with both.
  const drafts = useQuery({
    queryKey: ['retailer', 'finance', 'bills', 'drafts'],
    queryFn: () => api<Bill[]>('/retailer/finance/purchase-bills?status=draft&limit=200'),
    enabled: type === 'goods',
  });
  if (isLoading) return <Skeleton className="h-32" />;
  const seen = new Set((data ?? []).map((b) => b.id));
  const list = [...(drafts.data ?? []).filter((b) => !seen.has(b.id)), ...(data ?? [])];
  if (!list.length) return <Empty kicker="None" title={type === 'goods' ? 'No purchase bills yet.' : 'No expenses yet.'} />;
  return (
    <div className="space-y-2">
      {list.map((b) => (
        <Link key={b.id} to={`/retailer/purchases/bills/${b.id}`} className="block">
          <Card>
            <CardContent className="flex flex-wrap items-center gap-3 p-4 text-[13px]">
              <span className="w-24 text-ink-3 tabular-nums">{b.billDate ?? 'No date'}</span>
              <span className="min-w-0 flex-1 truncate text-ink">{b.supplierName ?? b.supplierBillNo ?? (b.note || 'Bill')}</span>
              <Badge tone={STATUS_TONE[b.status]}>{b.status}</Badge>
              <span className="w-28 text-right font-medium tabular-nums">{formatPaise(b.totalPaise)}</span>
              <span className="w-32 text-right text-ink-3 tabular-nums">{b.outstandingPaise > 0 ? `${formatPaise(b.outstandingPaise)} due` : ''}</span>
            </CardContent>
          </Card>
        </Link>
      ))}
    </div>
  );
}

export function SupplierDialog({ supplier, onClose }: { supplier?: Supplier; onClose: () => void }) {
  const refresh = useRefreshBooks();
  const [name, setName] = useState(supplier?.name ?? '');
  const [gstin, setGstin] = useState(supplier?.gstin ?? '');
  const [phone, setPhone] = useState(supplier?.phone ?? '');
  const [creditDays, setCreditDays] = useState(String(supplier?.creditDays ?? 0));
  const [opening, setOpening] = useState(String((supplier?.openingBalancePaise ?? 0) / 100));
  const openingPaise = toPaise(opening);
  const save = useMutation({
    mutationFn: () =>
      api(`/retailer/finance/suppliers${supplier ? `/${supplier.id}` : ''}`, {
        method: supplier ? 'PATCH' : 'POST',
        body: {
          name: name.trim(), gstin: gstin.trim().toUpperCase() || null, phone: phone.trim() || null,
          creditDays: Number(creditDays) || 0, openingBalancePaise: openingPaise ?? 0,
        },
      }),
    onSuccess: () => {
      refresh();
      onClose();
    },
    onError: (e) => toast.error(errorText(e, 'Could not save the supplier')),
  });
  const archive = useMutation({
    mutationFn: (archived: boolean) => api(`/retailer/finance/suppliers/${supplier!.id}`, { method: 'PATCH', body: { archived } }),
    onSuccess: () => {
      refresh();
      onClose();
    },
    onError: (e) => toast.error(errorText(e, 'Could not change the supplier')),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{supplier ? 'Edit supplier' : 'New supplier'}</DialogTitle></DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name" className="sm:col-span-2"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="GSTIN (if registered)" className="sm:col-span-2"><Input mono value={gstin} onChange={(e) => setGstin(e.target.value)} /></Field>
          <Field label="Phone"><Input value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
          <Field label="Credit days"><Input inputMode="numeric" value={creditDays} onChange={(e) => setCreditDays(e.target.value)} /></Field>
          <Field label="Already owed to them (₹)"><Input inputMode="decimal" value={opening} onChange={(e) => setOpening(e.target.value)} /></Field>
        </div>
        <DialogFooter>
          {supplier && (
            <Button variant="outline" size="sm" disabled={archive.isPending} onClick={() => archive.mutate(!supplier.archivedAt)}>
              {supplier.archivedAt ? 'Restore' : 'Archive'}
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={onClose}>Cancel</Button>
          <Button variant="accent" size="sm" disabled={!name.trim() || openingPaise === null || save.isPending} onClick={() => save.mutate()}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** This month's spend by category, returns and voids already taken off. */
function ExpenseSummary() {
  const to = istToday();
  const { data } = useQuery({
    queryKey: ['retailer', 'finance', 'expense-summary', to],
    queryFn: () =>
      api<{ category: string; taxablePaise: number; taxPaise: number }[]>(`/retailer/finance/expenses/summary?from=${to.slice(0, 8)}01&to=${to}`),
  });
  if (!data?.length) return null;
  return (
    <Card className="mb-3">
      <CardContent className="p-4 text-[13px]">
        <div className="mb-1 font-semibold text-ink">This month, {formatPaise(data.reduce((n, r) => n + r.taxablePaise + r.taxPaise, 0))}</div>
        {data.map((r) => (
          <div key={r.category} className="flex justify-between">
            <span className="text-ink-3">{r.category}</span>
            <span className="tabular-nums">{formatPaise(r.taxablePaise + r.taxPaise)}</span>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

function SupplierList() {
  const { data, isLoading } = useQuery({
    queryKey: ['retailer', 'finance', 'payables'],
    queryFn: () => api<Payable[]>('/retailer/finance/payables'),
  });
  if (isLoading) return <Skeleton className="h-32" />;
  if (!data?.length) return <Empty kicker="None" title="No suppliers yet." />;
  const total = data.reduce((n, p) => n + p.balancePaise, 0);
  return (
    <div className="space-y-2">
      <div className="text-[13px] text-ink-3">You owe {formatPaise(total)} in all.</div>
      {data.map((p) => {
        const overdue = p.days1to30Paise + p.days31to60Paise + p.days61to90Paise + p.over90Paise;
        return (
          <Link key={p.supplierId} to={`/retailer/purchases/suppliers/${p.supplierId}`} className="block">
            <Card>
              <CardContent className="flex flex-wrap items-center gap-3 p-4 text-[13px]">
                <span className="min-w-0 flex-1 truncate text-ink">{p.name}</span>
                {overdue > 0 && <span className="text-danger tabular-nums">{formatPaise(overdue)} overdue</span>}
                {p.advancePaise > 0 && <span className="text-ink-3 tabular-nums">{formatPaise(p.advancePaise)} advance</span>}
                <span className="w-32 text-right font-medium tabular-nums">{formatPaise(p.balancePaise)}</span>
              </CardContent>
            </Card>
          </Link>
        );
      })}
    </div>
  );
}

export function PaymentList({ supplierId }: { supplierId?: string }) {
  const refresh = useRefreshBooks();
  const canManage = usePermission('purchases.manage');
  const [voiding, setVoiding] = useState<string | null>(null);
  const { data, isLoading } = useQuery({
    queryKey: ['retailer', 'finance', 'payments', supplierId],
    queryFn: () => api<Payment[]>(`/retailer/finance/payments?limit=200${supplierId ? `&supplierId=${supplierId}` : ''}`),
  });
  const apply = useMutation({
    mutationFn: (id: string) => api(`/retailer/finance/payments/${id}/allocations`, { method: 'PUT', body: {} }),
    onSuccess: () => {
      toast.success('Applied to the oldest unpaid bills');
      refresh();
    },
    onError: (e) => toast.error(errorText(e, 'Could not apply it')),
  });
  if (isLoading) return <Skeleton className="h-32" />;
  if (!data?.length) return <Empty kicker="None" title="No payments yet." />;
  return (
    <div className="space-y-2">
      {data.map((p) => (
        <Card key={p.id}>
          <CardContent className="flex flex-wrap items-center gap-3 p-4 text-[13px]">
            <span className="w-24 text-ink-3 tabular-nums">{p.paidDate}</span>
            <span className="min-w-0 flex-1 truncate text-ink">
              {p.direction === 'in' ? 'Refund received' : p.expenseBillId ? 'Expense paid' : 'Supplier paid'} · {p.method}
              {p.fromDrawer ? ' (drawer)' : ''} {p.reference ?? ''}
            </span>
            {p.unallocatedPaise > 0 && <span className="text-ink-3 tabular-nums">{formatPaise(p.unallocatedPaise)} not on a bill</span>}
            {canManage && p.unallocatedPaise > 0 && (
              <Button variant="outline" size="sm" disabled={apply.isPending} onClick={() => apply.mutate(p.id)}>Apply to bills</Button>
            )}
            {p.voidedAt ? <Badge tone="neutral">voided</Badge> : canManage && (p.supplierId || !p.expenseBillId) && (
              <Button variant="outline" size="sm" onClick={() => setVoiding(p.id)}>Void</Button>
            )}
            <span className="w-28 text-right font-medium tabular-nums">{formatPaise(p.amountPaise)}</span>
          </CardContent>
        </Card>
      ))}
      {voiding && <ReasonDialog title="Void this payment" path={`/retailer/finance/payments/${voiding}/void`} onClose={() => setVoiding(null)} />}
    </div>
  );
}

export default function RetailerPurchases() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') ?? 'bills';
  const canManage = usePermission('purchases.manage');
  const canSpend = usePermission('expenses.record');
  const [dialog, setDialog] = useState<'supplier' | 'expense' | null>(null);
  return (
    <Page>
      <PageHeader
        kicker="Finance"
        title="Purchases"
        description="What you bought, what you owe and what you spent."
        actions={
          <div className="flex flex-wrap gap-2">
            {canSpend && <Button variant="outline" size="sm" onClick={() => setDialog('expense')}>Record expense</Button>}
            {canManage && <Button variant="outline" size="sm" onClick={() => setDialog('supplier')}>New supplier</Button>}
            {canManage && <Button variant="ink" size="sm" onClick={() => navigate('/retailer/purchases/bills/new')}>New bill</Button>}
          </div>
        }
      />
      <Tabs value={tab} onValueChange={(v) => setParams({ tab: v }, { replace: true })}>
        <TabsList>
          <TabsTrigger value="bills">Bills</TabsTrigger>
          <TabsTrigger value="expenses">Expenses</TabsTrigger>
          <TabsTrigger value="suppliers">Suppliers</TabsTrigger>
          <TabsTrigger value="payments">Payments</TabsTrigger>
        </TabsList>
        <TabsContent value="bills"><BillList type="goods" /></TabsContent>
        <TabsContent value="expenses"><ExpenseSummary /><BillList type="expense" /></TabsContent>
        <TabsContent value="suppliers"><SupplierList /></TabsContent>
        <TabsContent value="payments"><PaymentList /></TabsContent>
      </Tabs>
      {dialog === 'supplier' && <SupplierDialog onClose={() => setDialog(null)} />}
      {dialog === 'expense' && <ExpenseDialog onClose={() => setDialog(null)} />}
    </Page>
  );
}
