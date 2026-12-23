import { Link } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Page } from '@/components/ui/page';

/**
 * Shown in place of a page that needs a verified store (orders, payouts, POS, reports…).
 * The server answers 403 `verification_required` for these; this saves the round trip and
 * says what to do instead of an error state.
 */
export function VerificationRequired() {
  return (
    <Page className="max-w-xl">
      <section className="rounded-lg border border-rule-strong bg-paper-2/50 p-6 sm:p-8" role="status">
        <ShieldCheck className="mb-3 size-6 text-ink-3" />
        <h2 className="text-[20px] font-semibold leading-tight text-ink">Verify your store to use this</h2>
        <p className="mt-2 text-[14px] leading-relaxed text-ink-2">
          Orders, payouts, invoices and reports switch on once your business details and documents are
          approved. You can keep building your catalogue in the meantime.
        </p>
        <Button asChild variant="ink" caps size="sm" className="mt-6">
          <Link to="/retailer/verification">Verify store</Link>
        </Button>
      </section>
    </Page>
  );
}
