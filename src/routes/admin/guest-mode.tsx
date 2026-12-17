import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api, ApiError } from '@/lib/api';
import { SectionHeading } from '@/components/ui/page';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

type GuestConfig = {
  enabled: boolean;
  maxProducts: number;
  maxMockupRuns: number;
  maxChatTurns: number;
  maxVoiceNotes: number;
  maxUploads: number;
  mintsPerIpPerDay: number;
  dailyMockupBudget: number;
  dailyChatTurnBudget: number;
  retentionDays: number;
};

type GuestModeData = {
  config: GuestConfig;
  stats: {
    activeGuests: number;
    guestDrafts: number;
    linkedApplications: number;
    claimedViaApplication: number;
    claimedViaLogin: number;
    today: {
      mockupRuns: { used: number; budget: number };
      chatTurns: { used: number; budget: number };
    };
  };
};

const QK = ['admin', 'platform', 'guest-mode'];

/** A numeric knob: label, hint, and the config field it edits. */
const NUMBER_FIELDS: Array<{ key: keyof Omit<GuestConfig, 'enabled'>; label: string; hint: string; min: number }> = [
  { key: 'maxProducts', label: 'Free products per guest', hint: 'drafts before signup is required', min: 1 },
  { key: 'maxMockupRuns', label: 'AI mockup runs per guest', hint: 'lifetime', min: 0 },
  { key: 'maxChatTurns', label: 'AI chat turns per guest', hint: 'lifetime', min: 0 },
  { key: 'maxVoiceNotes', label: 'Voice notes per guest', hint: 'lifetime', min: 0 },
  { key: 'maxUploads', label: 'Photo uploads per guest', hint: 'lifetime', min: 0 },
  { key: 'mintsPerIpPerDay', label: 'New guests per IP per day', hint: 'blocks mass sign-ups', min: 0 },
  { key: 'dailyMockupBudget', label: 'Daily mockup budget (all guests)', hint: 'platform-wide cost cap', min: 0 },
  { key: 'dailyChatTurnBudget', label: 'Daily chat budget (all guests)', hint: 'platform-wide cost cap', min: 0 },
  { key: 'retentionDays', label: 'Keep idle guests for', hint: 'days before cleanup', min: 1 },
];

/** Retailer app "try before signup": kill switch, limits and what guest mode is costing. */
export function GuestModePanel() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: QK,
    queryFn: () => api<GuestModeData>('/admin/platform/guest-mode'),
  });

  const form = useForm<GuestConfig>();
  const { register, handleSubmit, reset, watch, setValue, formState: { isDirty } } = form;
  useEffect(() => {
    if (data) reset(data.config);
  }, [data, reset]);

  const save = useMutation({
    mutationFn: (v: GuestConfig) => api<GuestModeData>('/admin/platform/guest-mode', { method: 'PATCH', body: v }),
    onSuccess: (res) => {
      qc.setQueryData(QK, res);
      reset(res.config);
      toast.success('Guest mode updated');
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Failed to update'),
  });

  const enabled = watch('enabled');

  return (
    <div>
      <p className="mb-6 max-w-2xl text-[13px] text-ink-3 leading-relaxed">
        Lets a new retailer try the app and build draft products before signing up. Guests can never
        publish. Changes apply immediately; turning it off only stops <em>new</em> guests, existing
        ones keep their drafts.
      </p>

      {isLoading || !data ? (
        <Skeleton className="h-96" />
      ) : (
        <form
          onSubmit={handleSubmit((v) => save.mutate(v))}
          className="grid gap-12 lg:grid-cols-12"
          noValidate
        >
          <section className="lg:col-span-8 space-y-7">
            <SectionHeading title="Availability" />
            <label className="flex items-center gap-3 text-[14px] text-ink">
              <input
                type="checkbox"
                checked={!!enabled}
                onChange={(e) => setValue('enabled', e.target.checked, { shouldDirty: true })}
                className="size-4"
              />
              Guest mode is {enabled ? 'on' : 'off'}
            </label>

            <SectionHeading title="Limits" />
            <div className="grid gap-5 sm:grid-cols-2">
              {NUMBER_FIELDS.map((f) => (
                <div key={f.key}>
                  <Label hint={f.hint}>{f.label}</Label>
                  <Input mono type="number" min={f.min} {...register(f.key, { valueAsNumber: true })} />
                </div>
              ))}
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-rule pt-6">
              <Button type="submit" variant="ink" caps loading={save.isPending} disabled={!isDirty}>
                Save changes
              </Button>
            </div>
          </section>

          <aside className="lg:col-span-4 space-y-5">
            <Card>
              <CardHeader><CardTitle>Right now</CardTitle></CardHeader>
              <CardContent className="space-y-3 text-[13.5px]">
                <Stat label="Active guests (7 days)" value={data.stats.activeGuests} />
                <Stat label="Guest draft products" value={data.stats.guestDrafts} />
                <Stat label="Guests with a pending signup" value={data.stats.linkedApplications} />
                <Stat label="Moved on approval" value={data.stats.claimedViaApplication} />
                <Stat label="Moved on login" value={data.stats.claimedViaLogin} />
                <Stat
                  label="Mockups today"
                  value={`${data.stats.today.mockupRuns.used} / ${data.stats.today.mockupRuns.budget}`}
                />
                <Stat
                  label="Chat turns today"
                  value={`${data.stats.today.chatTurns.used} / ${data.stats.today.chatTurns.budget}`}
                />
              </CardContent>
            </Card>
          </aside>
        </form>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-ink-3">{label}</span>
      <span className="font-mono text-ink">{value}</span>
    </div>
  );
}
