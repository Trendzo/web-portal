/** Input tax credit: the portal's GSTR-2B set against what the store has entered, and the 3B figures. */
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api, ApiError, BASE } from '@/lib/api';
import { getToken } from '@/lib/auth';
import { errorText, type BillDetail } from '@/lib/finance';
import { istToday } from '@/lib/ist';
import { formatPaise } from '@/lib/status';
import { usePermission } from '@/lib/use-permission';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Empty } from '@/components/ui/empty';
import { Input } from '@/components/ui/input';
import { Page, PageHeader } from '@/components/ui/page';
import { Skeleton } from '@/components/ui/skeleton';
import { Choice } from './purchases/fields';

type Heads = { taxablePaise: number; igstPaise: number; cgstPaise: number; sgstPaise: number; cessPaise: number };
type Bucket = 'matched' | 'partial' | 'missing_in_books' | 'missing_in_portal';
type Claim = 'portal' | 'books' | 'ineligible' | 'deferred';
type Kind = 'purchase_bill' | 'purchase_return' | 'commission_invoice' | 'commission_note';
type Row = {
  bucket: Bucket;
  line: (Heads & { key: string; ctin: string; tradeName: string; docNo: string; docDate: string; docType: string; period: string; itcAvailable: boolean; reason: string; reverseCharge: boolean }) | null;
  doc: (Heads & { kind: Kind; id: string; docNo: string; docDate: string; supplierName: string; ctin: string }) | null;
  differences: Partial<Record<keyof Heads, number>> & { date?: true };
  suggestion: { kind: Kind; id: string; docNo: string; why: 'number' | 'gstin' } | null;
  claim: Claim | null;
  note: string | null;
  linked: boolean;
  claimBy: string;
};
type TaxHeads = Omit<Heads, 'taxablePaise'>;
type View = {
  imports: { id: string; source: string; createdAt: string; documents: number; skipped: Record<string, number> }[];
  rows: Row[];
  carried: Row[];
  claims: Record<string, Heads>;
  filed: { at: string } | null;
  nextToFile: string | null;
  worksheet: {
    outwardTaxable: Heads;
    outwardNilRatedPaise: number;
    inwardReverseCharge: Heads;
    itcReverseCharge: Heads;
    itcAllOther: Heads;
    itcDeferred: Heads;
    itcIneligible: Heads;
    itcPending: Heads;
    openingCredit?: TaxHeads;
    creditCarriedForward: TaxHeads;
    cashPayable: TaxHeads;
  };
  cashLedgerCredits: { tcsPaise: number; tdsPaise: number };
};

const BUCKETS: [Bucket, string][] = [
  ['partial', 'Figures differ'],
  ['missing_in_books', 'On the portal, not entered by you'],
  ['missing_in_portal', 'Entered by you, not on the portal'],
  ['matched', 'Matched'],
];
const tax = (h: TaxHeads) => h.igstPaise + h.cgstPaise + h.sgstPaise + h.cessPaise;
const rupee = (p: number) => formatPaise(p);

/** What to send the supplier, with the exact figures on each side. */
function message(row: Row): string {
  const side = (h: Heads) => `taxable ${rupee(h.taxablePaise)}, tax ${rupee(tax(h))}`;
  if (row.line && row.doc) return `Invoice ${row.line.docNo} of ${row.line.docDate}: GSTR-2B shows ${side(row.line)}; our books show ${side(row.doc)} (dated ${row.doc.docDate}). Please check and amend your GSTR-1.`;
  if (row.doc) return `Invoice ${row.doc.docNo} of ${row.doc.docDate} (${side(row.doc)}) is not in our GSTR-2B. Please report it in your GSTR-1.`;
  return `GSTR-2B lists your invoice ${row.line!.docNo} of ${row.line!.docDate} (${side(row.line!)}) which we have no record of. Please send us a copy.`;
}

