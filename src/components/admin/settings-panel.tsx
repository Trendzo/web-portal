import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api, ApiError } from '@/lib/api';
import { SectionHeading } from '@/components/ui/page';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Segmented } from '@/components/ui/segmented';
import { Skeleton } from '@/components/ui/skeleton';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

type Option = { value: string; label: string };
type Setting = {
  key: string;
  group: string;
  section: string;
  label: string;
  help: string | null;
  input: 'toggle' | 'int' | 'bp' | 'paise' | 'enum' | 'multi';
  options: Option[] | null;
  min: number | null;
  max: number | null;
  default: unknown;
  value: unknown;
};
type SettingsData = {
  settings: Setting[];
  stats: {
    activeGuests: number;
    guestDrafts: number;
    unverifiedStores: number;
    awaitingReview: number;
    claimedViaLogin: number;
    today: { mockupRuns: { used: number; budget: number }; chatTurns: { used: number; budget: number } };
  };
};

const QK = ['admin', 'platform', 'settings'];
const GROUPS: Array<{ value: string; label: string; blurb: string }> = [
  { value: 'signup', label: 'Signup & trial', blurb: 'Who can try the app and sign up, and what a guest or an unverified store may use before it is verified.' },
  { value: 'verification', label: 'Verification', blurb: 'What a store must provide to get verified, and how its documents are renewed.' },
  { value: 'store_defaults', label: 'Store defaults', blurb: 'Applied to every new store at creation. A per-retailer override stays possible afterwards.' },
  { value: 'accounts', label: 'Accounts', blurb: 'Team and device-session rules for retailer accounts.' },
];
const UNIT: Partial<Record<Setting['input'], string>> = { bp: 'basis points (100 = 1%)', paise: 'paise (100 = ₹1)' };

/**
 * Every retailer-account / store setting, rendered from the backend's registry: a new setting
 * appears here the moment it is declared there, with its own validation and bounds.
 * Edits are collected and saved together; only changed keys are sent.
 */
