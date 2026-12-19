import { cn, getInitials } from '@/lib/utils';

export interface AvatarProps {
  name: string;
  color?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
  ring?: boolean;
  title?: string;
}

const sizeClasses = {
  xs: 'h-6 w-6 text-[11px]',
  sm: 'h-7 w-7 text-[11px]',
  md: 'h-8 w-8 text-[12px]',
  lg: 'h-10 w-10 text-[14px]',
};

export function Avatar({
  name,
  color = '#1D4ED8',
  size = 'md',
  className,
  ring = false,
  title,
}: AvatarProps) {
  return (
    <span
      title={title ?? name}
      aria-label={name}
      style={{ backgroundColor: color }}
      className={cn(
        'inline-flex shrink-0 select-none items-center justify-center rounded-full font-semibold text-white',
        sizeClasses[size],
        ring && 'ring-2 ring-surface',
        className,
      )}
    >
      {getInitials(name)}
    </span>
  );
}