function RowCard({ row, books, claimed, onSave, onDraft, canManage }: {
  row: Row;
  /** Credit this month's return takes for the line. */
  claimed: Heads | undefined;
  books: Row[];
  canManage: boolean;
  onSave: (body: { lineKey: string; link: { kind: Kind; id: string } | null; claim: Claim | null; note: string | null }) => void;
  onDraft: (lineKey: string) => void;
}) {
  const { line, doc } = row;
  const [note, setNote] = useState(row.note ?? '');
  // Saving replaces the whole decision, so what is not being changed is sent back as it is.
  const save = (over: Partial<{ link: { kind: Kind; id: string } | null; claim: Claim | null; note: string | null }>) =>
    onSave({
      lineKey: line!.key,
      // Only the retailer's own pairing is stored; an automatic match is worked out each time.
      link: row.linked && doc ? { kind: doc.kind, id: doc.id } : null,
      claim: row.claim,
      note: note.trim() || null,
      ...over,
    });
  const main = line ?? doc!;
  return (
    <Card>
      <CardContent className="space-y-2 p-4 text-[13px]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="min-w-0 truncate text-ink">
            {line ? line.tradeName || line.ctin : doc!.supplierName} · {main.docNo} · {main.docDate}
            {line && line.period && line.docType !== 'invoice' && ` · ${line.docType.replace('_', ' ')}`}
          </span>
          <span className="tabular-nums">{rupee(main.taxablePaise)} + {rupee(tax(main))} tax</span>
        </div>
        {line && doc && row.bucket === 'partial' && (
          <div className="text-ink-3">
            Yours: {rupee(doc.taxablePaise)} + {rupee(tax(doc))} tax, dated {doc.docDate}.
          </div>
        )}
        {line && !line.itcAvailable && <div className="text-danger">The portal says credit is not available {line.reason && `(${line.reason})`}.</div>}
        {line?.reverseCharge && <div className="text-ink-3">Reverse charge: taken from your own bill.</div>}
        <div className="text-[12px] text-ink-3">Claim by {row.claimBy}. Accept or reject on the portal's Invoice Management System too.</div>
        {claimed && <div className="text-ink-3">In this month's return: {rupee(tax(claimed))} of credit{tax(claimed) < 0 ? ' taken back' : ''}.</div>}
        {canManage && line && (
          <div className="flex flex-wrap items-center gap-2">
            <Choice className="w-60" value={row.claim ?? ''} onChange={(e) => save({ claim: (e.target.value || null) as Claim | null })} aria-label="Credit">
              <option value="">{line.docType === 'credit_note' ? 'Take back in full' : row.bucket === 'matched' ? 'Claim (matched)' : 'Not decided'}</option>
              <option value="portal">Claim the portal's figure</option>
              {doc && <option value="books">{line.docType === 'credit_note' ? 'Take back only my figure' : "Claim my figure (not above the portal's)"}</option>}
              <option value="deferred">Claim later</option>
              <option value="ineligible">Not claimable</option>
            </Choice>
            <Input className="w-52" value={note} placeholder="Note" onChange={(e) => setNote(e.target.value)} onBlur={() => note.trim() !== (row.note ?? '') && save({ note: note.trim() || null })} />
            {!doc && (
              <Choice className="w-56" value="" onChange={(e) => {
                const [kind, id] = e.target.value.split(':') as [Kind, string];
                if (id) save({ link: { kind, id } });
              }} aria-label="Link to my entry">
                <option value="">Link to my entry…</option>
                {books.map((b) => <option key={b.doc!.id} value={`${b.doc!.kind}:${b.doc!.id}`}>{b.doc!.supplierName} {b.doc!.docNo} {b.doc!.docDate}</option>)}
              </Choice>
            )}
            {row.linked && <Button variant="outline" size="sm" onClick={() => save({ link: null, claim: null })}>Unlink</Button>}
            {!doc && line.docType !== 'credit_note' && <Button variant="outline" size="sm" onClick={() => onDraft(line.key)}>Create draft bill</Button>}
          </div>
        )}
        {row.suggestion && (
          <div className="flex flex-wrap items-center gap-2 text-ink-3">
            Looks like your {row.suggestion.docNo} ({row.suggestion.why === 'number' ? 'number differs by a character' : 'GSTIN differs'}).
            {canManage && <Button variant="outline" size="sm" onClick={() => save({ link: { kind: row.suggestion!.kind, id: row.suggestion!.id } })}>Link them</Button>}
          </div>
        )}
        {row.bucket !== 'matched' && (
          <button type="button" className="text-[12px] underline" onClick={() => void navigator.clipboard.writeText(message(row)).then(() => toast.success('Message copied'))}>
            Copy a message for the supplier
          </button>
        )}
      </CardContent>
    </Card>
  );
}

function Worksheet({ data }: { data: View }) {
  const w = data.worksheet;
  const rows: [string, TaxHeads, number?][] = [
    ['3.1(a) Outward taxable supplies', w.outwardTaxable, w.outwardTaxable.taxablePaise],
    ['3.1(d) Inward supplies under reverse charge', w.inwardReverseCharge, w.inwardReverseCharge.taxablePaise],
    ['4(A)(3) Credit: reverse charge', w.itcReverseCharge],
    ['4(A)(5) Credit: all other', w.itcAllOther],
    ['4(D) Not claimable', w.itcIneligible],
    ['Credit brought forward', w.openingCredit ?? { igstPaise: 0, cgstPaise: 0, sgstPaise: 0, cessPaise: 0 }],
    ['Put off to later', w.itcDeferred],
    ['Waiting on a decision', w.itcPending],
    ['Credit carried forward', w.creditCarriedForward],
    ['Tax to pay in cash', w.cashPayable],
  ];
  return (
    <Card>
      <CardContent className="overflow-x-auto p-4">
        <h2 className="text-[14px] font-semibold text-ink">GSTR-3B worksheet</h2>
        <p className="mb-2 text-[12px] text-ink-3">Prepared for review, not filed. Check it with your accountant. Credit already sitting in your GST ledger from before your first upload is not included.</p>
        <table className="w-full text-[13px]">
          <thead><tr className="text-left text-ink-3"><th /><th className="text-right font-medium">Taxable</th><th className="text-right font-medium">IGST</th><th className="text-right font-medium">CGST</th><th className="text-right font-medium">SGST</th><th className="text-right font-medium">Cess</th></tr></thead>
          <tbody className="tabular-nums">
            {rows.map(([label, h, taxable]) => (
              <tr key={label} className="border-t border-line">
                <td className="py-1.5">{label}</td>
                <td className="text-right">{taxable === undefined ? '' : rupee(taxable)}</td>
                <td className="text-right">{rupee(h.igstPaise)}</td><td className="text-right">{rupee(h.cgstPaise)}</td>
                <td className="text-right">{rupee(h.sgstPaise)}</td><td className="text-right">{rupee(h.cessPaise)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-[12.5px] text-ink-3">
          3.1(c) Nil-rated and exempt supplies: {rupee(w.outwardNilRatedPaise)}. Credited to your cash ledger, not claimed here: TCS {rupee(data.cashLedgerCredits.tcsPaise)}, TDS {rupee(data.cashLedgerCredits.tdsPaise)}.
        </p>
      </CardContent>
    </Card>
  );
}

export default function RetailerItc() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const canManage = usePermission('purchases.manage');
  // A month's statement is generated in the following month, so last month is the usual one.
  const [period, setPeriod] = useState(() => {
    const [y, m] = istToday().split('-').map(Number);
    return m === 1 ? `${y! - 1}-12` : `${y}-${String(m! - 1).padStart(2, '0')}`;
  });
  const { data, error } = useQuery({
    queryKey: ['retailer', 'finance', 'itc', period],
    queryFn: () => api<View>(`/retailer/finance/itc?period=${period}`),
    enabled: /^\d{4}-\d{2}$/.test(period),
  });
  const refresh = () => void qc.invalidateQueries({ queryKey: ['retailer', 'finance'] });
  // An Excel statement names no GSTIN, so the retailer says whose it is.
  const [own, setOwn] = useState(false);
  const file = useMutation({
    mutationFn: (filed: boolean) => api('/retailer/finance/itc/filed', { method: 'PUT', body: { period, filed } }),
    onSuccess: refresh,
    onError: (e) => toast.error(errorText(e, 'Could not save')),
  });

  const upload = useMutation({
    mutationFn: async (file: File) => {
      const form = new FormData();
      form.append('file', file);
      const token = getToken();
      const res = await fetch(`${BASE}/retailer/finance/itc/imports?period=${period}${own ? '&own=true' : ''}`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: form,
      });
      const json = (await res.json()) as { success: true; data: { documents: number } } | { success: false; error: { code: string; message: string } };
      if (!json.success) throw new ApiError(res.status, json.error.code, json.error.message);
      return json.data;
    },
    onSuccess: (r) => {
      toast.success(`Read ${r.documents} documents`);
      refresh();
    },
    onError: (e) => toast.error(errorText(e, 'Could not read the file')),
  });
  const decide = useMutation({
    mutationFn: (body: object) => api('/retailer/finance/itc/decisions', { method: 'PUT', body }),
    onSuccess: refresh,
    onError: (e) => toast.error(errorText(e, 'Could not save')),
  });
  const draft = useMutation({
    mutationFn: (lineKey: string) => api<BillDetail>('/retailer/finance/itc/drafts', { method: 'POST', body: { lineKey } }),
    onSuccess: (bill) => {
      refresh();
      navigate(`/retailer/purchases/bills/${bill.id}`);
    },
    onError: (e) => toast.error(errorText(e, 'Could not create the draft')),
  });

  const books = data ? [...data.rows, ...data.carried].filter((r) => r.bucket === 'missing_in_portal') : [];
  const card = (row: Row) => (
    <RowCard
      key={row.line?.key ?? `${row.doc!.kind}:${row.doc!.id}`}
      row={row}
      books={books}
      claimed={row.line ? data?.claims[row.line.key] : undefined}
      canManage={canManage && !data?.filed}
      onSave={decide.mutate}
      onDraft={draft.mutate}
    />
  );
  return (
    <Page>
      <PageHeader
        kicker="Finance"
        title="Input tax credit"
        description="Upload the month's GSTR-2B from the GST portal to see what matches your books."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Input type="month" value={period} max={istToday().slice(0, 7)} onChange={(e) => setPeriod(e.target.value)} className="w-44" />
            {canManage && (
              <label className="text-[13px]">
                <span className="mr-2 text-ink-3">GSTR-2B (JSON or Excel)</span>
                <input type="file" accept=".json,.xlsx" disabled={upload.isPending || !!data?.filed} onChange={(e) => { const f = e.target.files?.[0]; if (f) upload.mutate(f); e.target.value = ''; }} />
              </label>
            )}
            {canManage && (
              <label className="flex items-center gap-1.5 text-[12.5px] text-ink-3">
                <input type="checkbox" checked={own} onChange={(e) => setOwn(e.target.checked)} />
                An Excel file I upload is for my own GSTIN
              </label>
            )}
          </div>
        }
      />
      {error ? <div className="text-[13px] text-danger">{errorText(error, 'Could not load')}</div> : !data ? <Skeleton className="h-64" /> : (
        <div className="space-y-4">
          {data.imports.length === 0 && <Empty kicker="No statement" title="Nothing uploaded for this month yet." />}
          {data.imports.some((i) => Object.keys(i.skipped).length > 0) && (
            <div className="text-[13px] text-ink-3">
              Not reconciled here, see them on the portal: {[...new Set(data.imports.flatMap((i) => Object.keys(i.skipped)))].join(', ')}.
            </div>
          )}
          {BUCKETS.map(([bucket, title]) => {
            const list = data.rows.filter((r) => r.bucket === bucket);
            return list.length > 0 && (
              <section key={bucket} className="space-y-2">
                <h2 className="text-[14px] font-semibold text-ink">{title} ({list.length})</h2>
                {list.map(card)}
              </section>
            );
          })}
          {data.carried.length > 0 && (
            <section className="space-y-2">
              <h2 className="text-[14px] font-semibold text-ink">Still waiting from earlier months ({data.carried.length})</h2>
              {data.carried.map(card)}
            </section>
          )}
          <Worksheet data={data} />
          <div className="flex flex-wrap items-center gap-3 text-[13px]">
            {data.filed ? (
              <>
                <span className="text-ink-3">Marked as filed: these figures are fixed.</span>
                {canManage && <Button variant="outline" size="sm" onClick={() => file.mutate(false)}>Reopen</Button>}
              </>
            ) : (
              <>
                <span className="text-ink-3">
                  If you filed this month's GSTR-3B with these figures, mark it here to freeze them.
                  {data.nextToFile && data.nextToFile !== period && ` Next to mark: ${data.nextToFile}.`}
                </span>
                {canManage && data.nextToFile === period && period < istToday().slice(0, 7) && <Button variant="outline" size="sm" onClick={() => file.mutate(true)}>Mark as filed</Button>}
              </>
            )}
          </div>
        </div>
      )}
    </Page>
  );
}