export function RetailerSettingsPanel() {
  const qc = useQueryClient();
  const [group, setGroup] = useState(GROUPS[0]!.value);
  const [draft, setDraft] = useState<Record<string, unknown>>({});
  const { data, isLoading } = useQuery({
    queryKey: QK,
    queryFn: () => api<SettingsData>('/admin/platform/settings'),
  });

  const save = useMutation({
    mutationFn: (patch: Record<string, unknown>) =>
      api<SettingsData>('/admin/platform/settings', { method: 'PATCH', body: patch }),
    onSuccess: (res) => {
      qc.setQueryData(QK, res);
      setDraft({});
      toast.success('Settings saved');
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Failed to save'),
  });

  const sections = useMemo(() => {
    const bySection = new Map<string, Setting[]>();
    for (const s of data?.settings ?? []) {
      if (s.group !== group) continue;
      bySection.set(s.section, [...(bySection.get(s.section) ?? []), s]);
    }
    return [...bySection.entries()];
  }, [data, group]);

  const dirty = Object.keys(draft).length;
  const valueOf = (s: Setting) => (s.key in draft ? draft[s.key] : s.value);
  const set = (s: Setting, v: unknown) =>
    setDraft((d) => {
      const next = { ...d };
      if (JSON.stringify(v) === JSON.stringify(s.value)) delete next[s.key];
      else next[s.key] = v;
      return next;
    });
  const blurb = GROUPS.find((g) => g.value === group)?.blurb;

  return (
    <div>
      <Segmented value={group} onChange={setGroup} size="md" options={GROUPS.map((g) => ({ value: g.value, label: g.label }))} />
      <p className="mb-6 mt-3 max-w-2xl text-[13px] leading-relaxed text-ink-3">{blurb}</p>

      {isLoading || !data ? (
        <Skeleton className="h-96" />
      ) : (
        <div className="grid gap-12 lg:grid-cols-12">
          <div className="space-y-9 lg:col-span-8">
            {sections.map(([section, items]) => (
              <section key={section} className="space-y-5">
                <SectionHeading title={section} />
                <div className="grid gap-5 sm:grid-cols-2">
                  {items.map((s) => (
                    <SettingField
                      key={s.key}
                      setting={s}
                      value={valueOf(s)}
                      changed={s.key in draft}
                      onChange={(v) => set(s, v)}
                    />
                  ))}
                </div>
              </section>
            ))}
            <div className="flex items-center justify-end gap-3 border-t border-rule pt-6">
              {dirty > 0 && (
                <Button variant="ghost" onClick={() => setDraft({})}>
                  Discard
                </Button>
              )}
              <Button variant="ink" caps loading={save.isPending} disabled={dirty === 0} onClick={() => save.mutate(draft)}>
                {dirty > 0 ? `Save ${dirty} change${dirty === 1 ? '' : 's'}` : 'Save changes'}
              </Button>
            </div>
          </div>

          <aside className="space-y-5 lg:col-span-4">
            <Card>
              <CardHeader><CardTitle>Right now</CardTitle></CardHeader>
              <CardContent className="space-y-3 text-[13.5px]">
                <Stat label="Active guests (7 days)" value={data.stats.activeGuests} />
                <Stat label="Guest draft products" value={data.stats.guestDrafts} />
                <Stat label="Signed up, not verified" value={data.stats.unverifiedStores} />
                <Stat label="Verifications awaiting review" value={data.stats.awaitingReview} />
                <Stat label="Guests moved on login" value={data.stats.claimedViaLogin} />
                <Stat label="Mockups today" value={`${data.stats.today.mockupRuns.used} / ${data.stats.today.mockupRuns.budget}`} />
                <Stat label="Chat turns today" value={`${data.stats.today.chatTurns.used} / ${data.stats.today.chatTurns.budget}`} />
              </CardContent>
            </Card>
          </aside>
        </div>
      )}
    </div>
  );
}

function SettingField({
  setting: s,
  value,
  changed,
  onChange,
}: {
  setting: Setting;
  value: unknown;
  changed: boolean;
  onChange: (v: unknown) => void;
}) {
  const hint = [s.help, UNIT[s.input]].filter(Boolean).join(' · ') || undefined;
  const wide = s.input === 'multi';
  return (
    <div className={wide ? 'sm:col-span-2' : undefined}>
      {s.input === 'toggle' ? (
        <label className="flex items-start gap-3 text-[14px] text-ink">
          <input
            type="checkbox"
            checked={value === true}
            onChange={(e) => onChange(e.target.checked)}
            className="mt-0.5 size-4"
          />
          <span>
            {s.label}
            {changed && <ChangedDot />}
            {hint && <span className="mt-0.5 block text-[12px] text-ink-3">{hint}</span>}
          </span>
        </label>
      ) : (
        <>
          <Label {...(hint ? { hint } : {})}>
            {s.label}
            {changed && <ChangedDot />}
          </Label>
          {(s.input === 'int' || s.input === 'bp' || s.input === 'paise') && (
            <Input
              mono
              type="number"
              {...(s.min != null ? { min: s.min } : {})}
              {...(s.max != null ? { max: s.max } : {})}
              value={typeof value === 'number' ? value : ''}
              onChange={(e) => e.target.value !== '' && onChange(Number(e.target.value))}
            />
          )}
          {s.input === 'enum' && (
            <Select value={String(value)} onValueChange={onChange}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {(s.options ?? []).map((o) => (
                  <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {s.input === 'multi' && (
            <div className="mt-1 flex flex-wrap gap-x-5 gap-y-2">
              {(s.options ?? []).map((o) => {
                const list = Array.isArray(value) ? (value as string[]) : [];
                const on = list.includes(o.value);
                return (
                  <label key={o.value} className="flex items-center gap-2 text-[13.5px] text-ink">
                    <input
                      type="checkbox"
                      checked={on}
                      className="size-4"
                      onChange={() => onChange(on ? list.filter((v) => v !== o.value) : [...list, o.value])}
                    />
                    {o.label}
                  </label>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}

const ChangedDot = () => <span className="ml-1.5 inline-block size-1.5 rounded-full bg-accent align-middle" title="Unsaved change" />;

function Stat({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-ink-3">{label}</span>
      <span className="font-mono text-ink">{value}</span>
    </div>
  );
}
