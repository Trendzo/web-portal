import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { SectionHeading } from '@/components/ui/page';
import { Skeleton } from '@/components/ui/skeleton';
import { GstExportsPanel, type FilingFrequency } from '@/components/gst-exports-panel';

type Me = { store: { gstFilingFrequency: FilingFrequency } | null };

export default function RetailerGstExport() {
  const queryClient = useQueryClient();
  const me = useQuery({ queryKey: ['retailer', 'me'], queryFn: () => api<Me>('/retailer/me') });
  const frequency = me.data?.store?.gstFilingFrequency ?? 'monthly';

  async function setFrequency(next: FilingFrequency) {
    try {
      await api('/retailer/store/profile', { method: 'PATCH', body: { gstFilingFrequency: next } });
      await queryClient.invalidateQueries({ queryKey: ['retailer', 'me'] });
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : 'Could not save your filing frequency');
    }
  }

  return (
    <div>
      <SectionHeading kicker="Finance" title="CA export" />
      <label className="mb-4 block text-[12px] text-ink-3">
        You file GSTR-1
        <select
          value={frequency}
          onChange={(e) => void setFrequency(e.target.value as FilingFrequency)}
          className="mt-1 block rounded-md border border-line bg-bg px-2.5 py-1.5 text-[13px] text-ink"
        >
          <option value="monthly">Monthly</option>
          <option value="quarterly">Quarterly (QRMP)</option>
        </select>
      </label>
      {me.isLoading ? <Skeleton className="h-40" /> : <GstExportsPanel path="/retailer/reports/gst/exports" frequency={frequency} />}
    </div>
  );
}
