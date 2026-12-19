import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/utils';

export type BadgeVariant =
  | 'neutral'
  | 'brand'
  | 'doc'
  | 'pptx'
  | 'whiteboard'
  | 'success'
  | 'warning'
  | 'danger';

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
  icon?: ReactNode;
}

const variantClasses: Record<BadgeVariant, string> = {
  neutral: 'bg-muted text-ink-secondary border-border',
  brand: 'bg-brand-soft text-brand border-brand/20',
  doc: 'bg-doc-soft text-doc border-doc/20',
  pptx: 'bg-pptx-soft text-pptx border-pptx/20',
  whiteboard: 'bg-whiteboard-soft text-whiteboard border-whiteboard/20',
  success: 'bg-success-soft text-success border-success/20',
  warning: 'bg-warning-soft text-warning border-warning/20',
  danger: 'bg-danger-soft text-danger border-danger/20',
};

export function Badge({
  className,
  variant = 'neutral',
  icon,
  children,
  ...props
}: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold leading-tight tracking-[0.02em]',
        variantClasses[variant],
        className,
      )}
      {...props}
    >
      {icon && <span className="flex shrink-0 items-center">{icon}</span>}
      {children}
    </span>
  );
}
