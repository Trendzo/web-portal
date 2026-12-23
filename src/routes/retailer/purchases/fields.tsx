import type { ReactNode, SelectHTMLAttributes } from 'react';
import { cn } from '@/lib/cn';

export function Field({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={cn('block text-[12px] text-ink-3', className)}>
      {label}
      <div className="mt-1">{children}</div>
    </label>
  );
}

export function Choice({ className, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={cn('h-9 w-full rounded-md border border-line-2 bg-bg px-2.5 text-[13px] text-ink', className)} {...rest} />;
}
