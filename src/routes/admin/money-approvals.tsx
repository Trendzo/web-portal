import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Check, X } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { formatAge, formatPaise } from '@/lib/status';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Empty } from '@/components/ui/empty';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ReasonActionDialog } from '@/components/admin/reason-action-dialog';
import { CopyableId } from '@/components/ui/copyable-id';

type MoneyApproval = {
  id: string;
  kind: string;
  subjectId: string;
  payload: Record<string, unknown>;
  amountPaise: number;
  status: 'pending' | 'approved' | 'rejected' | 'expired' | 'consumed' | 'withdrawn';
  requestedBy: string;
  requestReason: string;
  decidedBy: string | null;
  decisionNote: string | null;
  decidedAt: string | null;
  expiresAt: string;
  createdAt: string;
};

const KIND_LABEL: Record<string, string> = {
  payout_run: 'Run payout',
  payout_initiate: 'Send payout to bank',
  payout_complete: 'Mark payout paid',
  historical_settlement: 'Historical settlement',
  payout_hold: 'Place payout hold',
  payout_hold_release: 'Release payout hold',
  payout_adjustment: 'Payout adjustment',
  early_disbursement: 'Early payout',
  recovery_cancel: 'Waive recovery',
  dispute_decision: 'Dispute decision against store',
  fee_config: 'Fee / TCS change',
  fee_override: 'Retailer fee override',
};

/**
 * Second-admin approvals. An action above its approval threshold opens a request here; a
 * DIFFERENT admin reviews exactly what will run and approves it. The requester then repeats
 * the action with the approval id, which works once and expires.
 */
export function MoneyApprovalsPanel() {
  const qc = useQueryClient();
  const [deciding, setDeciding] = useState<{ row: MoneyApproval; decision: 'approve' | 'reject' } | null>(null);
  const { data, isLoading } = useQuery({
    queryKey: ['admin', 'money-approvals'],
    queryFn: () => api<MoneyApproval[]>('/admin/money-approvals?limit=200'),
  });
  const list = data ?? [];

  async function decide(row: MoneyApproval, decision: 'approve' | 'reject', note: string) {
    try {
      await api(`/admin/money-approvals/${row.id}/${decision}`, { method: 'POST', body: { note } });
      toast.success(decision === 'approve' ? 'Approved. The requester can now run the action.' : 'Rejected');
      void qc.invalidateQueries({ queryKey: ['admin', 'money-approvals'] });
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'Could not record the decision');
    }
  }

  const bucket = (statuses: MoneyApproval['status'][]) => list.filter((r) => statuses.includes(r.status));

  return (
    <div>
      <p className="mb-4 max-w-3xl text-[13px] text-ink-3 leading-relaxed">
        Money actions above their limit need a second admin. Review what will run, then approve or
        reject. You cannot decide a request you opened yourself.
      </p>
      <Tabs defaultValue="pending">
        <TabsList>
          <TabsTrigger value="pending">Waiting <span className="ml-1.5 text-warning font-mono">{bucket(['pending']).length}</span></TabsTrigger>
          <TabsTrigger value="approved">Approved <span className="ml-1.5 text-ink-3">{bucket(['approved']).length}</span></TabsTrigger>
          <TabsTrigger value="done">Closed <span className="ml-1.5 text-ink-3">{bucket(['consumed', 'rejected', 'expired', 'withdrawn']).length}</span></TabsTrigger>
        </TabsList>
        {([
          ['pending', ['pending']],
          ['approved', ['approved']],
          ['done', ['consumed', 'rejected', 'expired', 'withdrawn']],
        ] as const).map(([tab, statuses]) => (
          <TabsContent key={tab} value={tab}>
            {isLoading ? (
              <Skeleton className="h-32" />
            ) : bucket([...statuses]).length === 0 ? (
              <Empty kicker="None" title="Nothing in this bucket." />
            ) : (
              <ul className="space-y-2">
                {bucket([...statuses]).map((r) => (
                  <Card key={r.id}>
                    <CardContent className="p-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[14px] font-semibold text-ink">{KIND_LABEL[r.kind] ?? r.kind}</span>
                            <Badge tone={r.status === 'approved' ? 'success' : r.status === 'pending' ? 'warning' : 'neutral'} pulse={r.status === 'pending'}>{r.status}</Badge>
                            <Badge tone="neutral" flat>{formatPaise(r.amountPaise)}</Badge>
                          </div>
                          <p className="mt-1 text-[12.5px] text-ink-2">{r.requestReason}</p>
                          <pre className="mt-2 max-h-40 overflow-auto rounded-md bg-bg-2/50 p-2 text-[11px] text-ink-2">{JSON.stringify(r.payload, null, 2)}</pre>
                          <div className="mt-1 flex flex-wrap items-center gap-2 text-[11.5px] text-ink-4">
                            <span>Requested {formatAge(r.createdAt)}</span>
                            <span>· Approval id</span>
                            <CopyableId value={r.id} />
                          </div>
                          {r.decisionNote && <p className="mt-1 text-[11.5px] italic text-ink-3">{r.decisionNote}</p>}
                        </div>
                        {r.status === 'pending' && (
                          <div className="flex gap-1.5 shrink-0">
                            <Button size="sm" variant="outline" className="text-danger border-danger/40 hover:bg-danger/5" iconLeft={<X className="size-3.5" />} onClick={() => setDeciding({ row: r, decision: 'reject' })}>Reject</Button>
                            <Button size="sm" variant="accent" iconLeft={<Check className="size-3.5" />} onClick={() => setDeciding({ row: r, decision: 'approve' })}>Approve</Button>
                          </div>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </ul>
            )}
          </TabsContent>
        ))}
      </Tabs>

      <ReasonActionDialog
        open={Boolean(deciding)}
        title={deciding?.decision === 'approve' ? 'Approve this action?' : 'Reject this request?'}
        description={
          deciding?.decision === 'approve'
            ? 'The requester can run exactly this action once. Check the amount and details first.'
            : 'The requester is told it was rejected.'
        }
        confirmLabel={deciding?.decision === 'approve' ? 'Approve' : 'Reject'}
        danger={deciding?.decision === 'reject'}
        minReasonLength={deciding?.decision === 'reject' ? 3 : 0}
        onClose={() => setDeciding(null)}
        onConfirm={(note) => {
          if (deciding) void decide(deciding.row, deciding.decision, note);
          setDeciding(null);
        }}
      />
    </div>
  );
}
