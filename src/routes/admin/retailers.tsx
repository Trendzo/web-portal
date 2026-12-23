import { useCallback, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowUpRight, Search } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { retailerStatusMeta } from '@/lib/status';
import type { AdminRetailerView, AdminStoreView } from '@/lib/types';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Empty } from '@/components/ui/empty';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Th, Td, useSort, sortRows, sortProps } from '@/components/ui/table';
import { ColumnPicker, useColumnVisibility, type ColumnSpec } from '@/components/ui/column-picker';

const SUB_ROLE_LABEL: Record<string, string> = {
  owner: 'Owner',
  manager: 'Manager',
  staff: 'Floor staff',
};

type RetailerCol = 'role' | 'contact' | 'gstin';
const COL_SPECS: ReadonlyArray<ColumnSpec<RetailerCol>> = [
  { key: 'role', label: 'Role', defaultHidden: true },
  { key: 'contact', label: 'Contact', defaultHidden: true },
  { key: 'gstin', label: 'GSTIN', defaultHidden: true },
];

// Account statuses only — suspension is a STORE-level state and never appears on the
// account, so the old 'Suspended' option always returned zero rows.
type FilterStatus = 'all' | 'unverified' | 'active' | 'closed' | 'terminated';

const STATUS_OPTIONS: ReadonlyArray<{ value: FilterStatus; label: string }> = [
  { value: 'all', label: 'All retailers' },
  { value: 'unverified', label: 'Not verified' },
  { value: 'active', label: 'Active' },
  { value: 'closed', label: 'Closed' },
  { value: 'terminated', label: 'Terminated' },
];

/** Signed up (active account) but the store has not been verified yet. */
const isUnverified = (r: AdminRetailerView) => r.status === 'active' && !r.storeVerifiedAt;

const FILTER_MATCH: Record<FilterStatus, (r: AdminRetailerView) => boolean> = {
  all: () => true,
  unverified: isUnverified,
  active: (r) => r.status === 'active',
  closed: (r) => r.status === 'closed',
  terminated: (r) => r.status === 'terminated',
};

function parseStatus(v: string | null): FilterStatus {
  switch (v) {
    case 'all':
    case 'unverified':
    case 'active':
    case 'closed':
    case 'terminated':
      return v;
    default:
      return 'active';
  }
}

