import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Mail, MessageSquare, Phone } from 'lucide-react';
import { toast } from 'sonner';
import { api, ApiError } from '@/lib/api';
import { formatAge, type Tone } from '@/lib/status';
import { usePermission } from '@/lib/use-permission';
import { Page, PageHeader } from '@/components/ui/page';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Empty } from '@/components/ui/empty';
import { Input, Textarea } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';

type Status = 'new' | 'in_progress' | 'resolved' | 'spam';
type Kind = 'contact' | 'store_partner' | 'newsletter';

type Inquiry = {
  id: string;
  kind: Kind;
  name: string;
  email: string;
  phone: string | null;
  topic: string | null;
  message: string;
  details: Record<string, string>;
  status: Status;
  adminNote: string | null;
  createdAt: string;
};
type ListData = { items: Inquiry[]; counts: Partial<Record<Status, number>> };

const STATUS_META: Record<Status, { label: string; tone: Tone }> = {
  new: { label: 'New', tone: 'warning' },
  in_progress: { label: 'In progress', tone: 'info' },
  resolved: { label: 'Resolved', tone: 'success' },
  spam: { label: 'Spam', tone: 'neutral' },
};
const KIND_LABEL: Record<Kind, string> = { contact: 'Contact form', store_partner: 'Store partner', newsletter: 'Updates signup' };
const DETAIL_LABEL: Record<string, string> = { store: 'Store', area: 'Area', sells: 'Sells' };
const STATUSES = Object.keys(STATUS_META) as Status[];
const QK = ['admin', 'inquiries'];

/**
 * Submissions from the public site (trendzonow.com): the Contact form and the Store partners
 * application. Reached at https://wp.trendzonow.com/admin/inquiries.
 */
