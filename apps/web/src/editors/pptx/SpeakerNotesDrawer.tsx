import { ChevronDown, ChevronUp, StickyNote } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface SpeakerNotesDrawerProps {
  notes: string;
  open: boolean;
  editable: boolean;
  onToggle: () => void;
  onChange: (value: string) => void;
}

export function SpeakerNotesDrawer({
  notes,
  open,
  editable,
  onToggle,
  onChange,
}: SpeakerNotesDrawerProps) {
  const wordCount = notes.trim().length === 0 ? 0 : notes.trim().split(/\s+/).length;

  return (
    <div className="shrink-0 border-t border-border bg-surface">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex h-8 w-full cursor-pointer items-center justify-between px-4 text-left transition-colors hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand"
      >
        <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-ink-secondary">
          <StickyNote className="h-3.5 w-3.5 text-ink-tertiary" />
          Speaker Notes
          {wordCount > 0 && (
            <span className="ml-1 font-mono text-[11px] text-ink-tertiary tabular-nums">
              {wordCount} {wordCount === 1 ? 'word' : 'words'}
            </span>
          )}
        </span>
        <span className="text-ink-tertiary">
          {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
        </span>
      </button>

      {open && (
        <div className={cn('border-t border-border px-4 py-2')}>
          <textarea
            value={notes}
            readOnly={!editable}
            onChange={(e) => onChange(e.target.value)}
            placeholder={
              editable
                ? 'Add speaker notes for this slide — synced live with collaborators…'
                : 'No speaker notes for this slide.'
            }
            aria-label="Speaker notes"
            rows={3}
            className="w-full resize-none bg-transparent text-[13px] leading-relaxed text-ink placeholder:text-ink-tertiary focus:outline-none"
          />
        </div>
      )}
    </div>
  );
}
