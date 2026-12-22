import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { RefreshCw } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { formatAge } from '@/lib/status';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { CopyableId } from '@/components/ui/copyable-id';

type CheckResult = {
  key: string;
  count: number;
  truncated: boolean;
  legacyCount: number | null;
  samples: Array<{ id: string; detail: Record<string, unknown> }>;
  error: string | null;
  ms: number;
};
type Run = {
  id: string;
  trigger: 'schedule' | 'manual' | 'gate';
  startedAt: string;
  finishedAt: string;
  gatedViolations: number;
  erroredChecks: number;
  gatePasses: boolean;
  results: CheckResult[];
};
type Overview = {
  checks: Array<{ key: string; title: string; rule: string }>;
  latest: Run | null;
  trend: Array<{ id: string; startedAt: string; gatedViolations: number; erroredChecks: number }>;
};

/**
 * Finance health: the money invariants, checked hourly. Zero is the goal and a deploy gate: a problem here means
 * a book that does not add up (a payout that is not its orders, a refund with no credit note, a ledger that
 * disagrees with its balance). Older rows that predate a rule are shown as "older than the rule" and never count.
 */
export function FinanceHealthPanel() {
  const qc = useQueryClient();
  const [running, setRunning] = useState(false);
  const { data, isLoading } = useQuery({
    queryKey: ['admin', 'finance-health'],
    queryFn: () => api<Overview>('/admin/finance-health'),
    refetchInterval: 60_000,
  });

  async function runNow() {
    setRunning(true);
    try {
      await api('/admin/finance-health/run', { method: 'POST' });
      toast.success('Checks finished');
      void qc.invalidateQueries({ queryKey: ['admin', 'finance-health'] });
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'Could not run the checks');
    } finally {
      setRunning(false);
    }
  }

  if (isLoading || !data) return <Skeleton className="h-48" />;
  const latest = data.latest;
  const byKey = new Map((latest?.results ?? []).map((r) => [r.key, r]));
  // Failing and unrun checks first, so a problem is never below the fold.
  const ordered = [...data.checks].sort((a, b) => {
    const rank = (k: string) => {
      const r = byKey.get(k);
      return r?.error ? 0 : (r?.count ?? 0) > 0 ? 1 : r ? 3 : 2;
    };
    return rank(a.key) - rank(b.key);
  });

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-3xl">
          <div className="flex flex-wrap items-center gap-2">
            {latest ? (
              <Badge tone={latest.gatePasses ? 'success' : 'danger'} pulse={!latest.gatePasses}>
                {latest.gatePasses ? 'All checks pass' : `${latest.gatedViolations} problem(s)${latest.erroredChecks ? `, ${latest.erroredChecks} check(s) could not run` : ''}`}
              </Badge>
            ) : (
              <Badge tone="warning">Not run yet</Badge>
            )}
            {latest && <span className="text-[12px] text-ink-3">Last run {formatAge(latest.finishedAt)} ({latest.trigger})</span>}
          </div>
          <p className="mt-2 text-[13px] leading-relaxed text-ink-3">
            Every hour the platform proves its own money books: payouts equal their orders, every refund has its credit
            note, every wallet equals its ledger. A deploy is held while any check fails.
          </p>
        </div>
        <Button size="sm" variant="outline" loading={running} iconLeft={<RefreshCw className="size-3.5" />} onClick={() => void runNow()}>
          Run checks now
        </Button>
      </div>

      <ul className="space-y-2">
        {ordered.map((c) => {
          const r = byKey.get(c.key);
          const tone = r?.error ? 'danger' : (r?.count ?? 0) > 0 ? 'danger' : r ? 'success' : 'neutral';
          return (
            <Card key={c.key}>
              <CardContent className="p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[14px] font-semibold text-ink">{c.title}</span>
                      <Badge tone={tone}>{!r ? 'not run' : r.error ? 'could not run' : r.count === 0 ? 'ok' : `${r.count} found`}</Badge>
                      {r && r.legacyCount ? (
                        <Badge tone="neutral" flat>{r.legacyCount} older than the rule</Badge>
                      ) : null}
                    </div>
                    <p className="mt-1 text-[12.5px] text-ink-3">{c.rule}</p>
                    {r?.error && <p className="mt-1 text-[12px] text-danger">{r.error}</p>}
                    {r && r.samples.length > 0 && (
                      <div className="mt-2 space-y-1">
                        {r.samples.slice(0, 5).map((s) => (
                          <div key={s.id} className="flex flex-wrap items-center gap-2 rounded-md bg-bg-2/50 p-2 text-[11px] text-ink-2">
                            <CopyableId value={s.id} />
                            <span className="break-all font-mono">{JSON.stringify(s.detail)}</span>
                          </div>
                        ))}
                        {r.count > 5 && <p className="text-[11.5px] text-ink-4">…and {r.count - 5} more</p>}
                      </div>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </ul>
    </div>
  );
}
