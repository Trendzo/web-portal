import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

/**
 * Second-admin approval id for money actions. Above the configured threshold the action only
 * goes through with an approval another admin granted for exactly this action; below it the
 * acting admin's stated reason is enough, so the field is optional.
 */
export function ApprovalIdField({
  id,
  value,
  onChange,
  required = false,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  required?: boolean;
}) {
  return (
    <div>
      <Label htmlFor={id} required={required}>
        Approval id {required ? '' : '(needed when a second admin must approve)'}
      </Label>
      <Input id={id} value={value} onChange={(e) => onChange(e.target.value)} placeholder="mapr_…" />
    </div>
  );
}

/** `{ approvalId }` only when one was given, so the request body stays minimal. */
export const approvalBody = (approvalId: string) => (approvalId.trim() ? { approvalId: approvalId.trim() } : {});
