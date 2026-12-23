/** Profit and loss, lite: sales, what the goods cost, ClosetX's charges and expenses, for a chosen period. */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { errorText, toPaise } from '@/lib/finance';
import { istToday } from '@/lib/ist';
import { formatPaise } from '@/lib/status';
import { usePermission } from '@/lib/use-permission';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Page, PageHeader } from '@/components/ui/page';
import { Skeleton } from '@/components/ui/skeleton';

type Margin = { units: number; salesPaise: number; cogsPaise: number; marginPaise: number; uncostedSalesPaise: number; uncostedUnits: number };
type Report = {
  netSalesPaise: number;
  uncostedSalesPaise: number;
  cogsPaise: number;
  grossMarginPaise: number;
  platformFeesPaise: number;
  expensesPaise: number;
  writeOffPaise: number;
  expenses: { category: string; paise: number }[];
  operatingProfitPaise: number;
  units: number;
  uncostedUnits: number;
  stock: { valuePaise: number; units: number; uncostedUnits: number };
  products: (Margin & { listingId: string; name: string })[];
  sales: (Margin & { document: string; date: string })[];
};
type CostRow = { variantId: string; name: string; attributesLabel: string; stock: number; costPaise: number | null };

function Line({ label, paise, strong, minus }: { label: string; paise: number; strong?: boolean; minus?: boolean }) {
  return (
    <div className={`flex justify-between py-1 ${strong ? 'border-t border-line font-semibold text-ink' : ''}`}>
      <span className={strong ? '' : 'text-ink-3'}>{label}</span>
      <span className="tabular-nums">{minus && paise > 0 ? '−' : ''}{formatPaise(paise)}</span>
    </div>
  );
}

