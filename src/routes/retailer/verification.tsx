import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, FileText, Loader2, MapPin, Paperclip, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { api, ApiError } from '@/lib/api';
import { uploadMedia } from '@/lib/upload';
import { lookupPincode } from '@/lib/pincode';
import {
  hasValue,
  verificationDocStatusMeta,
  verificationStatusMeta,
  type VerificationAddress,
  type VerificationBank,
  type VerificationCycle,
  type VerificationDocument,
  type VerificationField,
  type VerificationState,
} from '@/lib/verification';
import { Page, PageHeader, SectionHeading } from '@/components/ui/page';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';

const MapPicker = lazy(() => import('@/components/ui/map-picker'));

export const VERIFICATION_QK = ['retailer', 'verification'] as const;
const ALLOWED_MIME = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
const MAP_CENTER_INDIA = { lat: 20.5937, lng: 78.9629 };

const errMsg = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

/** Fields that are one plain string; address and bank are composite and have their own editors. */
const TEXT_FIELD_HINTS: Record<string, { placeholder: string; upper?: boolean; mono?: boolean; type?: string }> = {
  registered_name: { placeholder: 'As on your GST certificate' },
  owner_name: { placeholder: 'Full name of the owner' },
  email: { placeholder: 'you@store.com', type: 'email' },
  gstin: { placeholder: '27AAAAA0000A1Z5', upper: true, mono: true },
  pan: { placeholder: 'ABCDE1234F', upper: true, mono: true },
};

// ─────────────────────────── field editors

/** Save one field. The server validates each submitted field on its own, so a field is saved
 *  independently of the others; the cycle in the response replaces the cached one. */
function useSaveField(onSaved: (cycle: VerificationCycle) => void) {
  return useMutation({
    mutationFn: (patch: Record<string, unknown>) =>
      api<VerificationCycle>('/retailer/verification/details', { method: 'PUT', body: patch }),
    onSuccess: (cycle) => {
      onSaved(cycle);
      toast.success('Saved');
    },
    onError: (e) => toast.error(errMsg(e, 'Could not save')),
  });
}

function FieldFrame({
  field,
  children,
  onSave,
  saving,
  canSave,
}: {
  field: VerificationField;
  children: ReactNode;
  onSave: () => void;
  saving: boolean;
  canSave: boolean;
}) {
  const flagged = field.review?.status === 'needs_change';
  return (
    <div className={`rounded-lg border p-4 ${flagged ? 'border-danger/40 bg-danger/5' : 'border-line bg-bg'}`}>
      <Label required={field.required}>{field.label}</Label>
      {flagged && (
        <p className="mb-2 flex items-start gap-1.5 text-[12.5px] text-danger">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
          <span>{field.review?.note || 'Please correct this and submit again.'}</span>
        </p>
      )}
      {children}
      {field.editable && (
        <div className="mt-3 flex justify-end">
          <Button size="sm" variant="outline" loading={saving} disabled={!canSave} onClick={onSave}>
            Save
          </Button>
        </div>
      )}
    </div>
  );
}

function TextFieldEditor({ field, onSaved }: { field: VerificationField; onSaved: (c: VerificationCycle) => void }) {
  const initial = typeof field.value === 'string' ? field.value : '';
  const [value, setValue] = useState(initial);
  useEffect(() => setValue(initial), [initial]);
  const save = useSaveField(onSaved);
  const hint = TEXT_FIELD_HINTS[field.key];
  return (
    <FieldFrame
      field={field}
      saving={save.isPending}
      canSave={value.trim() !== '' && value !== initial}
      onSave={() => save.mutate({ [field.key]: hint?.upper ? value.trim().toUpperCase() : value.trim() })}
    >
      <Input
        value={value}
        disabled={!field.editable}
        mono={hint?.mono ?? false}
        type={hint?.type ?? 'text'}
        placeholder={hint?.placeholder ?? ''}
        onChange={(e) => setValue(hint?.upper ? e.target.value.toUpperCase() : e.target.value)}
      />
    </FieldFrame>
  );
}

