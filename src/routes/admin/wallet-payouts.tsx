import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Banknote, CheckCircle2, Send, Timer, XCircle } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { formatAge, formatPaise } from '@/lib/status';
import type { WalletPayout, WalletPayoutStatus } from '@/lib/types';
import { approvalBody, ApprovalIdField } from '@/components/admin/approval-id-field';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Empty } from '@/components/ui/empty';
import { Input } from '@/components/ui/input';
import { FieldError, Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

const STATUS_TONE: Record<WalletPayoutStatus, 'warning' | 'info' | 'success' | 'neutral' | 'danger'> = {
  pending_claim: 'warning',
  awaiting_bank: 'info',
  paid: 'success',
  escheated: 'neutral',
  failed: 'danger',
};

const STATUS_LABEL: Record<WalletPayoutStatus, string> = {
  pending_claim: 'Waiting for customer to claim',
  awaiting_bank: 'Transfer in progress',
  paid: 'Paid',
  escheated: 'Returned to platform',
  failed: 'Transfer failed',
};

/** What an admin can do to one payout; each is one backend action. */
type Action =
  | { kind: 'disburse'; payout: WalletPayout }
  | { kind: 'paid'; payout: WalletPayout }
  | { kind: 'failed'; payout: WalletPayout }
  | { kind: 'escheat'; payout: WalletPayout };

const DAY_MS = 1000 * 60 * 60 * 24;
const claimWindowOpen = (p: WalletPayout) => new Date(p.claimWindowEndsAt).getTime() > Date.now();

export function WalletPayoutsPanel() {
  const { data, isLoading } = useQuery({
    queryKey: ['admin', 'wallet-payouts'],
    queryFn: () => api<WalletPayout[]>('/admin/wallet-payouts'),
  });
  const [action, setAction] = useState<Action | null>(null);
  const list = data ?? [];

  return (
    <div>
      <p className="mb-4 max-w-3xl text-[13px] text-ink-3 leading-relaxed">
        Customers who closed their account but still had money in their wallet. Record the bank account
        the customer gave support, make the transfer, then record the bank's reference (UTR) when it
        lands. Money nobody claims can be returned to the platform only after the claim window ends.
      </p>

      <Tabs defaultValue="active">
        <TabsList>
          <TabsTrigger value="active">Active queue</TabsTrigger>
          <TabsTrigger value="settled">Settled</TabsTrigger>
        </TabsList>

        <TabsContent value="active">
          <List
            loading={isLoading}
            list={list.filter((p) => p.status === 'pending_claim' || p.status === 'awaiting_bank' || p.status === 'failed')}
            onAction={setAction}
          />
        </TabsContent>
        <TabsContent value="settled">
          <List loading={isLoading} list={list.filter((p) => p.status === 'paid' || p.status === 'escheated')} onAction={setAction} />
        </TabsContent>
      </Tabs>

      {action && <ActionDialog action={action} onClose={() => setAction(null)} />}
    </div>
  );
}

function List({ loading, list, onAction }: { loading: boolean; list: WalletPayout[]; onAction: (a: Action) => void }) {
  if (loading) return <div className="space-y-2">{[0, 1].map((i) => <Skeleton key={i} className="h-24" />)}</div>;
  if (list.length === 0) return <Empty kicker="Empty" title="No payouts in this bucket." />;
  return (
    <ul className="space-y-2">
      {list.map((p) => {
        const claimDaysLeft = Math.ceil((new Date(p.claimWindowEndsAt).getTime() - Date.now()) / DAY_MS);
        const open = p.status === 'pending_claim' || p.status === 'failed';
        return (
          <Card key={p.id}>
            <CardContent className="p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[14px] font-semibold text-ink">{p.consumerEmail}</span>
                    <Badge tone={STATUS_TONE[p.status]} pulse={p.status === 'pending_claim' || p.status === 'failed'}>
                      {STATUS_LABEL[p.status]}
                    </Badge>
                    <Badge tone="neutral" flat>{formatPaise(p.balancePaise)}</Badge>
                  </div>
                  <div className="mt-1 text-[12px] text-ink-3">
                    Closed {formatAge(p.closedAt)}
                    {open && (
                      <>
                        <Timer className="size-3 inline mx-1" />
                        {claimWindowOpen(p) ? `${claimDaysLeft}d left to claim` : 'Claim window over'}
                      </>
                    )}
                    {p.bankAccountMasked && <> · Bank {p.bankAccountMasked}</>}
                    {p.utr && <> · UTR <span className="font-mono">{p.utr}</span></>}
                    {p.paidAt && <> · Paid {formatAge(p.paidAt)}</>}
                  </div>
                  {p.failureReason && <div className="mt-1 text-[12px] text-danger">Failed: {p.failureReason}</div>}
                </div>
                <div className="flex flex-wrap gap-2">
                  {open && (
                    <Button size="sm" variant="accent" iconLeft={<Send className="size-3.5" />} onClick={() => onAction({ kind: 'disburse', payout: p })}>
                      {p.status === 'failed' ? 'Retry transfer' : 'Pay out'}
                    </Button>
                  )}
                  {p.status === 'awaiting_bank' && (
                    <>
                      <Button size="sm" variant="accent" iconLeft={<CheckCircle2 className="size-3.5" />} onClick={() => onAction({ kind: 'paid', payout: p })}>
                        Mark paid
                      </Button>
                      <Button size="sm" variant="outline" iconLeft={<XCircle className="size-3.5" />} onClick={() => onAction({ kind: 'failed', payout: p })}>
                        Mark failed
                      </Button>
                    </>
                  )}
                  {open && (
                    <Button
                      size="sm"
                      variant="outline"
                      iconLeft={<Banknote className="size-3.5" />}
                      disabled={claimWindowOpen(p)}
                      title={claimWindowOpen(p) ? 'Available once the claim window is over' : undefined}
                      onClick={() => onAction({ kind: 'escheat', payout: p })}
                    >
                      Return to platform
                    </Button>
                  )}
                </div>
              </div>
            </CardContent>
          </Card>
        );
      })}
    </ul>
  );
}

const COPY: Record<Action['kind'], { title: string; description: string; confirm: string }> = {
  disburse: {
    title: 'Pay out wallet balance',
    description: 'Record where the money is going. A second admin must approve large amounts.',
    confirm: 'Start payout',
  },
  paid: {
    title: 'Mark as paid',
    description: 'Enter the bank reference (UTR) from the statement. It can be used for one payout only.',
    confirm: 'Mark paid',
  },
  failed: {
    title: 'Mark transfer failed',
    description: 'The money stays with the customer\'s claim; you can retry the transfer afterwards.',
    confirm: 'Mark failed',
  },
  escheat: {
    title: 'Return to platform',
    description: 'The claim window is over and nobody claimed this balance. A second admin must approve large amounts.',
    confirm: 'Return to platform',
  },
};

function ActionDialog({ action, onClose }: { action: Action; onClose: () => void }) {
  const queryClient = useQueryClient();
  const { kind, payout } = action;
  const [text, setText] = useState(''); // bank account / UTR / failure reason
  const [reason, setReason] = useState('');
  const [approvalId, setApprovalId] = useState('');
  const [error, setError] = useState('');

  const submit = useMutation({
    mutationFn: () => {
      const base = `/admin/wallet-payouts/${payout.id}`;
      const approval = { ...approvalBody(approvalId), reason: reason.trim() };
      if (kind === 'disburse') return api(`${base}/disburse`, { method: 'POST', body: { bankAccountRef: text.trim(), ...approval } });
      if (kind === 'paid') return api(`${base}/paid`, { method: 'POST', body: { utr: text.trim() } });
      if (kind === 'failed') return api(`${base}/failed`, { method: 'POST', body: { reason: text.trim() } });
      return api(`${base}/escheat`, { method: 'POST', body: approval });
    },
    onSuccess: () => {
      toast.success('Done');
      void queryClient.invalidateQueries({ queryKey: ['admin', 'wallet-payouts'] });
      onClose();
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === 'approval_required') {
        const id = (e.details as { approvalId?: string } | undefined)?.approvalId;
        setError(`A second admin must approve this. Approval request ${id ?? ''} is open: ask them to approve it, paste the id below and save again.`);
        if (id) setApprovalId(id);
        return;
      }
      setError(e instanceof ApiError ? e.message : 'Failed');
    },
  });

  const needsText = kind !== 'escheat';
  const needsApproval = kind === 'disburse' || kind === 'escheat';
  const textLabel = kind === 'disburse' ? 'Bank account / UPI id' : kind === 'paid' ? 'UTR' : 'Reason for failure';
  const textOk = !needsText || (kind === 'paid' ? text.trim().length >= 6 : kind === 'failed' ? text.trim().length >= 5 : text.trim().length >= 4);
  const reasonOk = !needsApproval || reason.trim().length >= 5;

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{COPY[kind].title}</DialogTitle>
          <DialogDescription>
            {COPY[kind].description} {formatPaise(payout.balancePaise)} for {payout.consumerEmail}.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {needsText && (
            <div>
              <Label required>{textLabel}</Label>
              <Input mono={kind === 'paid'} value={text} onChange={(e) => setText(e.target.value)} />
            </div>
          )}
          {needsApproval && (
            <>
              <div>
                <Label required>Reason</Label>
                <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Internal reason (logged)" />
              </div>
              <ApprovalIdField id="wallet-payout-approval" value={approvalId} onChange={setApprovalId} />
            </>
          )}
          <FieldError>{error}</FieldError>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="ink" caps loading={submit.isPending} disabled={!textOk || !reasonOk} onClick={() => { setError(''); submit.mutate(); }}>
            {COPY[kind].confirm}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
