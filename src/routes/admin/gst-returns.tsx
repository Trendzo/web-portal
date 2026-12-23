import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Download, FileText } from 'lucide-react';
import { api } from '@/lib/api';
import { formatAge } from '@/lib/status';
import type { GstReturnFile } from '@/lib/types';
import { SectionHeading } from '@/components/ui/page';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Empty } from '@/components/ui/empty';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { GstExportsPanel } from '@/components/gst-exports-panel';
import { recentQuarters } from '@/lib/periods';
import { useServerCsv } from '@/lib/csv';

const KIND_LABEL: Record<GstReturnFile['kind'], string> = {
  gstr1: 'GSTR-1 (ClosetX commission invoices)',
  tcs_reconciliation: 'TCS reconciliation',
};
const KINDS = Object.keys(KIND_LABEL) as GstReturnFile['kind'][];

/** How far a store has got with a month: counts only, read-only. */
function ItcStatus() {
  const [storeId, setStoreId] = useState('');
  const [period, setPeriod] = useState(lastIstMonth);
  const [asked, setAsked] = useState<{ storeId: string; period: string } | null>(null);
  const { data, error } = useQuery({
    queryKey: ['admin', 'itc', asked],
    queryFn: () =>
      api<{ counts: Record<string, number> }>(`/admin/invoicing/itc-reconciliation?storeId=${encodeURIComponent(asked!.storeId)}&period=${asked!.period}`),
    enabled: asked !== null,
  });
  return (
    <Card>
      <CardContent className="space-y-2 p-4 text-[13px]">
        <div className="flex flex-wrap gap-2">
          <Input className="w-72" placeholder="Store id" value={storeId} onChange={(e) => setStoreId(e.target.value)} />
          <Input className="w-44" type="month" value={period} onChange={(e) => setPeriod(e.target.value)} />
          <Button variant="outline" size="sm" disabled={!storeId.trim() || !period} onClick={() => setAsked({ storeId: storeId.trim(), period })}>Check</Button>
        </div>
        {error && <div className="text-danger">{error.message}</div>}
        {data && (
          <div className="text-ink-3">
            {Object.entries(data.counts).map(([k, v]) => `${k.replaceAll('_', ' ')}: ${v}`).join(' · ')}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/** The previous month on the Indian calendar, as YYYY-MM: the one a return is normally filed for. */
function lastIstMonth(): string {
  const ist = new Date(Date.now() + 5.5 * 3_600_000);
  const m = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth() - 1, 1));
  return `${m.getUTCFullYear()}-${String(m.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** The quarter's deductions per seller, to prepare the 26Q return from. */
function TdsRegisterDownload() {
  const [period, setPeriod] = useState(() => recentQuarters(true)[0]!.value);
  const download = useServerCsv(`tds-194o-${period}`, '/admin/tds-register.csv', { period });
  return (
    <div className="flex flex-wrap items-end gap-3">
      <label className="text-[12px] text-ink-3">
        Quarter
        <select value={period} onChange={(e) => setPeriod(e.target.value)} className="mt-1 block rounded-md border border-line bg-bg px-2.5 py-1.5 text-[13px] text-ink">
          {recentQuarters(true).map((q) => (
            <option key={q.value} value={q.value}>{q.label}</option>
          ))}
        </select>
      </label>
      <Button size="sm" variant="outline" onClick={() => void download()}>Download CSV</Button>
    </div>
  );
}

export function GstReturnsPanel() {
  const queryClient = useQueryClient();
  const [period, setPeriod] = useState(lastIstMonth);
  const [kind, setKind] = useState<GstReturnFile['kind']>('gstr1');
  const [busy, setBusy] = useState(false);
  const { data, isLoading } = useQuery({
    queryKey: ['admin', 'gst-returns'],
    queryFn: () => api<GstReturnFile[]>('/admin/gst-returns'),
  });
  const list = data ?? [];

  async function generate(forPeriod: string, forKind: GstReturnFile['kind']) {
    setBusy(true);
    try {
      await api('/admin/gst-returns/generate', { method: 'POST', body: { period: forPeriod, kind: forKind } });
      toast.success(`${KIND_LABEL[forKind]} for ${forPeriod} is ready`);
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : 'Could not generate the return');
    } finally {
      setBusy(false);
      void queryClient.invalidateQueries({ queryKey: ['admin', 'gst-returns'] });
    }
  }

  const grouped = useMemo(() => {
    const byPeriod = new Map<string, GstReturnFile[]>();
    for (const f of list) {
      if (!byPeriod.has(f.period)) byPeriod.set(f.period, []);
      byPeriod.get(f.period)!.push(f);
    }
    return Array.from(byPeriod.entries()).sort((a, b) => b[0].localeCompare(a[0]));
  }, [list]);

  return (
    <div>
      <p className="mb-4 max-w-3xl text-[13px] text-ink-3 leading-relaxed">
        ClosetX's own monthly GSTR-1 (the commission invoices it issues to sellers) and the TCS
        reconciliation export, for an Indian calendar month. Each return is one private file: generating
        it again replaces it. Sellers download their own GSTR-1 from their reports.
      </p>

      <div className="mb-6 flex flex-wrap items-end gap-3">
        <label className="text-[12px] text-ink-3">
          Month
          <input
            type="month"
            value={period}
            onChange={(e) => setPeriod(e.target.value)}
            className="mt-1 block rounded-md border border-line bg-bg px-2.5 py-1.5 text-[13px] text-ink"
          />
        </label>
        <label className="text-[12px] text-ink-3">
          Return
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value as GstReturnFile['kind'])}
            className="mt-1 block rounded-md border border-line bg-bg px-2.5 py-1.5 text-[13px] text-ink"
          >
            {KINDS.map((k) => (
              <option key={k} value={k}>{KIND_LABEL[k]}</option>
            ))}
          </select>
        </label>
        <Button variant="accent" size="sm" disabled={busy || !/^\d{4}-\d{2}$/.test(period)} onClick={() => void generate(period, kind)}>
          {busy ? 'Generating…' : 'Generate'}
        </Button>
      </div>

      {isLoading ? (
        <Skeleton className="h-72" />
      ) : grouped.length === 0 ? (
        <Empty kicker="None" title="No GST returns generated yet." />
      ) : (
        <div className="space-y-4">
          {grouped.map(([period, files]) => (
            <Card key={period}>
              <CardContent className="p-6">
                <SectionHeading kicker={`Period ${period}`} title={new Date(`${period}-01`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })} />
                <ul className="space-y-2">
                  {files.map((f) => (
                    <li key={f.id} className="flex items-center justify-between rounded-md border border-line bg-bg-2/30 px-3 py-2.5">
                      <div className="flex items-center gap-2">
                        <FileText className="size-4 text-ink-3" />
                        <span className="text-[13px] font-medium text-ink">{KIND_LABEL[f.kind]}</span>
                        <Badge tone={f.status === 'ready' ? 'success' : f.status === 'generating' ? 'info' : f.status === 'failed' ? 'danger' : 'warning'}>
                          {f.status}
                        </Badge>
                        {f.generatedAt && <span className="text-[11px] text-ink-4">generated {formatAge(f.generatedAt)}</span>}
                      </div>
                      <div className="flex items-center gap-1.5">
                        {f.status === 'ready' && f.downloadUrl ? (
                          <Button asChild size="sm" variant="outline" iconLeft={<Download className="size-3.5" />}>
                            <a
                              href={f.downloadUrl}
                              download={`${f.kind}-${period}-${f.id.slice(-8)}.csv`}
                            >
                              Download
                            </a>
                          </Button>
                        ) : null}
                        <Button size="sm" variant="outline" iconLeft={<FileText className="size-3.5" />} disabled={busy} onClick={() => void generate(period, f.kind)}>
                          {f.status === 'ready' ? 'Regenerate' : 'Generate'}
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <div className="mt-8">
        <SectionHeading kicker="ClosetX" title="GSTR-1 upload file" />
        <GstExportsPanel path="/admin/gst-exports" frequency="monthly" />
      </div>

      <div className="mt-8">
        <SectionHeading kicker="Income tax" title="TDS deducted under 194-O" />
        <TdsRegisterDownload />
      </div>

      <div className="mt-8">
        <SectionHeading kicker="Support" title="A store's GSTR-2B reconciliation" />
        <ItcStatus />
      </div>
    </div>
  );
}
