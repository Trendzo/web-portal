import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowLeft, Check, ExternalLink, FileText, ImageIcon, Pencil, X } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { formatAge } from '@/lib/status';
import {
  formatFieldValue,
  verificationDocStatusMeta,
  verificationKindLabel,
  verificationStatusMeta,
  type FieldReview,
  type VerificationCycle,
} from '@/lib/verification';
import { Page, PageHeader, SectionHeading } from '@/components/ui/page';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Empty } from '@/components/ui/empty';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { MetaList } from '@/components/ui/meta-list';
import { CopyableId } from '@/components/ui/copyable-id';
import { ReasonActionDialog } from '@/components/admin/reason-action-dialog';
import { VerificationDetailsDialog } from '@/components/admin/verification-details-dialog';
import { PermissionGate } from '@/components/shell/PermissionGate';

const isImageUrl = (url: string) => /\.(jpe?g|png|webp|gif)(\?|$)/i.test(url);
const dayDiff = (iso: string) => Math.round((new Date(iso).getTime() - Date.now()) / 86_400_000);

type Reviews = Record<string, FieldReview>;

/**
 * One verification cycle: the details a store submitted, its documents, and the reviewer's
 * three outcomes. Approve (everything checks out), ask for changes (the retailer fixes ONLY
 * what is flagged and resubmits) or decline (terminal; the retailer starts a fresh draft).
 */
