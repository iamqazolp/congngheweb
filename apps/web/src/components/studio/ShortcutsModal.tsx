import { Keyboard } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { useI18n } from '@/context/I18nContext';

interface ShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

const GROUPS = [
  {
    title: 'Global',
    rows: [
      { keys: ['Cmd/Ctrl', 'K'], desc: 'Open Command Palette' },
      { keys: ['?'], desc: 'Open Keyboard Shortcuts' },
      { keys: ['Esc'], desc: 'Close modal or deselect' },
    ],
  },
  {
    title: 'Document Editor',
    rows: [
      { keys: ['Cmd/Ctrl', 'B / I / U'], desc: 'Bold, Italic, Underline' },
      { keys: ['Cmd/Ctrl', 'Z'], desc: 'Undo last edit' },
      { keys: ['Cmd/Ctrl', 'Shift', 'Z'], desc: 'Redo edit' },
      { keys: ['Paste / Drop'], desc: 'Insert image into document' },
    ],
  },
  {
    title: 'Whiteboard',
    rows: [
      { keys: ['V'], desc: 'Select tool' },
      { keys: ['P'], desc: 'Freehand Pen' },
      { keys: ['E'], desc: 'Eraser (click or drag across items)' },
      { keys: ['R / O / D'], desc: 'Rectangle, Ellipse, Diamond' },
      { keys: ['L / A'], desc: 'Line, Arrow' },
      { keys: ['T / S'], desc: 'Text box, Sticky note' },
      { keys: ['H'], desc: 'Hand pan tool (or Space + drag)' },
      { keys: ['Double-click'], desc: 'Edit text inside box, sticky, or shape' },
      { keys: ['Delete / Backspace'], desc: 'Remove selected element' },
    ],
  },
];

export function ShortcutsModal({ open, onClose }: ShortcutsModalProps) {
  const { t } = useI18n();
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('shortcuts.title')}
      description="Speed up navigation and editing across CollabStudio."
      size="lg"
    >
      <div className="space-y-5">
        {GROUPS.map((group, index) => (
          <div
            key={group.title}
            className={index > 0 ? 'border-t border-border pt-4' : ''}
          >
            <div className="mb-2 flex items-center gap-2 text-[13px] font-semibold text-ink">
              <Keyboard className="h-3.5 w-3.5 text-brand" />
              <span>{group.title}</span>
            </div>
            <div className="divide-y divide-border/70">
              {group.rows.map((row) => (
                <div
                  key={row.desc}
                  className="flex items-center justify-between gap-4 py-1.5 text-[13px]"
                >
                  <span className="text-ink-secondary">{row.desc}</span>
                  <div className="flex shrink-0 items-center gap-1">
                    {row.keys.map((k) => (
                      <kbd
                        key={k}
                        className="rounded border border-border bg-canvas-subtle px-1.5 py-0.5 font-mono text-[11px] text-ink"
                      >
                        {k}
                      </kbd>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </Modal>
  );
}