export default function AdminInquiries() {
  const canEdit = usePermission('disputes.decide');
  const qc = useQueryClient();
  const [status, setStatus] = useState<Status | 'all'>('all');
  const [kind, setKind] = useState<Kind | 'all'>('all');
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  const { data, isLoading } = useQuery({
    queryKey: [...QK, status, kind, q],
    queryFn: () => {
      const p = new URLSearchParams();
      if (status !== 'all') p.set('status', status);
      if (kind !== 'all') p.set('kind', kind);
      if (q) p.set('q', q);
      return api<ListData>(`/admin/inquiries?${p.toString()}`);
    },
    refetchInterval: 30_000,
  });

  const update = useMutation({
    mutationFn: (v: { id: string; status?: Status; adminNote?: string | null }) =>
      api<Inquiry>(`/admin/inquiries/${v.id}`, {
        method: 'PATCH',
        body: { ...(v.status && { status: v.status }), ...(v.adminNote !== undefined && { adminNote: v.adminNote }) },
      }),
    onSuccess: () => {
      toast.success('Saved');
      void qc.invalidateQueries({ queryKey: QK });
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not save'),
  });

  const counts = data?.counts ?? {};
  const total = STATUSES.reduce((n, s) => n + (counts[s] ?? 0), 0);

  return (
    <Page>
      <PageHeader
        kicker="Website"
        title="Website inquiries"
        description="Contact messages, store-partner applications and update sign-ups sent from trendzonow.com."
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button size="sm" variant={status === 'all' ? 'solid' : 'outline'} onClick={() => setStatus('all')}>
          All ({total})
        </Button>
        {STATUSES.map((s) => (
          <Button key={s} size="sm" variant={status === s ? 'solid' : 'outline'} onClick={() => setStatus(s)}>
            {STATUS_META[s].label} ({counts[s] ?? 0})
          </Button>
        ))}
        <span className="mx-1 hidden h-5 w-px bg-line-2 sm:block" />
        {(['all', 'contact', 'store_partner', 'newsletter'] as const).map((k) => (
          <Button key={k} size="sm" variant={kind === k ? 'solid' : 'ghost'} onClick={() => setKind(k)}>
            {k === 'all' ? 'Any form' : KIND_LABEL[k]}
          </Button>
        ))}
        <Input
          className="ml-auto w-full sm:w-64"
          placeholder="Search name, email, phone, message"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {isLoading ? (
        <Skeleton className="h-64" />
      ) : !data?.items.length ? (
        <Empty
          icon={<MessageSquare className="size-5" />}
          title="No inquiries here"
          description="New submissions from the website show up as soon as someone sends them."
        />
      ) : (
        <div className="space-y-3">
          {data.items.map((item) => (
            <InquiryCard
              key={item.id}
              item={item}
              canEdit={canEdit}
              saving={update.isPending && update.variables?.id === item.id}
              onUpdate={(patch) => update.mutate({ id: item.id, ...patch })}
            />
          ))}
        </div>
      )}
    </Page>
  );
}

function InquiryCard({
  item,
  canEdit,
  saving,
  onUpdate,
}: {
  item: Inquiry;
  canEdit: boolean;
  saving: boolean;
  onUpdate: (patch: { status?: Status; adminNote?: string | null }) => void;
}) {
  const [note, setNote] = useState(item.adminNote ?? '');
  useEffect(() => setNote(item.adminNote ?? ''), [item.adminNote]);
  const meta = STATUS_META[item.status];
  const extras = Object.entries(item.details).filter(([, v]) => v);

  return (
    <Card>
      <CardContent className="space-y-3 p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[15px] font-semibold text-ink">{item.name}</span>
              <Badge tone={meta.tone} pulse={item.status === 'new'}>
                {meta.label}
              </Badge>
              <Badge flat>{KIND_LABEL[item.kind]}</Badge>
              {item.topic && <Badge flat>{item.topic}</Badge>}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-ink-3">
              <a className="inline-flex items-center gap-1 hover:text-ink" href={`mailto:${item.email}`}>
                <Mail className="size-3.5" />
                {item.email}
              </a>
              {item.phone && (
                <a className="inline-flex items-center gap-1 hover:text-ink" href={`tel:${item.phone}`}>
                  <Phone className="size-3.5" />
                  {item.phone}
                </a>
              )}
            </div>
          </div>
          <span className="text-[12px] text-ink-3" title={new Date(item.createdAt).toLocaleString()}>
            {formatAge(item.createdAt)}
          </span>
        </div>

        {extras.length > 0 && (
          <dl className="grid grid-cols-1 gap-x-6 gap-y-1 text-[13px] sm:grid-cols-3">
            {extras.map(([k, v]) => (
              <div key={k}>
                <dt className="text-ink-3">{DETAIL_LABEL[k] ?? k}</dt>
                <dd className="text-ink">{v}</dd>
              </div>
            ))}
          </dl>
        )}

        <p className="whitespace-pre-wrap rounded-md bg-bg-2 p-3 text-[13.5px] leading-relaxed text-ink-2">
          {item.message}
        </p>

        {canEdit && (
          <div className="space-y-2">
            <Textarea
              rows={2}
              placeholder="Internal note (not shown to the sender)"
              value={note}
              maxLength={2000}
              onChange={(e) => setNote(e.target.value)}
            />
            <div className="flex flex-wrap items-center gap-2">
              {STATUSES.filter((s) => s !== item.status).map((s) => (
                <Button key={s} size="sm" variant="outline" disabled={saving} onClick={() => onUpdate({ status: s })}>
                  Mark {STATUS_META[s].label.toLowerCase()}
                </Button>
              ))}
              {note.trim() !== (item.adminNote ?? '') && (
                <Button size="sm" variant="accent" disabled={saving} onClick={() => onUpdate({ adminNote: note.trim() || null })}>
                  Save note
                </Button>
              )}
            </div>
          </div>
        )}
        {!canEdit && item.adminNote && <p className="text-[13px] text-ink-3">Note: {item.adminNote}</p>}
      </CardContent>
    </Card>
  );
}