export default function AdminComplianceDetail() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const [dialog, setDialog] = useState<'changes' | 'decline' | 'edit' | null>(null);
  const [rejectDoc, setRejectDoc] = useState<{ docId: string; label: string } | null>(null);
  const [reviews, setReviews] = useState<Reviews>({});

  const { data, isLoading, isError } = useQuery({
    queryKey: ['admin', 'compliance', id],
    queryFn: () => api<VerificationCycle>(`/admin/compliance/kyc/${id}`),
    enabled: Boolean(id),
  });

  // The reviewer starts from whatever has already been recorded on the cycle. Seeded once per
  // submission: deciding a document refetches the cycle and must not drop unsent field flags.
  const submission = data ? `${data.id}:${data.status}:${data.submittedAt}` : null;
  useEffect(() => {
    if (!data) return;
    setReviews(Object.fromEntries(data.fields.flatMap((f) => (f.review ? [[f.key, f.review]] : []))));
  }, [submission]); // eslint-disable-line react-hooks/exhaustive-deps

  function refresh() {
    void qc.invalidateQueries({ queryKey: ['admin', 'compliance'] });
    void qc.invalidateQueries({ queryKey: ['admin', 'stores'] });
  }
  const onError = (e: unknown) => toast.error(e instanceof ApiError ? e.message : 'Action failed');

  const decideDoc = useMutation({
    mutationFn: ({ docId, decision, note }: { docId: string; decision: 'verified' | 'rejected'; note?: string }) =>
      api(`/admin/compliance/kyc/${id}/documents/${docId}/decide`, {
        method: 'POST',
        body: { decision, ...(note ? { note } : {}) },
      }),
    onSuccess: (_d, v) => {
      toast.success(v.decision === 'verified' ? 'Document verified' : 'Document rejected');
      setRejectDoc(null);
      refresh();
    },
    onError,
  });

  const decide = useMutation({
    mutationFn: (body: { decision: 'approved' | 'changes_requested' | 'rejected'; reason?: string; fieldReviews?: Reviews }) =>
      api(`/admin/compliance/kyc/${id}/decide`, { method: 'POST', body }),
    onSuccess: (_d, { decision }) => {
      toast.success(
        decision === 'approved' ? 'Verification approved' : decision === 'rejected' ? 'Verification declined' : 'Sent back for changes',
      );
      setDialog(null);
      refresh();
    },
    onError,
  });

  const saveDetails = useMutation({
    mutationFn: (patch: Record<string, unknown>) =>
      api(`/admin/compliance/kyc/${id}/details`, { method: 'PATCH', body: patch }),
    onSuccess: () => {
      toast.success('Details saved');
      setDialog(null);
      refresh();
    },
    onError,
  });

  if (isLoading) return <Page><Skeleton className="h-72" /></Page>;
  if (isError || !data) {
    return (
      <Page>
        <PageHeader title="Verification not found" />
        <Empty kicker="Not found" title="No verification matches this id." />
      </Page>
    );
  }

  const meta = verificationStatusMeta(data.status);
  const isInitial = data.kind === 'initial';
  const underReview = data.status === 'submitted';
  // Details can be corrected by an admin any time before the cycle is decided.
  const openForEdit = isInitial && ['pending', 'submitted', 'changes_requested'].includes(data.status);

  const requiredDocs = data.documents.filter((d) => d.required);
  const allDocsVerified = requiredDocs.every((d) => d.status === 'verified');
  const rejectedDocs = data.documents.filter((d) => d.status === 'rejected').length;
  const flaggedFields = Object.values(reviews).filter((r) => r.status === 'needs_change').length;
  const canApprove = underReview && allDocsVerified && flaggedFields === 0;
  const canSendBack = underReview && flaggedFields + rejectedDocs > 0;
  const uploaded = data.documents.filter((d) => d.status !== 'missing').length;
  const dueIn = data.dueAt ? dayDiff(data.dueAt) : null;

  const setReview = (key: string, review: FieldReview | null) =>
    setReviews((r) => {
      const next = { ...r };
      if (review) next[key] = review;
      else delete next[key];
      return next;
    });

  return (
    <Page>
      <PageHeader
        kicker="Compliance"
        title={data.storeName ?? 'Store verification'}
        description={
          <span className="flex flex-wrap items-center gap-2 text-[12.5px] text-ink-3">
            <CopyableId value={data.storeId} label="store id" />
            <span className="text-ink-4">·</span>
            <span>{verificationKindLabel(data.kind)}</span>
            {data.dueAt && (
              <>
                <span className="text-ink-4">·</span>
                <span>Due {new Date(data.dueAt).toLocaleDateString()}</span>
              </>
            )}
          </span>
        }
        actions={
          <Button asChild variant="ghost" size="sm" iconLeft={<ArrowLeft className="size-3.5" />}>
            <Link to="/admin/compliance">Back to queue</Link>
          </Button>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Badge tone={meta.tone}>{meta.label}</Badge>
        {dueIn !== null && (
          <Badge tone={dueIn < 0 ? 'danger' : dueIn < 7 ? 'warning' : 'neutral'} flat>
            {dueIn < 0 ? `${-dueIn} days overdue` : `Due in ${dueIn} days`}
          </Badge>
        )}
        {isInitial && data.storeVerified && <Badge tone="success" flat>Store verified</Badge>}
      </div>

      <div className="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <StatTile label="Documents required" value={requiredDocs.length} />
        <StatTile label="Uploaded" value={uploaded} tone={uploaded > 0 ? 'info' : 'neutral'} />
        <StatTile label="Verified" value={data.documents.filter((d) => d.status === 'verified').length} tone="success" />
        <StatTile
          label="Needs fixing"
          value={rejectedDocs + flaggedFields}
          tone={rejectedDocs + flaggedFields > 0 ? 'danger' : 'neutral'}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {isInitial && (
            <Card>
              <CardContent className="p-6">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <SectionHeading kicker="Details" title="Submitted by retailer" />
                    <p className="mt-1 text-[12.5px] text-ink-3">
                      {underReview
                        ? 'Mark each detail as correct or flag it. The retailer can only edit what you flag.'
                        : 'Details are reviewable once the retailer submits.'}
                    </p>
                  </div>
                  {openForEdit && (
                    <PermissionGate action="kyc.decide">
                      <Button variant="outline" size="sm" iconLeft={<Pencil className="size-3.5" />} onClick={() => setDialog('edit')}>
                        Edit on their behalf
                      </Button>
                    </PermissionGate>
                  )}
                </div>
                <ul className="mt-4 space-y-2">
                  {data.fields.map((f) => {
                    const review = reviews[f.key];
                    const flagged = review?.status === 'needs_change';
                    return (
                      <li key={f.key} className={`rounded-lg border px-4 py-3 ${flagged ? 'border-danger/40 bg-danger/5' : 'border-line bg-bg'}`}>
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <div className="kicker">{f.label}</div>
                            <div className="mt-0.5 break-words text-[13.5px] text-ink">{formatFieldValue(f.key, f.value)}</div>
                          </div>
                          {underReview && (
                            <PermissionGate action="kyc.decide">
                              <div className="flex shrink-0 gap-1.5">
                                <Button
                                  variant="outline"
                                  size="sm"
                                  iconLeft={<Check className="size-3.5" />}
                                  className={review?.status === 'ok' ? 'border-success/40 bg-success/5 text-success' : ''}
                                  onClick={() => setReview(f.key, review?.status === 'ok' ? null : { status: 'ok' })}
                                >
                                  Correct
                                </Button>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  iconLeft={<X className="size-3.5" />}
                                  className={flagged ? 'border-danger/40 bg-danger/5 text-danger' : ''}
                                  onClick={() => setReview(f.key, flagged ? null : { status: 'needs_change', note: '' })}
                                >
                                  Flag
                                </Button>
                              </div>
                            </PermissionGate>
                          )}
                        </div>
                        {flagged && underReview && (
                          <Input
                            className="mt-2"
                            placeholder="What should the retailer fix?"
                            value={review?.note ?? ''}
                            onChange={(e) => setReview(f.key, { status: 'needs_change', note: e.target.value })}
                          />
                        )}
                        {!underReview && review?.status === 'needs_change' && review.note && (
                          <p className="mt-1.5 text-[12px] text-danger">{review.note}</p>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardContent className="p-6">
              <SectionHeading kicker="Documents" title="Submitted by retailer" />
              <p className="mt-1 text-[12.5px] text-ink-3">
                {underReview
                  ? 'Review each document individually. Reject the ones that need replacing; the retailer only re-uploads those.'
                  : 'This verification is not under review, so documents cannot be actioned.'}
              </p>
              <ul className="mt-4 space-y-2">
                {data.documents.map((d) => {
                  const previewable = d.fileUrl && isImageUrl(d.fileUrl);
                  const docMeta = verificationDocStatusMeta(d.status);
                  const actionable = underReview && d.id !== null && d.status !== 'missing';
                  const busy = decideDoc.isPending && decideDoc.variables?.docId === d.id;
                  return (
                    <li key={d.kind} className="flex items-start justify-between gap-3 rounded-lg border border-line bg-bg px-4 py-3">
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        {previewable ? (
                          <a href={d.fileUrl!} target="_blank" rel="noreferrer" className="size-14 shrink-0 overflow-hidden rounded-md border border-line bg-bg-2">
                            <img src={d.fileUrl!} alt={d.label} className="size-full object-cover transition-transform hover:scale-105" />
                          </a>
                        ) : (
                          <span className="flex size-14 shrink-0 items-center justify-center rounded-md border border-line bg-bg-2 text-ink-3">
                            {d.fileUrl ? <FileText className="size-5" /> : <ImageIcon className="size-5 opacity-30" />}
                          </span>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="text-[13.5px] font-medium text-ink">
                            {d.label}
                            {!d.required && <span className="ml-1.5 text-[11px] font-normal text-ink-4">optional</span>}
                          </div>
                          <div className="mt-0.5 text-[11.5px] text-ink-3">
                            {d.uploadedAt ? `Uploaded ${formatAge(d.uploadedAt)}` : 'Not uploaded'}
                          </div>
                          <div className="mt-1.5 flex flex-wrap items-center gap-2">
                            <Badge tone={docMeta.tone}>{docMeta.label}</Badge>
                            {d.reviewedAt && <span className="text-[11px] text-ink-4">reviewed {formatAge(d.reviewedAt)}</span>}
                          </div>
                          {d.reviewerNote && (
                            <p className="mt-1.5 rounded-md border border-danger/30 bg-danger/5 px-2 py-1 text-[12px] text-danger">{d.reviewerNote}</p>
                          )}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {d.fileUrl && (
                          <Button asChild variant="outline" size="sm" iconRight={<ExternalLink className="size-3.5" />}>
                            <a href={d.fileUrl} target="_blank" rel="noreferrer">View</a>
                          </Button>
                        )}
                        {actionable && (
                          <PermissionGate action="kyc.decide">
                            <Button
                              variant="outline"
                              size="sm"
                              loading={busy && decideDoc.variables?.decision === 'verified'}
                              disabled={d.status === 'verified' || decideDoc.isPending}
                              iconLeft={<Check className="size-3.5" />}
                              className="border-success/40 text-success hover:bg-success/5"
                              onClick={() => decideDoc.mutate({ docId: d.id!, decision: 'verified' })}
                            >
                              Verify
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={d.status === 'rejected' || decideDoc.isPending}
                              iconLeft={<X className="size-3.5" />}
                              className="border-danger/40 text-danger hover:bg-danger/5"
                              onClick={() => setRejectDoc({ docId: d.id!, label: d.label })}
                            >
                              Reject
                            </Button>
                          </PermissionGate>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </CardContent>
          </Card>
        </div>

        <Card className="h-fit">
          <CardContent className="p-6">
            <SectionHeading kicker="Decision" title="Approve, send back or decline" />
            <MetaList
              cols={1}
              items={[
                { label: 'Submitted', value: data.submittedAt ? formatAge(data.submittedAt) : '—' },
                { label: 'Last verified', value: data.lastVerifiedAt ? formatAge(data.lastVerifiedAt) : '—' },
                { label: 'Decided', value: data.decidedAt ? formatAge(data.decidedAt) : '—' },
                ...(data.retailerNote ? [{ label: 'Retailer note', value: data.retailerNote }] : []),
                ...(data.decisionReason ? [{ label: 'Last decision note', value: data.decisionReason }] : []),
              ]}
            />
            <PermissionGate action="kyc.decide">
              <div className="mt-6 flex flex-col gap-2">
                <Button
                  variant="accent"
                  loading={decide.isPending && decide.variables?.decision === 'approved'}
                  disabled={!canApprove || decide.isPending}
                  title={
                    !underReview ? 'The retailer has not submitted this for review.'
                    : !allDocsVerified ? 'Verify every required document first.'
                    : flaggedFields > 0 ? 'Unflag the details you flagged, or send it back.'
                    : undefined
                  }
                  onClick={() => decide.mutate({ decision: 'approved' })}
                >
                  {isInitial ? 'Approve and verify store' : 'Approve renewal'}
                </Button>
                <Button
                  variant="outline"
                  disabled={!canSendBack || decide.isPending}
                  title={!canSendBack ? 'Flag a detail or reject a document so the retailer knows what to fix.' : undefined}
                  onClick={() => setDialog('changes')}
                >
                  Send back for changes
                </Button>
                {isInitial && (
                  <Button
                    variant="outline"
                    className="border-danger/40 text-danger hover:bg-danger/5"
                    disabled={!underReview || decide.isPending}
                    onClick={() => setDialog('decline')}
                  >
                    Decline
                  </Button>
                )}
              </div>
            </PermissionGate>
            {!underReview && (
              <p className="mt-3 text-[11.5px] text-ink-3">
                {data.status === 'approved' || data.status === 'rejected'
                  ? 'This verification has been decided.'
                  : 'Waiting for the retailer to complete and submit.'}
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      <ReasonActionDialog
        open={dialog === 'changes'}
        title="Send back for changes?"
        description={`${flaggedFields} detail${flaggedFields === 1 ? '' : 's'} and ${rejectedDocs} document${rejectedDocs === 1 ? '' : 's'} are flagged. The retailer fixes only those and resubmits; nothing else is discarded.`}
        confirmLabel="Send back"
        placeholder="Shown to the retailer"
        loading={decide.isPending}
        onClose={() => setDialog(null)}
        onConfirm={(reason) =>
          decide.mutate({
            decision: 'changes_requested',
            reason,
            fieldReviews: Object.fromEntries(Object.entries(reviews).filter(([, r]) => r.status === 'needs_change' || r.note)),
          })
        }
      />
      <ReasonActionDialog
        open={dialog === 'decline'}
        title="Decline this verification?"
        description="This closes the verification. The retailer sees your reason and starts a fresh draft pre-filled with what they entered."
        confirmLabel="Decline"
        placeholder="Shown to the retailer"
        danger
        loading={decide.isPending}
        onClose={() => setDialog(null)}
        onConfirm={(reason) => decide.mutate({ decision: 'rejected', reason })}
      />
      <ReasonActionDialog
        open={rejectDoc !== null}
        title={`Reject ${rejectDoc?.label ?? 'document'}?`}
        description="Explain what's wrong with this document. The retailer sees this note and re-uploads just this file."
        confirmLabel="Reject document"
        placeholder="Shown to the retailer"
        danger
        loading={decideDoc.isPending}
        onClose={() => setRejectDoc(null)}
        onConfirm={(note) => rejectDoc && decideDoc.mutate({ docId: rejectDoc.docId, decision: 'rejected', note })}
      />
      <VerificationDetailsDialog
        open={dialog === 'edit'}
        fields={data.fields}
        loading={saveDetails.isPending}
        onClose={() => setDialog(null)}
        onSave={(patch) => (Object.keys(patch).length ? saveDetails.mutate(patch) : setDialog(null))}
      />
    </Page>
  );
}

function StatTile({ label, value, tone }: { label: string; value: number; tone?: 'success' | 'warning' | 'danger' | 'info' | 'neutral' }) {
  const toneCls =
    tone === 'success' ? 'border-success/30 bg-success-soft/40 text-success-strong'
    : tone === 'warning' ? 'border-warning/30 bg-warning-soft/40 text-warning'
    : tone === 'danger' ? 'border-danger/30 bg-danger/5 text-danger'
    : tone === 'info' ? 'border-line-2 bg-bg-2 text-ink'
    : 'border-line text-ink';
  return (
    <div className={`rounded-lg border px-3 py-2 ${toneCls}`}>
      <div className="kicker">{label}</div>
      <div className="mt-0.5 font-mono text-[20px] leading-none tabular-nums">{value}</div>
    </div>
  );
}