export function RetailersPanel() {
  const [searchParams, setSearchParams] = useSearchParams();
  const status = parseStatus(searchParams.get('status'));
  const q = searchParams.get('q') ?? '';

  /**
   * Both filter inputs are mirrored to the URL so reloads, share-links, and
   * back-navigation from the stores chip preserve the operator's view. We use
   * `replace: true` so each keystroke into the search box doesn't pollute
   * browser history.
   */
  const updateParams = useCallback(
    (patch: { status?: FilterStatus; q?: string }) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (patch.status !== undefined) {
            if (patch.status === 'active') next.delete('status');
            else next.set('status', patch.status);
          }
          if (patch.q !== undefined) {
            if (patch.q === '') next.delete('q');
            else next.set('q', patch.q);
          }
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );
  const setStatus = (v: FilterStatus) => updateParams({ status: v });
  const setQ = (v: string) => updateParams({ q: v });
  const [terminating, setTerminating] = useState<AdminRetailerView | null>(null);

  const qc = useQueryClient();

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['admin', 'retailers', 'all'],
    queryFn: () => api<AdminRetailerView[]>('/admin/retailers'),
  });

  const storesQuery = useQuery({
    queryKey: ['admin', 'stores', 'all'],
    queryFn: () => api<AdminStoreView[]>('/admin/stores'),
  });
  const storeCountByRetailer = (storesQuery.data ?? []).reduce<Record<string, number>>((acc, s) => {
    const rid = s.retailer?.id;
    if (rid) acc[rid] = (acc[rid] ?? 0) + 1;
    return acc;
  }, {});

  const terminate = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      api(`/admin/retailers/${id}/terminate`, { method: 'POST', body: { reason } }),
    onSuccess: () => {
      toast.success('Retailer terminated');
      setTerminating(null);
      void qc.invalidateQueries({ queryKey: ['admin', 'retailers'] });
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Terminate failed'),
  });

  const { sort, toggle } = useSort<'name' | 'status' | 'joined'>({ key: 'joined', dir: 'desc' });
  const cols = useColumnVisibility<RetailerCol>('admin.retailers.cols', COL_SPECS);

  const filtered = (data ?? []).filter((r) => {
    if (!FILTER_MATCH[status](r)) return false;
    if (!q.trim()) return true;
    const n = q.toLowerCase();
    const digits = n.replace(/\D/g, '');
    return (
      (r.email ?? '').toLowerCase().includes(n) ||
      (r.legalName ?? r.storeName ?? '').toLowerCase().includes(n) ||
      (r.storeGstin ?? '').toLowerCase().includes(n) ||
      r.id.toLowerCase().includes(n) ||
      // Phone: match on digits so "9179" finds "+919179621765".
      (digits.length > 0 && r.phone.replace(/\D/g, '').includes(digits))
    );
  });

  const sorted = sortRows(filtered, sort, (r, key) => {
    if (key === 'name') return r.legalName ?? r.storeName ?? '';
    if (key === 'status') return r.status;
    if (key === 'joined') return new Date(r.createdAt);
    return null;
  });

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-[13px] text-ink-3 leading-relaxed">
          Retailers sign up in the app and start using it straight away. Their store goes live once its
          verification is approved (Compliance → Verifications).
        </p>
        <Button asChild variant="ink" size="sm">
          <Link to="/admin/retailers/new">+ New retailer</Link>
        </Button>
      </div>

      {/* Toolbar */}
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-1 max-w-md items-center gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-ink-3" />
            <Input
              placeholder="Search name, email, phone, GSTIN, ID…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              className="!pl-9"
            />
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Select value={status} onValueChange={(v) => setStatus(v as FilterStatus)}>
            <SelectTrigger className="sm:w-52"><SelectValue /></SelectTrigger>
            <SelectContent>
              {STATUS_OPTIONS.map((o) => (
                <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <span className="text-[12px] text-ink-3 hidden sm:inline">
            {filtered.length} {filtered.length === 1 ? 'result' : 'results'}
          </span>
          <ColumnPicker
            columns={COL_SPECS}
            isVisible={cols.isVisible}
            onToggle={cols.toggle}
            onReset={cols.reset}
          />
        </div>
      </div>

      {isLoading ? (
        <div className="space-y-2">
          {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-16" />)}
        </div>
      ) : isError ? (
        <Empty
          kicker="Connection lost"
          title="Couldn't load retailers"
          description="The API didn't respond. Try again, or check the backend."
          action={<Button variant="outline" onClick={() => refetch()}>Retry</Button>}
        />
      ) : filtered.length === 0 ? (
        <Empty
          kicker={q ? 'No matches' : 'All clear'}
          title={q ? 'No retailers match your search.' : 'No retailers in this state.'}
          description={q ? 'Try a different keyword.' : 'When new retailers sign up, they appear here.'}
        />
      ) : (
        <div className="rounded-lg border border-line bg-bg overflow-x-auto">
          {/* Desktop: table */}
          <table className="hidden md:table w-full text-[13px] min-w-[900px]">
            <thead className="bg-bg-2 border-b border-line">
              <tr>
                <Th {...sortProps(sort, 'name', toggle)}>Retailer</Th>
                {cols.isVisible('role') && <Th>Role</Th>}
                {cols.isVisible('contact') && <Th>Contact</Th>}
                {cols.isVisible('gstin') && <Th>GSTIN</Th>}
                <Th {...sortProps(sort, 'status', toggle)}>Status</Th>
                <Th {...sortProps(sort, 'joined', toggle)}>Joined</Th>
                <Th className="text-right">Actions</Th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {sorted.map((r) => {
                const meta = retailerStatusMeta(r.status);
                return (
                  <tr key={r.id} className="hover:bg-bg-2/50 transition-colors">
                    <Td>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-medium text-ink">{r.legalName ?? r.storeName ?? r.phone}</span>
                        {!cols.isVisible('role') && (
                          <Badge tone="info" flat>{SUB_ROLE_LABEL[r.subRole] ?? r.subRole}</Badge>
                        )}
                        {(() => {
                          const count = storeCountByRetailer[r.id] ?? 0;
                          if (count === 0) return null;
                          return (
                            <Link
                              to={`/admin/stores?retailerId=${r.id}`}
                              className="inline-flex items-center gap-1 rounded-full border border-line bg-bg-2 px-2 py-0.5 text-[11px] text-ink-3 hover:text-ink hover:bg-bg-3"
                            >
                              {count} {count === 1 ? 'store' : 'stores'}
                            </Link>
                          );
                        })()}
                      </div>
                      <div className="text-[11px] text-ink-4 font-mono mt-0.5 truncate max-w-[180px]">
                        {r.id}
                      </div>
                    </Td>
                    {cols.isVisible('role') && (
                      <Td>
                        <Badge tone="info" flat>{SUB_ROLE_LABEL[r.subRole] ?? r.subRole}</Badge>
                      </Td>
                    )}
                    {cols.isVisible('contact') && (
                      <Td>
                        <div className="text-ink-2">{r.email ?? '—'}</div>
                        <div className="text-[11.5px] text-ink-3 mt-0.5">{r.phone}</div>
                      </Td>
                    )}
                    {cols.isVisible('gstin') && (
                      <Td className="font-mono text-[12px]">{r.storeGstin ?? '—'}</Td>
                    )}
                    <Td>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge tone={meta.tone}>{meta.label}</Badge>
                        {isUnverified(r) && <Badge tone="warning" flat>Not verified</Badge>}
                      </div>
                    </Td>
                    <Td className="text-[12px] text-ink-3">
                      {new Date(r.createdAt).toLocaleDateString('en-IN', {
                        day: 'numeric', month: 'short', year: 'numeric',
                      })}
                    </Td>
                    <Td className="text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {r.status === 'active' ? (
                          <Button
                            variant="outline"
                            size="sm"
                            className="text-danger border-danger/40 hover:bg-danger/5"
                            onClick={() => setTerminating(r)}
                          >
                            Terminate
                          </Button>
                        ) : null}
                        <Button asChild variant="ghost" size="sm" iconRight={<ArrowUpRight className="size-3.5" />}>
                          <Link to={`/admin/retailers/${r.id}`}>View</Link>
                        </Button>
                      </div>
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {/* Mobile: stacked cards */}
          <ul className="md:hidden divide-y divide-line">
            {sorted.map((r) => {
              const meta = retailerStatusMeta(r.status);
              return (
                <li key={r.id} className="p-4 space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-medium text-ink truncate">{r.legalName ?? r.storeName ?? r.phone}</div>
                      <div className="text-[12.5px] text-ink-3 truncate mt-0.5">{r.email ?? r.phone}</div>
                    </div>
                    <Badge tone={isUnverified(r) ? 'warning' : meta.tone}>
                      {isUnverified(r) ? 'Not verified' : meta.label}
                    </Badge>
                  </div>
                  <div className="flex items-center gap-2 text-[12px] text-ink-3 font-mono">
                    <Badge tone="info" flat>{SUB_ROLE_LABEL[r.subRole] ?? r.subRole}</Badge>
                    <span>·</span>
                    <span>{r.storeGstin ?? '—'}</span>
                  </div>
                  {r.status === 'active' && (
                    <div className="flex gap-2 pt-1">
                      <Button
                        variant="outline"
                        size="sm"
                        className="flex-1 text-danger border-danger/40"
                        onClick={() => setTerminating(r)}
                      >
                        Terminate
                      </Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <ReasonActionDialog
        title="Terminate retailer"
        description="This permanently terminates the retailer and their store. It cannot be undone."
        confirmLabel="Terminate"
        danger
        target={terminating}
        onClose={() => setTerminating(null)}
        onConfirm={(reason) => { if (terminating) terminate.mutate({ id: terminating.id, reason }); }}
        loading={terminate.isPending}
      />
    </div>
  );
}

function ReasonActionDialog({
  title,
  description,
  confirmLabel,
  danger = false,
  target,
  onClose,
  onConfirm,
  loading,
}: {
  title: string;
  description: string;
  confirmLabel: string;
  danger?: boolean;
  target: AdminRetailerView | null;
  onClose: () => void;
  onConfirm: (reason: string) => void;
  loading: boolean;
}) {
  const [reason, setReason] = useState('');

  return (
    <Dialog
      open={Boolean(target)}
      onOpenChange={(o) => {
        if (!o) { onClose(); setReason(''); }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <div>
          <Label htmlFor="action-reason" required>Reason</Label>
          <Input
            id="action-reason"
            placeholder="Internal reason (logged)"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => { onClose(); setReason(''); }}>Cancel</Button>
          <Button
            variant={danger ? 'danger' : 'ink'}
            disabled={reason.trim().length === 0}
            loading={loading}
            onClick={() => onConfirm(reason.trim())}
          >
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
