import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { VerificationField } from '@/lib/verification';

type Address = { line: string; pincode: string; stateCode: string; lat: string; lng: string };
type Bank = { accountHolder: string; accountNumber: string; ifsc: string };
type Form = Record<string, string> & { address?: never; bank?: never };

const SCALARS = ['registered_name', 'owner_name', 'email', 'gstin', 'pan'] as const;

const asText = (v: unknown) => (v == null ? '' : String(v));
function toAddress(v: unknown): Address {
  const a = (v ?? {}) as Record<string, unknown>;
  return { line: asText(a.line), pincode: asText(a.pincode), stateCode: asText(a.stateCode), lat: asText(a.lat), lng: asText(a.lng) };
}
function toBank(v: unknown): Bank {
  const b = (v ?? {}) as Record<string, unknown>;
  return { accountHolder: asText(b.accountHolder), accountNumber: asText(b.accountNumber), ifsc: asText(b.ifsc) };
}

/**
 * Admin fills in or corrects the verification details on the retailer's behalf. Only the
 * fields the admin actually changed are sent; the server validates them with the same rules
 * the retailer's own form uses and records who edited what.
 */
export function VerificationDetailsDialog({
  open,
  fields,
  loading,
  onClose,
  onSave,
}: {
  open: boolean;
  fields: VerificationField[];
  loading?: boolean;
  onClose: () => void;
  onSave: (patch: Record<string, unknown>) => void;
}) {
  const [scalars, setScalars] = useState<Form>({});
  const [address, setAddress] = useState<Address>(toAddress(null));
  const [bank, setBank] = useState<Bank>(toBank(null));
  const current = (key: string) => fields.find((f) => f.key === key)?.value;

  useEffect(() => {
    if (!open) return;
    setScalars(Object.fromEntries(SCALARS.map((k) => [k, asText(current(k))])) as Form);
    setAddress(toAddress(current('address')));
    setBank(toBank(current('bank')));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function submit() {
    const patch: Record<string, unknown> = {};
    for (const k of SCALARS) {
      const next = (scalars[k] ?? '').trim();
      if (next && next !== asText(current(k))) patch[k] = next;
    }
    const a = address;
    if (JSON.stringify(a) !== JSON.stringify(toAddress(current('address'))) && a.line) {
      patch.address = { line: a.line, pincode: a.pincode, stateCode: a.stateCode, lat: Number(a.lat), lng: Number(a.lng) };
    }
    if (JSON.stringify(bank) !== JSON.stringify(toBank(current('bank'))) && bank.accountNumber) {
      patch.bank = { ...bank };
    }
    onSave(patch);
  }

  const labelOf = (key: string) => fields.find((f) => f.key === key)?.label ?? key;
  const text = (key: (typeof SCALARS)[number]) => (
    <div key={key}>
      <Label>{labelOf(key)}</Label>
      <Input value={scalars[key] ?? ''} onChange={(e) => setScalars((s) => ({ ...s, [key]: e.target.value }) as Form)} />
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Edit details on the retailer's behalf</DialogTitle>
          <DialogDescription>
            Changes are validated like the retailer's own form and recorded in the audit log.
            Leave a field as it is to keep it.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          {SCALARS.map(text)}
          <div className="sm:col-span-2">
            <Label>{labelOf('address')}</Label>
            <Input placeholder="Address line" value={address.line} onChange={(e) => setAddress({ ...address, line: e.target.value })} />
            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Input mono placeholder="Pincode" value={address.pincode} onChange={(e) => setAddress({ ...address, pincode: e.target.value })} />
              <Input mono placeholder="State code (27)" value={address.stateCode} onChange={(e) => setAddress({ ...address, stateCode: e.target.value })} />
              <Input mono placeholder="Latitude" value={address.lat} onChange={(e) => setAddress({ ...address, lat: e.target.value })} />
              <Input mono placeholder="Longitude" value={address.lng} onChange={(e) => setAddress({ ...address, lng: e.target.value })} />
            </div>
          </div>
          <div className="sm:col-span-2">
            <Label>{labelOf('bank')}</Label>
            <div className="grid gap-2 sm:grid-cols-3">
              <Input placeholder="Account holder" value={bank.accountHolder} onChange={(e) => setBank({ ...bank, accountHolder: e.target.value })} />
              <Input mono placeholder="Account number" value={bank.accountNumber} onChange={(e) => setBank({ ...bank, accountNumber: e.target.value })} />
              <Input mono placeholder="IFSC" value={bank.ifsc} onChange={(e) => setBank({ ...bank, ifsc: e.target.value })} />
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="ink" loading={loading ?? false} onClick={submit}>Save details</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
