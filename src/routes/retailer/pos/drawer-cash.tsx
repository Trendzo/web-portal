/** Cash put into or taken out of the drawer other than by sales: the list, and the two ways to add to it. */
import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { errorText, newKey, toPaise } from '@/lib/finance';
import { istToday } from '@/lib/ist';
import { formatPaise } from '@/lib/status';
import { usePermission } from '@/lib/use-permission';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { ExpenseDialog, useRefreshBooks } from '../purchases/dialogs';
import { Choice, Field } from '../purchases/fields';

type Movement = { id: string; direction: 'in' | 'out'; amountPaise: number; reason: string; note: string | null; createdAt: string };
const REASONS = { float_top_up: 'Float top-up (in)', safe_drop: 'Safe drop (out)', other_in: 'Other, in', other_out: 'Other, out' };

function MoveDialog({ onClose }: { onClose: () => void }) {
  const refresh = useRefreshBooks();
  const [key] = useState(newKey);
  const [kind, setKind] = useState<keyof typeof REASONS>('float_top_up');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const paise = toPaise(amount);
  const other = kind === 'other_in' || kind === 'other_out';
  const save = useMutation({
    mutationFn: () =>
      api('/retailer/pos/day/movements', {
        method: 'POST',
        body: {
          clientKey: key,
          amountPaise: paise,
          direction: kind === 'float_top_up' || kind === 'other_in' ? 'in' : 'out',
          reason: other ? 'other' : kind,
          note: note.trim() || undefined,
        },
      }),
    onSuccess: () => {
      refresh();
      onClose();
    },
    onError: (e) => toast.error(errorText(e, 'Could not record the cash')),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>Cash in or out</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <Field label="What">
            <Choice value={kind} onChange={(e) => setKind(e.target.value as keyof typeof REASONS)}>
              {Object.entries(REASONS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </Choice>
          </Field>
          <Field label="Amount (₹)"><Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
          <Field label={other ? 'What for (required)' : 'Note'}><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        </div>
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose}>Cancel</Button>
          <Button variant="accent" size="sm" disabled={!paise || (other && !note.trim()) || save.isPending} onClick={() => save.mutate()}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function DrawerCash({ date, canManage, open }: { date: string; canManage: boolean; open: boolean }) {
  const canSpend = usePermission('expenses.record');
  const [dialog, setDialog] = useState<'move' | 'expense' | null>(null);
  const { data } = useQuery({
    queryKey: ['retailer', 'pos', 'movements', date],
    queryFn: () => api<Movement[]>(`/retailer/pos/day/movements?date=${date}`),
  });
  const writable = date === istToday() && open;
  return (
    <Card>
      <CardContent className="p-4 text-[13px]">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold text-ink">Cash paid in and out</h3>
          {writable && (
            <div className="flex gap-2">
              {canSpend && <Button variant="outline" size="sm" onClick={() => setDialog('expense')}>Expense</Button>}
              {canManage && <Button variant="outline" size="sm" onClick={() => setDialog('move')}>Cash in / out</Button>}
            </div>
          )}
        </div>
        {!data?.length ? <div className="text-ink-3">Nothing besides sales and refunds.</div> : data.map((m) => (
          <div key={m.id} className="flex justify-between border-t border-line py-1">
            <span>{m.reason.replaceAll('_', ' ')} <span className="text-ink-3">{m.note}</span></span>
            <span className="tabular-nums">{m.direction === 'out' ? '−' : '+'}{formatPaise(m.amountPaise)}</span>
          </div>
        ))}
        {dialog === 'move' && <MoveDialog onClose={() => setDialog(null)} />}
        {dialog === 'expense' && <ExpenseDialog onClose={() => setDialog(null)} />}
      </CardContent>
    </Card>
  );
}
