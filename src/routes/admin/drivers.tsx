import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { toast } from 'sonner';
import { api, ApiError } from '@/lib/api';
import { formatAge } from '@/lib/status';
import { approvalBody, ApprovalIdField } from '@/components/admin/approval-id-field';
import { ReasonActionDialog } from '@/components/admin/reason-action-dialog';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { FieldError, Label } from '@/components/ui/label';
import { Empty } from '@/components/ui/empty';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { usePermission } from '@/lib/use-permission';

type DriverStatus = 'active' | 'inactive' | 'suspended';
type Driver = {
  id: string;
  name: string | null;
  phone: string;
  vehicleType: string | null;
  vehicleNumber: string | null;
  city: string | null;
  status: DriverStatus;
  activeDeliveries: number;
  lastLocationAt: string | null;
  createdAt: string;
  cashOutstandingPaise: number;
  pendingDeposit: { id: string; amountPaise: number } | null;
};

const inr = (paise: number) =>
  `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

const STATUS_TONE: Record<DriverStatus, 'success' | 'danger' | 'neutral'> = {
  active: 'success',
  suspended: 'danger',
  inactive: 'neutral',
};

function Th({ children, className }: { children?: React.ReactNode; className?: string }) {
  return (
    <th className={`px-4 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-ink-3 ${className ?? ''}`}>
      {children}
    </th>
  );
}
function Td({ children, className }: { children?: React.ReactNode; className?: string }) {
  return <td className={`px-4 py-3 align-middle ${className ?? ''}`}>{children}</td>;
}

export function DriversPanel() {
  const qc = useQueryClient();
  const canManage = usePermission('drivers.manage');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<'all' | DriverStatus>('all');

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['admin', 'drivers'],
    queryFn: () => api<Driver[]>('/admin/drivers'),
    refetchInterval: 15_000,
  });

  // A driver holding the platform's cash is suspended only on an explicit yes: the server answers 409 with the
  // amount held, we ask, and the confirmed call carries `acknowledgeOutstandingCash`.
  const [holdingCash, setHoldingCash] = useState<{ id: string; outstandingPaise: number } | null>(null);
  const [repaying, setRepaying] = useState<Driver | null>(null);

  const setStatusM = useMutation({
    mutationFn: (v: { id: string; action: 'suspend' | 'activate'; acknowledgeOutstandingCash?: boolean; reason?: string }) =>
      api(`/admin/drivers/${v.id}/${v.action}`, {
        method: 'POST',
        body: v.action === 'suspend' ? { acknowledgeOutstandingCash: v.acknowledgeOutstandingCash ?? false, ...(v.reason && { reason: v.reason }) } : {},
      }),
    onSuccess: (_r, v) => {
      toast.success(v.action === 'suspend' ? 'Driver suspended' : 'Driver activated');
      setHoldingCash(null);
      void qc.invalidateQueries({ queryKey: ['admin', 'drivers'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'dispatch'] });
    },
    onError: (e, v) => {
      const held = e instanceof ApiError ? (e.details as { outstandingPaise?: number } | undefined)?.outstandingPaise : undefined;
      if (v.action === 'suspend' && e instanceof ApiError && e.status === 409 && held && held > 0) {
        setHoldingCash({ id: v.id, outstandingPaise: held });
        return;
      }
      toast.error(e instanceof ApiError ? e.message : 'Action failed');
    },
  });

  // COD deposit desk: confirm books the 'deposited' ledger entry; reject moves nothing.
  const decideDepositM = useMutation({
    mutationFn: (v: { driverId: string; depositId: string; action: 'confirm' | 'reject' }) =>
      api(`/admin/drivers/${v.driverId}/cash/deposits/${v.depositId}/${v.action}`, {
        method: 'POST',
        body: {},
      }),
    onSuccess: (_r, v) => {
      toast.success(v.action === 'confirm' ? 'Deposit confirmed — cash booked' : 'Deposit rejected');
      void qc.invalidateQueries({ queryKey: ['admin', 'drivers'] });
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Action failed'),
  });

  const all = data ?? [];
  const digits = q.replace(/\D/g, '');
  const filtered = all.filter((d) => {
    if (status !== 'all' && d.status !== status) return false;
    if (!q.trim()) return true;
    const hay = `${d.name ?? ''} ${d.vehicleNumber ?? ''} ${d.city ?? ''}`.toLowerCase();
    return hay.includes(q.toLowerCase()) || (digits.length > 0 && d.phone.replace(/\D/g, '').includes(digits));
  });

  return (
    <div className="space-y-4">
      <p className="text-[13px] text-ink-3">
        Delivery drivers on the platform. Suspend to block a driver's login and pull them from dispatch; activate to restore.
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-4" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, phone, vehicle, city…" className="pl-8" />
        </div>
        <Select value={status} onValueChange={(v) => setStatus(v as typeof status)}>
          <SelectTrigger className="w-[160px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            <SelectItem value="active">Active</SelectItem>
            <SelectItem value="suspended">Suspended</SelectItem>
            <SelectItem value="inactive">Inactive</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {isLoading ? (
        <div className="space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-14" />)}</div>
      ) : isError ? (
        <Empty kicker="Connection lost" title="Couldn't load drivers" action={<Button variant="outline" onClick={() => refetch()}>Retry</Button>} />
      ) : filtered.length === 0 ? (
        <Empty
          kicker={all.length === 0 ? 'No drivers yet' : 'No matches'}
          title={all.length === 0 ? 'No drivers have signed up.' : 'No drivers match these filters.'}
          description={all.length === 0 ? 'Drivers appear here after they sign up in the driver app.' : undefined}
        />
      ) : (
        <div className="rounded-lg border border-line bg-bg overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead className="bg-bg-2 border-b border-line">
              <tr>
                <Th>Driver</Th>
                <Th>Vehicle</Th>
                <Th>City</Th>
                <Th>Status</Th>
                <Th>Active</Th>
                <Th>COD cash</Th>
                <Th>Joined</Th>
                <Th className="text-right">Action</Th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {filtered.map((d) => (
                <tr key={d.id} className="hover:bg-bg-2/40">
                  <Td>
                    <div className="text-ink">{d.name || <span className="text-ink-4">No name yet</span>}</div>
                    <div className="text-[12px] text-ink-3">{d.phone}</div>
                  </Td>
                  <Td className="text-ink-2">
                    {[d.vehicleType, d.vehicleNumber].filter(Boolean).join(' · ') || <span className="text-ink-4">—</span>}
                  </Td>
                  <Td className="text-ink-2">{d.city || <span className="text-ink-4">—</span>}</Td>
                  <Td><Badge tone={STATUS_TONE[d.status]}>{d.status}</Badge></Td>
                  <Td className="tabular-nums text-ink-2">{d.activeDeliveries}</Td>
                  <Td>
                    <div className="tabular-nums text-ink-2">
                      {d.cashOutstandingPaise > 0 ? inr(d.cashOutstandingPaise) : <span className="text-ink-4">—</span>}
                    </div>
                    {d.cashOutstandingPaise < 0 && (
                      <div className="mt-1 flex items-center gap-1.5">
                        <Badge tone="info">owed {inr(-d.cashOutstandingPaise)}</Badge>
                        {canManage && (
                          <Button variant="outline" size="sm" className="h-6 px-2 text-[11px]" onClick={() => setRepaying(d)}>
                            Repay
                          </Button>
                        )}
                      </div>
                    )}
                    {d.pendingDeposit && (
                      <div className="mt-1 flex items-center gap-1.5">
                        <Badge tone="warning">deposit {inr(d.pendingDeposit.amountPaise)}</Badge>
                        {canManage && (
                          <>
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-6 px-2 text-[11px]"
                              loading={decideDepositM.isPending && decideDepositM.variables?.depositId === d.pendingDeposit.id && decideDepositM.variables.action === 'confirm'}
                              onClick={() => decideDepositM.mutate({ driverId: d.id, depositId: d.pendingDeposit!.id, action: 'confirm' })}
                            >
                              Confirm
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-6 px-2 text-[11px]"
                              loading={decideDepositM.isPending && decideDepositM.variables?.depositId === d.pendingDeposit.id && decideDepositM.variables.action === 'reject'}
                              onClick={() => decideDepositM.mutate({ driverId: d.id, depositId: d.pendingDeposit!.id, action: 'reject' })}
                            >
                              Reject
                            </Button>
                          </>
                        )}
                      </div>
                    )}
                  </Td>
                  <Td className="text-ink-3">{formatAge(d.createdAt)}</Td>
                  <Td className="text-right">
                    {canManage ? (
                      d.status === 'active' ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          loading={setStatusM.isPending && setStatusM.variables?.id === d.id}
                          onClick={() => setStatusM.mutate({ id: d.id, action: 'suspend' })}
                        >
                          Suspend
                        </Button>
                      ) : (
                        <Button
                          variant="outline"
                          size="sm"
                          loading={setStatusM.isPending && setStatusM.variables?.id === d.id}
                          onClick={() => setStatusM.mutate({ id: d.id, action: 'activate' })}
                        >
                          Activate
                        </Button>
                      )
                    ) : (
                      <span className="text-[12px] text-ink-4">View only</span>
                    )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <ReasonActionDialog
        open={holdingCash !== null}
        danger
        title="This driver holds the platform's cash"
        description={`${holdingCash ? inr(holdingCash.outstandingPaise) : ''} of collected cash is still with this driver. Suspending does not clear it: someone must collect it. Suspend anyway?`}
        confirmLabel="Suspend anyway"
        loading={setStatusM.isPending}
        onClose={() => setHoldingCash(null)}
        onConfirm={(reason) => holdingCash && setStatusM.mutate({ id: holdingCash.id, action: 'suspend', acknowledgeOutstandingCash: true, reason })}
      />
      {repaying && (
        <RepayDialog
          driver={repaying}
          onClose={() => setRepaying(null)}
          onDone={() => void qc.invalidateQueries({ queryKey: ['admin', 'drivers'] })}
        />
      )}
    </div>
  );
}

/** Repay a driver the cash he paid out of pocket at a pickup. Never more than the platform owes him. */
function RepayDialog({ driver, onClose, onDone }: { driver: Driver; onClose: () => void; onDone: () => void }) {
  const owedPaise = -driver.cashOutstandingPaise;
  const [rupees, setRupees] = useState(String(owedPaise / 100));
  const [reason, setReason] = useState('');
  const [approvalId, setApprovalId] = useState('');
  const [error, setError] = useState('');
  // One key per dialog: a retry or the second try after the approval is the same repayment.
  const [idempotencyKey] = useState(() => `repay-${crypto.randomUUID()}`);
  const amountPaise = Math.round(Number(rupees) * 100);

  const submit = useMutation({
    mutationFn: () =>
      api(`/admin/drivers/${driver.id}/cash/reimburse`, {
        method: 'POST',
        body: { amountPaise, idempotencyKey, reason: reason.trim(), ...approvalBody(approvalId) },
      }),
    onSuccess: () => {
      toast.success('Repayment recorded');
      onDone();
      onClose();
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === 'approval_required') {
        const id = (e.details as { approvalId?: string } | undefined)?.approvalId;
        setError(`A second admin must approve this. Approval request ${id ?? ''} is open: ask them to approve it, then save again.`);
        if (id) setApprovalId(id);
        return;
      }
      setError(e instanceof ApiError ? e.message : 'Failed');
    },
  });

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Repay {driver.name ?? driver.phone}</DialogTitle>
          <DialogDescription>
            He paid {inr(owedPaise)} of refunds out of his own pocket. Record what you handed back; it cannot be more than that.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div>
            <Label required>Amount (₹)</Label>
            <Input mono type="number" min={0} step="0.01" value={rupees} onChange={(e) => setRupees(e.target.value)} />
          </div>
          <div>
            <Label required>Reason</Label>
            <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. cash handed over at the ops desk" />
          </div>
          <ApprovalIdField id="repay-approval" value={approvalId} onChange={setApprovalId} />
          <FieldError>{error}</FieldError>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button
            variant="ink"
            caps
            loading={submit.isPending}
            disabled={!(amountPaise > 0) || amountPaise > owedPaise || reason.trim().length < 5}
            onClick={() => { setError(''); submit.mutate(); }}
          >
            Record repayment
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
