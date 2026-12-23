import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { LedgerEntry, Supplier } from '@/lib/finance';
import { formatPaise } from '@/lib/status';
import { usePermission } from '@/lib/use-permission';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Empty } from '@/components/ui/empty';
import { Page, PageHeader } from '@/components/ui/page';
import { Skeleton } from '@/components/ui/skeleton';
import { PaymentDialog } from './dialogs';
import { PaymentList, SupplierDialog } from './index';

const KIND = { opening: 'Opening balance', bill: 'Bill', return: 'Return', payment: 'Payment', refund: 'Refund received' };

export default function RetailerSupplier() {
  const { id } = useParams();
  const canManage = usePermission('purchases.manage');
  const [dialog, setDialog] = useState<'out' | 'in' | 'edit' | null>(null);
  const { data } = useQuery({
    queryKey: ['retailer', 'finance', 'ledger', id],
    queryFn: () => api<{ supplier: Supplier; entries: LedgerEntry[] }>(`/retailer/finance/suppliers/${id}/ledger`),
  });
  if (!data) return <Page><Skeleton className="h-64" /></Page>;
  const { supplier, entries } = data;
  const balance = entries.at(-1)?.balancePaise ?? 0;
  return (
    <Page>
      <PageHeader
        kicker="Supplier"
        title={supplier.name}
        description={`${supplier.gstin ?? 'Not GST registered'} · ${balance >= 0 ? `you owe ${formatPaise(balance)}` : `they hold ${formatPaise(-balance)} of yours`}`}
        actions={canManage && (
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => setDialog('edit')}>Edit</Button>
            <Button variant="outline" size="sm" onClick={() => setDialog('in')}>Refund received</Button>
            <Button variant="ink" size="sm" onClick={() => setDialog('out')}>Pay</Button>
          </div>
        )}
      />
      {!entries.length ? <Empty kicker="None" title="Nothing on this account yet." /> : (
        <Card>
          <CardContent className="overflow-x-auto p-4">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="text-left text-ink-3">
                  <th className="py-1 font-medium">Date</th><th className="font-medium">Entry</th><th className="font-medium">Number</th>
                  <th className="text-right font-medium">Amount</th><th className="text-right font-medium">Balance</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {entries.map((e, i) => (
                  <tr key={`${e.kind}-${e.refId}-${i}`} className="border-t border-line">
                    <td className="py-1.5">{e.date}</td><td>{KIND[e.kind]}</td><td>{e.number ?? ''}</td>
                    <td className="text-right">{formatPaise(e.amountPaise)}</td><td className="text-right">{formatPaise(e.balancePaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}
      <h2 className="mb-2 mt-6 text-[14px] font-semibold text-ink">Payments</h2>
      <PaymentList supplierId={supplier.id} />
      {dialog === 'edit' && <SupplierDialog supplier={supplier} onClose={() => setDialog(null)} />}
      {(dialog === 'out' || dialog === 'in') && <PaymentDialog supplier={supplier} direction={dialog} onClose={() => setDialog(null)} />}
    </Page>
  );
}