type AddressForm = { line: string; pincode: string; stateCode: string; lat: number | null; lng: number | null };
const EMPTY_ADDRESS: AddressForm = { line: '', pincode: '', stateCode: '', lat: null, lng: null };

function AddressEditor({ field, onSaved }: { field: VerificationField; onSaved: (c: VerificationCycle) => void }) {
  const saved = (field.value && typeof field.value === 'object' ? field.value : null) as VerificationAddress | null;
  const initial: AddressForm = saved ?? EMPTY_ADDRESS;
  const [form, setForm] = useState<AddressForm>(initial);
  const [mapOpen, setMapOpen] = useState(false);
  const [pinErr, setPinErr] = useState<string | null>(null);
  const savedKey = JSON.stringify(saved);
  useEffect(() => setForm(saved ?? EMPTY_ADDRESS), [savedKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = useSaveField(onSaved);

  // Fill the GST state from the pincode, so the retailer only has to type six digits.
  useEffect(() => {
    if (!field.editable || !/^\d{6}$/.test(form.pincode)) return;
    let cancelled = false;
    setPinErr(null);
    lookupPincode(form.pincode)
      .then((res) => {
        if (cancelled) return;
        const code = res?.stateCode;
        if (!code) return setPinErr('No location found for that PIN code.');
        setForm((f) => ({ ...f, stateCode: code }));
      })
      .catch(() => {
        if (!cancelled) setPinErr("Couldn't reach the PIN code service — try again.");
      });
    return () => {
      cancelled = true;
    };
  }, [form.pincode, field.editable]);

  const { lat, lng } = form;
  const complete =
    form.line.trim().length >= 5 && /^\d{6}$/.test(form.pincode) && /^\d{2}$/.test(form.stateCode) && lat != null && lng != null;
  const changed = JSON.stringify(form) !== JSON.stringify(initial);
  return (
    <FieldFrame
      field={field}
      saving={save.isPending}
      canSave={complete && changed}
      onSave={() => save.mutate({ address: { ...form, line: form.line.trim() } })}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Input
            value={form.line}
            disabled={!field.editable}
            placeholder="Shop no., street, area, city"
            onChange={(e) => setForm({ ...form, line: e.target.value })}
          />
        </div>
        <div>
          <Input
            mono
            inputMode="numeric"
            maxLength={6}
            value={form.pincode}
            disabled={!field.editable}
            placeholder="Pincode"
            onChange={(e) => setForm({ ...form, pincode: e.target.value.replace(/\D/g, '') })}
          />
          {pinErr && <p className="mt-1 text-[11.5px] text-danger">{pinErr}</p>}
        </div>
        <Input mono value={form.stateCode} disabled readOnly placeholder="GST state code (auto)" />
        <div className="flex items-center gap-3 sm:col-span-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!field.editable}
            iconLeft={<MapPin className="size-3.5" />}
            onClick={() => setMapOpen(true)}
          >
            {lat != null ? 'Adjust pin' : 'Pin on map'}
          </Button>
          <span className="font-mono text-[12px] text-ink-3">
            {lat != null && lng != null ? `${lat.toFixed(5)}, ${lng.toFixed(5)}` : 'No pin yet'}
          </span>
        </div>
      </div>
      <Suspense fallback={null}>
        {mapOpen && (
          <MapPicker
            open
            initial={lat != null && lng != null ? { lat, lng } : MAP_CENTER_INDIA}
            onClose={() => setMapOpen(false)}
            onConfirm={(newLat, newLng) => {
              setForm((f) => ({ ...f, lat: newLat, lng: newLng }));
              setMapOpen(false);
            }}
          />
        )}
      </Suspense>
    </FieldFrame>
  );
}

const EMPTY_BANK: VerificationBank = { accountHolder: '', accountNumber: '', ifsc: '' };

function BankEditor({ field, onSaved }: { field: VerificationField; onSaved: (c: VerificationCycle) => void }) {
  const saved = (field.value && typeof field.value === 'object' ? field.value : null) as VerificationBank | null;
  const initial = saved ?? EMPTY_BANK;
  const [form, setForm] = useState<VerificationBank>(initial);
  const savedKey = JSON.stringify(saved);
  useEffect(() => setForm(saved ?? EMPTY_BANK), [savedKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = useSaveField(onSaved);
  const complete =
    form.accountHolder.trim().length >= 2 && /^\d{6,20}$/.test(form.accountNumber) && /^[A-Z]{4}0[A-Z0-9]{6}$/.test(form.ifsc);
  return (
    <FieldFrame
      field={field}
      saving={save.isPending}
      canSave={complete && JSON.stringify(form) !== JSON.stringify(initial)}
      onSave={() => save.mutate({ bank: { ...form, accountHolder: form.accountHolder.trim() } })}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Input
            value={form.accountHolder}
            disabled={!field.editable}
            placeholder="Account holder name"
            onChange={(e) => setForm({ ...form, accountHolder: e.target.value })}
          />
        </div>
        <Input
          mono
          inputMode="numeric"
          value={form.accountNumber}
          disabled={!field.editable}
          placeholder="Account number"
          onChange={(e) => setForm({ ...form, accountNumber: e.target.value.replace(/\D/g, '') })}
        />
        <Input
          mono
          value={form.ifsc}
          disabled={!field.editable}
          placeholder="IFSC (HDFC0001234)"
          maxLength={11}
          onChange={(e) => setForm({ ...form, ifsc: e.target.value.toUpperCase() })}
        />
      </div>
    </FieldFrame>
  );
}

function FieldEditor({ field, onSaved }: { field: VerificationField; onSaved: (c: VerificationCycle) => void }) {
  if (field.key === 'address') return <AddressEditor field={field} onSaved={onSaved} />;
  if (field.key === 'bank') return <BankEditor field={field} onSaved={onSaved} />;
  return <TextFieldEditor field={field} onSaved={onSaved} />;
}

// ─────────────────────────── documents

function DocumentRow({ doc, onSaved }: { doc: VerificationDocument; onSaved: (c: VerificationCycle) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const meta = verificationDocStatusMeta(doc.status);

  async function upload(file: File) {
    if (!ALLOWED_MIME.includes(file.type)) return void toast.error('Use a PDF, JPG, PNG or WebP file.');
    setBusy(true);
    try {
      const res = await uploadMedia(file, { purpose: 'kyc-document' });
      const cycle = await api<VerificationCycle>(`/retailer/verification/documents/${doc.kind}`, {
        method: 'PUT',
        body: { url: res.url },
      });
      onSaved(cycle);
      toast.success('Document uploaded');
    } catch (e) {
      toast.error(errMsg(e, `Failed to upload ${file.name}`));
    } finally {
      setBusy(false);
    }
  }

  return (
    <li
      className={`flex items-start justify-between gap-3 rounded-lg border px-4 py-3 ${
        doc.status === 'rejected' ? 'border-danger/40 bg-danger/5' : 'border-line bg-bg'
      }`}
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[13.5px] font-medium text-ink">{doc.label}</span>
          {!doc.required && <span className="text-[11.5px] text-ink-3">optional</span>}
          <Badge tone={meta.tone} flat>
            {meta.label}
          </Badge>
          {doc.fileUrl && (
            <a
              href={doc.fileUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-[11.5px] text-ink-3 hover:text-ink hover:underline"
            >
              <FileText className="size-3" /> View file
            </a>
          )}
        </div>
        {doc.status === 'rejected' && (
          <p className="mt-1 text-[12.5px] text-danger">{doc.reviewerNote || 'Rejected — please upload a new file.'}</p>
        )}
      </div>
      {doc.editable && (
        <>
          <input
            ref={inputRef}
            type="file"
            className="hidden"
            accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void upload(file);
              e.target.value = '';
            }}
          />
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            iconLeft={busy ? <Loader2 className="size-3 animate-spin" /> : <Paperclip className="size-3" />}
            onClick={() => inputRef.current?.click()}
          >
            {busy ? 'Uploading…' : doc.fileUrl ? 'Replace' : 'Upload'}
          </Button>
        </>
      )}
    </li>
  );
}

// ─────────────────────────── page

/** What blocks a submit, in the retailer's words. Mirrors the server's completeness check. */
function missingItems(cycle: VerificationCycle): string[] {
  const missing: string[] = [];
  for (const f of cycle.fields) {
    // Saving a flagged field clears its flag, so a flag still showing means it is not fixed yet.
    const unfixed = f.review?.status === 'needs_change';
    if ((f.required && !hasValue(f.value)) || unfixed) missing.push(f.label);
  }
  for (const d of cycle.documents) {
    if ((d.required && d.status === 'missing') || d.status === 'rejected') missing.push(d.label);
  }
  return missing;
}

const isWorking = (c: VerificationCycle) =>
  c.status === 'pending' || c.status === 'changes_requested' || c.status === 'overdue';

const BANNER_TONE = {
  danger: 'border-danger/30 bg-danger/5 text-danger',
  warning: 'border-warning/30 bg-warning-soft/40 text-warning',
  info: 'border-info/30 bg-info/5 text-info',
} as const;

function Banner({ tone, title, children }: { tone: keyof typeof BANNER_TONE; title: string; children?: ReactNode }) {
  return (
    <div className={`mb-6 rounded-lg border px-4 py-3 text-[13px] ${BANNER_TONE[tone]}`}>
      <strong className="font-medium">{title}</strong>
      {children && <div className="mt-1 text-ink-2">{children}</div>}
    </div>
  );
}

/** Verify the store (initial cycle) or refresh its documents (renewal), driven entirely by
 *  `GET /retailer/verification`: the server says what is asked for and what is editable. */
export default function RetailerVerification() {
  const qc = useQueryClient();
  const [note, setNote] = useState('');
  const { data, isLoading } = useQuery({
    queryKey: VERIFICATION_QK,
    queryFn: () => api<VerificationState>('/retailer/verification'),
  });

  /** Every save returns the whole cycle: swap it in so the page never shows stale review state. */
  function setCycle(cycle: VerificationCycle) {
    qc.setQueryData<VerificationState>(VERIFICATION_QK, (s) => (s ? { ...s, cycle } : s));
    void qc.invalidateQueries({ queryKey: ['retailer', 'me'] });
  }

  const submit = useMutation({
    mutationFn: () =>
      api<VerificationCycle>('/retailer/verification/submit', {
        method: 'POST',
        body: note.trim() ? { note: note.trim() } : {},
      }),
    onSuccess: (cycle) => {
      setCycle(cycle);
      // Auto-approval verifies the store inside the same call, so re-read the whole state.
      void qc.invalidateQueries({ queryKey: VERIFICATION_QK });
      toast.success(cycle.status === 'approved' ? 'Your store is verified.' : 'Submitted for review.');
    },
    onError: (e) => toast.error(errMsg(e, 'Submission failed')),
  });

  if (isLoading || !data) {
    return (
      <Page>
        <Skeleton className="h-96" />
      </Page>
    );
  }

  const { cycle } = data;

  // Verified, nothing due.
  if (!cycle || cycle.status === 'approved') {
    return (
      <Page className="max-w-3xl">
        <PageHeader kicker="Verification" title="Your store is verified" description="Nothing to do right now." />
        <Card>
          <CardContent className="flex items-center gap-3 p-6">
            <CheckCircle2 className="size-6 text-success" />
            <div className="text-[13.5px] text-ink-2">
              Verified{data.verifiedAt ? ` on ${new Date(data.verifiedAt).toLocaleDateString()}` : ''}. We'll ask for fresh
              documents here when a periodic check is due.
            </div>
          </CardContent>
        </Card>
        <Button asChild variant="outline" className="mt-6">
          <Link to="/retailer/dashboard">Back to dashboard</Link>
        </Button>
      </Page>
    );
  }

  const renewal = cycle.kind === 'renewal';
  const meta = verificationStatusMeta(cycle.status);
  const working = isWorking(cycle);
  const missing = working ? missingItems(cycle) : [];
  // A declined initial submission opens a fresh draft pre-filled with the old answers.
  const declined =
    !renewal && cycle.status === 'pending' && data.lastDecision?.status === 'rejected' ? data.lastDecision : null;

  return (
    <Page className="max-w-3xl">
      <PageHeader
        kicker={renewal ? 'Periodic check' : 'Verification'}
        title={renewal ? 'Refresh your documents' : 'Verify your store'}
        description={
          renewal
            ? 'Upload current copies of the documents below to keep selling without interruption.'
            : 'Add your business details and documents. You can keep building products while we review — publishing and orders switch on once you are verified.'
        }
        actions={<Badge tone={meta.tone}>{meta.label}</Badge>}
      />

      {declined && (
        <Banner tone="danger" title="Your last submission was declined.">
          {declined.reason ?? 'Review your details, correct what is needed and submit again.'} Your earlier answers are
          kept below.
        </Banner>
      )}
      {cycle.status === 'changes_requested' && (
        <Banner tone="warning" title="Changes requested.">
          {cycle.decisionReason ?? 'Fix the items marked below, then submit again.'} Only the flagged items can be edited.
        </Banner>
      )}
      {cycle.status === 'submitted' && (
        <Banner tone="info" title="Under review.">
          We have your submission and will notify you as soon as it is reviewed. You can keep working on products
          meanwhile.
        </Banner>
      )}
      {cycle.status === 'overdue' && (
        <Banner tone="danger" title="Overdue.">
          Upload the documents below now to avoid your store being paused.
        </Banner>
      )}
      {renewal && cycle.dueAt && working && (
        <p className="mb-6 text-[13px] text-ink-3">
          Due {new Date(cycle.dueAt).toLocaleDateString()}
          {cycle.gracePeriodEndsAt ? ` · grace period ends ${new Date(cycle.gracePeriodEndsAt).toLocaleDateString()}` : ''}
        </p>
      )}

      {cycle.fields.length > 0 && (
        <section className="mb-8">
          <SectionHeading kicker="Business details" title="About your business" />
          <div className="space-y-3">
            {cycle.fields.map((f) => (
              <FieldEditor key={f.key} field={f} onSaved={setCycle} />
            ))}
          </div>
        </section>
      )}

      <section className="mb-8">
        <SectionHeading kicker="Documents" title="Upload your documents" hint="PDF, JPG, PNG or WebP · up to 10 MB" />
        <ul className="space-y-2">
          {cycle.documents.map((d) => (
            <DocumentRow key={d.kind} doc={d} onSaved={setCycle} />
          ))}
        </ul>
      </section>

      {working && (
        <Card>
          <CardContent className="space-y-4 p-6">
            <div>
              <Label hint="optional">Note for the reviewer</Label>
              <Input
                value={note}
                maxLength={1000}
                placeholder="Anything we should know?"
                onChange={(e) => setNote(e.target.value)}
              />
            </div>
            {missing.length > 0 && (
              <p className="text-[12.5px] text-ink-3">
                Still needed: <span className="text-ink-2">{missing.join(', ')}</span>
              </p>
            )}
            <Button
              variant="accent"
              iconLeft={<ShieldCheck className="size-4" />}
              loading={submit.isPending}
              disabled={missing.length > 0}
              onClick={() => submit.mutate()}
            >
              {cycle.status === 'changes_requested' ? 'Resubmit for review' : 'Submit for review'}
            </Button>
          </CardContent>
        </Card>
      )}
    </Page>
  );
}
