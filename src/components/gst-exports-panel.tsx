import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Download } from 'lucide-react';
import { api } from '@/lib/api';
import { formatAge } from '@/lib/status';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Empty } from '@/components/ui/empty';
import { Skeleton } from '@/components/ui/skeleton';

export type FilingFrequency = 'monthly' | 'quarterly';
type Run = { id: string; period: string; createdAt: string; files: { name: string; downloadUrl: string }[] };

const istNow = () => new Date(Date.now() + 5.5 * 3_600_000);

/** The month before this one, on the Indian calendar: the one normally being filed. */
function lastMonth(): string {
  const ist = istNow();
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth() - 1, 1)).toISOString().slice(0, 7);
}

/** The last eight completed quarters, newest first, as `YYYY-Qn` (YYYY = the financial year's first year). */
function recentQuarters(): { value: string; label: string }[] {
  const ist = istNow();
  // Months since April 2000, so quarter arithmetic ignores year ends.
  const index = (ist.getUTCFullYear() - 2000) * 12 + ist.getUTCMonth() - 3;
  const current = Math.floor(index / 3);
  const names = ['Apr–Jun', 'Jul–Sep', 'Oct–Dec', 'Jan–Mar'];
  return Array.from({ length: 8 }, (_, i) => {
    const q = current - 1 - i;
    const fy = 2000 + Math.floor(q / 4);
    const n = ((q % 4) + 4) % 4;
    return { value: `${fy}-Q${n + 1}`, label: `${names[n]} · FY ${fy}-${String((fy + 1) % 100).padStart(2, '0')}` };
  });
}

/**
 * Generate and download the export packs: the portal GSTR-1 file plus the registers. Used by sellers for
 * their own return and by ClosetX for its commission invoices.
 */
export function GstExportsPanel({ path, frequency }: { path: string; frequency: FilingFrequency }) {
  const queryClient = useQueryClient();
  const [month, setMonth] = useState(lastMonth);
  const [quarter, setQuarter] = useState(() => recentQuarters()[0]!.value);
  const [busy, setBusy] = useState(false);
  const period = frequency === 'quarterly' ? quarter : month;
  const { data, isLoading } = useQuery({ queryKey: ['gst-exports', path], queryFn: () => api<Run[]>(path) });

  async function generate() {
    setBusy(true);
    try {
      await api(path, { method: 'POST', body: { period } });
      toast.success(`Export for ${period} is ready`);
      await queryClient.invalidateQueries({ queryKey: ['gst-exports', path] });
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : 'Could not build the export');
    } finally {
      setBusy(false);
    }
  }

  const field = 'mt-1 block rounded-md border border-line bg-bg px-2.5 py-1.5 text-[13px] text-ink';
  return (
    <div>
      <p className="mb-4 max-w-3xl text-[13px] text-ink-3 leading-relaxed">
        The GSTR-1 upload file (JSON) and an Excel workbook of the registers and every table of the return.
        Prepared for review: nothing is filed from here. Check the figures with your accountant before uploading.
      </p>
      <div className="mb-6 flex flex-wrap items-end gap-3">
        <label className="text-[12px] text-ink-3">
          {frequency === 'quarterly' ? 'Quarter' : 'Month'}
          {frequency === 'quarterly' ? (
            <select value={quarter} onChange={(e) => setQuarter(e.target.value)} className={field}>
              {recentQuarters().map((q) => (
                <option key={q.value} value={q.value}>{q.label}</option>
              ))}
            </select>
          ) : (
            <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className={field} />
          )}
        </label>
        <Button variant="accent" size="sm" disabled={busy || !period} onClick={() => void generate()}>
          {busy ? 'Building…' : 'Build export'}
        </Button>
      </div>

      {isLoading ? (
        <Skeleton className="h-40" />
      ) : !data?.length ? (
        <Empty kicker="None" title="No exports built yet." />
      ) : (
        <Card>
          <CardContent className="p-4">
            <ul className="space-y-2">
              {data.map((run) => (
                <li key={run.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line bg-bg-2/30 px-3 py-2.5">
                  <div>
                    <span className="text-[13px] font-medium text-ink">{run.period}</span>
                    <span className="ml-2 text-[11px] text-ink-4">built {formatAge(run.createdAt)}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {run.files.map((f) => (
                      <Button key={f.name} asChild size="sm" variant="outline" iconLeft={<Download className="size-3.5" />}>
                        <a href={f.downloadUrl} download={f.name}>{f.name.endsWith('.json') ? 'Portal JSON' : 'Excel'}</a>
                      </Button>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
