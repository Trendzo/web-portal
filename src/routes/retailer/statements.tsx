import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { formatPaise } from '@/lib/status';
import { recentQuarters } from '@/lib/periods';
import { Card, CardContent } from '@/components/ui/card';
import { Empty } from '@/components/ui/empty';
import { Skeleton } from '@/components/ui/skeleton';
import { MetaList } from '@/components/ui/meta-list';

type Line = { at: string; kind: string; refId: string; label: string; amountPaise: number };
type Statement = {
  closed: boolean;
  statement: {
    openingPaise: number;
    correctionPaise: number;
    closingPaise: number;
    underReviewPaise: number;
    lines: Line[];
    totals: Record<'salesPaise' | 'commissionPaise' | 'commissionTaxPaise' | 'tcsPaise' | 'tdsPaise' | 'storeCashHeldPaise', number>;
  };
};
type Tcs = { gstin: string; reportedPaise: number; withheldPaise: number; rows: { rateBp: number; netPaise: number; tcsPaise: number }[] };
type Tds = { tdsPaise: number; rows: { rateBp: number; orderCount: number; salesPaise: number; tdsPaise: number }[] };

const field = 'mt-1 block rounded-md border border-line bg-bg px-2.5 py-1.5 text-[13px] text-ink';
const thisMonth = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 7);

/** The account with ClosetX, month by month: opening, every movement, closing. */
export function AccountStatementBody() {
  const [period, setPeriod] = useState(thisMonth);
  const { data, isLoading } = useQuery({
    queryKey: ['retailer', 'statement', period],
    queryFn: () => api<Statement>(`/retailer/statements/${period}`),
    enabled: !!period,
  });
  const s = data?.statement;

  return (
    <div className="space-y-4">
      <label className="block text-[12px] text-ink-3">
        Month
        <input type="month" value={period} max={thisMonth()} onChange={(e) => setPeriod(e.target.value)} className={field} />
      </label>
      {isLoading ? (
        <Skeleton className="h-48" />
      ) : !s ? (
        <Empty kicker="None" title="Could not load this month." />
      ) : (
        <Card>
          <CardContent className="p-5">
            <p className="mb-3 text-[12px] text-ink-4">{data.closed ? 'Closed statement' : 'Month still open: figures move as orders settle'}</p>
            <MetaList
              cols={1}
              items={[
                { label: 'Owed to you at the start', value: formatPaise(s.openingPaise), mono: true },
                ...(s.correctionPaise ? [{ label: 'Changes to earlier months', value: formatPaise(s.correctionPaise), mono: true }] : []),
                ...s.lines.map((l) => ({
                  label: `${new Date(l.at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} · ${l.label}`,
                  value: formatPaise(l.amountPaise),
                  mono: true,
                })),
                { label: 'Owed to you at the end', value: <strong className="text-ink">{formatPaise(s.closingPaise)}</strong>, mono: true },
              ]}
            />
            <p className="mt-4 text-[12px] text-ink-3">
              Sales {formatPaise(s.totals.salesPaise)} · Commission {formatPaise(s.totals.commissionPaise)} · GST on commission{' '}
              {formatPaise(s.totals.commissionTaxPaise)} · TCS {formatPaise(s.totals.tcsPaise)} · TDS {formatPaise(s.totals.tdsPaise)} · Cash
              you collected {formatPaise(s.totals.storeCashHeldPaise)}
            </p>
            {s.underReviewPaise !== 0 && (
              <p className="mt-2 text-[12px] text-ink-3">
                Older sales under review, not in the balance: {formatPaise(s.underReviewPaise)}
              </p>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

/** TCS (monthly, under GST) and TDS (quarterly, under 194-O) taken from this seller. */
export function TaxStatementsBody() {
  const [month, setMonth] = useState(thisMonth);
  const [quarter, setQuarter] = useState(() => recentQuarters(true)[0]!.value);
  const tcs = useQuery({
    queryKey: ['retailer', 'tcs', month],
    queryFn: () => api<Tcs>(`/retailer/tax-statements/tcs?period=${month}`),
    enabled: !!month,
  });
  const tds = useQuery({ queryKey: ['retailer', 'tds', quarter], queryFn: () => api<Tds>(`/retailer/tax-statements/tds?period=${quarter}`) });

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardContent className="p-5">
          <label className="block text-[12px] text-ink-3">
            TCS under GST, month
            <input type="month" value={month} max={thisMonth()} onChange={(e) => setMonth(e.target.value)} className={field} />
          </label>
          {tcs.isLoading || !tcs.data ? (
            <Skeleton className="mt-3 h-24" />
          ) : (
            <div className="mt-3">
              <MetaList
                cols={1}
                items={[
                  ...tcs.data.rows.map((r) => ({
                    label: `${(r.rateBp / 100).toFixed(2)}% on ${formatPaise(r.netPaise)}`,
                    value: formatPaise(r.tcsPaise),
                    mono: true,
                  })),
                  { label: 'Reported against your GSTIN', value: formatPaise(tcs.data.reportedPaise), mono: true },
                  { label: 'Held back from settlements this month', value: formatPaise(tcs.data.withheldPaise), mono: true },
                ]}
              />
              <p className="mt-2 text-[11.5px] text-ink-4">The two can differ by timing: tax is reported on the sale date and held back at settlement.</p>
            </div>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardContent className="p-5">
          <label className="block text-[12px] text-ink-3">
            TDS under 194-O, quarter
            <select value={quarter} onChange={(e) => setQuarter(e.target.value)} className={field}>
              {recentQuarters(true).map((q) => (
                <option key={q.value} value={q.value}>{q.label}</option>
              ))}
            </select>
          </label>
          {tds.isLoading || !tds.data ? (
            <Skeleton className="mt-3 h-24" />
          ) : tds.data.rows.length === 0 ? (
            <p className="mt-3 text-[12.5px] text-ink-3">No TDS was deducted in this quarter.</p>
          ) : (
            <div className="mt-3">
              <MetaList
                cols={1}
                items={[
                  ...tds.data.rows.map((r) => ({
                    label: `${(r.rateBp / 100).toFixed(2)}% on ${formatPaise(r.salesPaise)} (${r.orderCount} orders)`,
                    value: formatPaise(r.tdsPaise),
                    mono: true,
                  })),
                  { label: 'Total', value: formatPaise(tds.data.tdsPaise), mono: true },
                ]}
              />
              <p className="mt-2 text-[11.5px] text-ink-4">Form 16A is issued from the TRACES portal.</p>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
