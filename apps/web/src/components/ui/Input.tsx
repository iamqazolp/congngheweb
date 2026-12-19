import { forwardRef, useId, type InputHTMLAttributes, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  hint?: string;
  error?: string;
  leftIcon?: ReactNode;
  rightSlot?: ReactNode;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ className, label, hint, error, leftIcon, rightSlot, id, ...props }, ref) => {
    const generatedId = useId();
    const inputId = id ?? generatedId;

    return (
      <div className="flex w-full flex-col gap-1.5">
        {label && (
          <label
            htmlFor={inputId}
            className="text-[13px] font-medium text-ink"
          >
            {label}
          </label>
        )}
        <div className="relative flex items-center">
          {leftIcon && (
            <span className="pointer-events-none absolute left-3 flex items-center text-ink-tertiary">
              {leftIcon}
            </span>
          )}
          <input
            ref={ref}
            id={inputId}
            aria-invalid={Boolean(error)}
            className={cn(
              'h-9 w-full rounded-sm border bg-surface px-3 text-[14px] text-ink placeholder:text-ink-tertiary',
              'transition-colors duration-150',
              'focus:border-brand focus:outline-2 focus:outline-offset-0 focus:outline-brand/20',
              'disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-60',
              error ? 'border-danger focus:border-danger focus:outline-danger/20' : 'border-border hover:border-border-strong',
              leftIcon ? 'pl-9' : undefined,
              rightSlot ? 'pr-9' : undefined,
              className,
            )}
            {...props}
          />
          {rightSlot && (
            <span className="absolute right-2 flex items-center">{rightSlot}</span>
          )}
        </div>
        {error ? (
          <p className="text-[12px] text-danger">{error}</p>
        ) : hint ? (
          <p className="text-[12px] text-ink-secondary">{hint}</p>
        ) : null}
      </div>
    );
  },
);

Input.displayName = 'Input';