function MarginTable({ title, rows }: { title: string; rows: (Margin & { key: string; label: string })[] }) {
  if (!rows.length) return null;
  return (
    <Card>
      <CardContent className="overflow-x-auto p-4">
        <h2 className="mb-2 text-[14px] font-semibold text-ink">{title}</h2>
        <table className="w-full text-[13px]">
          <thead>
            <tr className="text-left text-ink-3">
              <th className="py-1 font-medium" /><th className="text-right font-medium">Units</th><th className="text-right font-medium">Sales</th>
              <th className="text-right font-medium">Cost</th><th className="text-right font-medium">Margin</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {rows.map((r) => (
              <tr key={r.key} className="border-t border-line">
                <td className="py-1.5">{r.label}</td>
                <td className="text-right">{r.units}</td>
                <td className="text-right">{formatPaise(r.salesPaise)}</td>
                <td className="text-right">{r.uncostedSalesPaise ? 'not known' : formatPaise(r.cogsPaise)}</td>
                <td className="text-right">{r.uncostedSalesPaise ? '' : formatPaise(r.marginPaise)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}

function Costs() {
  const qc = useQueryClient();
  const canManage = usePermission('purchases.manage');
  const [typed, setTyped] = useState<Record<string, string>>({});
  // Missing ones by default; all of them to correct a figure typed wrong.
  const [all, setAll] = useState(false);
  const { data } = useQuery({
    queryKey: ['retailer', 'finance', 'costs', all],
    queryFn: () => api<CostRow[]>(`/retailer/finance/costs${all ? '' : '?missing=true'}`),
  });
  const save = useMutation({
    mutationFn: (v: { id: string; costPaise: number }) =>
      api(`/retailer/finance/costs/${v.id}`, { method: 'PUT', body: { costPaise: v.costPaise } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['retailer', 'finance'] }),
    onError: (e) => toast.error(errorText(e, 'Could not save the cost')),
  });
  if (!data) return null;
  return (
    <Card>
      <CardContent className="p-4 text-[13px]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[14px] font-semibold text-ink">{all ? 'Cost of each product in stock' : 'Products with no cost yet'}</h2>
          <Button variant="outline" size="sm" onClick={() => setAll(!all)}>{all ? 'Only the missing ones' : 'Show all costs'}</Button>
        </div>
        <p className="mb-2 text-ink-3">A purchase bill sets the cost by itself. For stock you already had, type what one unit cost you.</p>
        {data.length === 0 && <p className="text-ink-3">Nothing is missing a cost.</p>}
        {data.map((r) => {
          const paise = toPaise(typed[r.variantId] ?? '');
          return (
            <div key={r.variantId} className="flex flex-wrap items-center gap-2 border-t border-line py-1.5">
              <span className="min-w-0 flex-1 truncate">{r.name} · {r.attributesLabel}</span>
              <span className="text-ink-3">{r.stock} in stock</span>
              {r.costPaise !== null && <span className="tabular-nums">cost {formatPaise(r.costPaise)}</span>}
              {canManage && (
                <>
                  <Input className="w-28" inputMode="decimal" placeholder="Cost ₹" value={typed[r.variantId] ?? ''} onChange={(e) => setTyped({ ...typed, [r.variantId]: e.target.value })} />
                  <Button variant="outline" size="sm" disabled={paise === null || save.isPending} onClick={() => save.mutate({ id: r.variantId, costPaise: paise! })}>Save</Button>
                </>
              )}
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}

export default function RetailerProfit() {
  const [from, setFrom] = useState(() => `${istToday().slice(0, 8)}01`);
  const [to, setTo] = useState(istToday);
  const { data, error } = useQuery({
    queryKey: ['retailer', 'finance', 'profit', from, to],
    queryFn: () => api<Report>(`/retailer/finance/profit?from=${from}&to=${to}`),
    enabled: Boolean(from && to && from <= to),
  });
  return (
    <Page>
      <PageHeader
        kicker="Finance"
        title="Profit"
        description="Sales before GST, less what the goods cost, ClosetX's charges and your expenses."
        actions={
          <div className="flex items-center gap-2">
            <Input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className="w-40" />
            <Input type="date" value={to} min={from} max={istToday()} onChange={(e) => setTo(e.target.value)} className="w-40" />
          </div>
        }
      />
      {error ? <div className="text-[13px] text-danger">{errorText(error, 'Could not load the report')}</div> : !data ? <Skeleton className="h-64" /> : (
        <div className="space-y-4">
          <Card>
            <CardContent className="p-4 text-[13.5px]">
              <Line label="Net sales" paise={data.netSalesPaise} />
              {data.uncostedSalesPaise !== 0 && <Line label="Less sales whose cost is not known" paise={data.uncostedSalesPaise} minus />}
              <Line label="Less cost of goods sold" paise={data.cogsPaise} minus />
              <Line label="Gross margin" paise={data.grossMarginPaise} strong />
              {data.writeOffPaise !== 0 && <Line label="Less returned goods written off" paise={data.writeOffPaise} minus />}
              <Line label="Less ClosetX commission and fees billed in this period" paise={data.platformFeesPaise} minus />
              {data.expenses.map((e) => <Line key={e.category} label={`Less ${e.category}`} paise={e.paise} minus />)}
              <Line label="Operating profit" paise={data.operatingProfitPaise} strong />
              {data.uncostedUnits !== 0 && (
                <p className="mt-2 text-[12.5px] text-ink-3">
                  Cost is known for {data.units - data.uncostedUnits} of {data.units} units sold. The rest are left out of the margin.
                </p>
              )}
              <p className="mt-2 text-[12.5px] text-ink-3">
                Stock on hand at cost: {formatPaise(data.stock.valuePaise)} ({data.stock.units} units
                {data.stock.uncostedUnits > 0 && `, ${data.stock.uncostedUnits} with no cost and not valued`}).
              </p>
            </CardContent>
          </Card>
          <Costs />
          <MarginTable title="By product" rows={data.products.map((p) => ({ ...p, key: p.listingId, label: p.name }))} />
          <MarginTable title="By sale" rows={data.sales.map((s) => ({ ...s, key: s.document, label: s.document }))} />
        </div>
      )}
    </Page>
  );
}
