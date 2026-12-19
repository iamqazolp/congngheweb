import { FileText, PenTool, Presentation } from 'lucide-react';
import type { DocumentType, Role } from '@collabstudio/shared';
import { Badge, type BadgeVariant } from '@/components/ui/Badge';
import { cn } from '@/lib/utils';

export const DOC_TYPE_META: Record<
  DocumentType,
  {
    label: string;
    shortLabel: string;
    badgeVariant: BadgeVariant;
    colorClass: string;
    bgSoftClass: string;
    Icon: typeof FileText;
  }
> = {
  doc: {
    label: 'Document',
    shortLabel: 'Doc',
    badgeVariant: 'doc',
    colorClass: 'text-doc',
    bgSoftClass: 'bg-doc-soft',
    Icon: FileText,
  },
  pptx: {
    label: 'Presentation',
    shortLabel: 'PPTX',
    badgeVariant: 'pptx',
    colorClass: 'text-pptx',
    bgSoftClass: 'bg-pptx-soft',
    Icon: Presentation,
  },
  whiteboard: {
    label: 'Whiteboard',
    shortLabel: 'Board',
    badgeVariant: 'whiteboard',
    colorClass: 'text-whiteboard',
    bgSoftClass: 'bg-whiteboard-soft',
    Icon: PenTool,
  },
};

export const ROLE_LABELS: Record<Role, string> = {
  owner: 'Owner',
  editor: 'Editor',
  commenter: 'Commenter',
  viewer: 'Viewer',
};

export function DocTypeBadge({
  type,
  compact = false,
  className,
}: {
  type: DocumentType;
  compact?: boolean;
  className?: string;
}) {
  const meta = DOC_TYPE_META[type];
  const Icon = meta.Icon;
  return (
    <Badge
      variant={meta.badgeVariant}
      icon={<Icon className="h-3 w-3" strokeWidth={1.75} />}
      className={className}
    >
      {compact ? meta.shortLabel : meta.label}
    </Badge>
  );
}

export function DocTypeIcon({
  type,
  className,
  boxClassName,
}: {
  type: DocumentType;
  className?: string;
  boxClassName?: string;
}) {
  const meta = DOC_TYPE_META[type];
  const Icon = meta.Icon;
  return (
    <span
      className={cn(
        'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md',
        meta.bgSoftClass,
        meta.colorClass,
        boxClassName,
      )}
    >
      <Icon className={cn('h-4 w-4', className)} strokeWidth={1.75} />
    </span>
  );
}

export function RoleBadge({ role, className }: { role: Role; className?: string }) {
  const variant: BadgeVariant =
    role === 'owner'
      ? 'brand'
      : role === 'editor'
        ? 'success'
        : role === 'commenter'
          ? 'warning'
          : 'neutral';
  return (
    <Badge variant={variant} className={className}>
      {ROLE_LABELS[role]}
    </Badge>
  );
}
