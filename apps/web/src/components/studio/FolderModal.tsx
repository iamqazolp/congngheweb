import { useEffect, useState, type FormEvent } from 'react';
import { Check } from 'lucide-react';
import { FOLDER_COLORS, type Folder } from '@collabstudio/shared';
import { Modal } from '@/components/ui/Modal';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { cn } from '@/lib/utils';

export interface FolderModalProps {
  open: boolean;
  onClose: () => void;
  folder?: Folder | null;
  onSubmit: (data: { name: string; color: string }) => Promise<void>;
}

export function FolderModal({ open, onClose, folder, onSubmit }: FolderModalProps) {
  const [name, setName] = useState('');
  const [color, setColor] = useState<string>(FOLDER_COLORS[0]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setName(folder?.name ?? '');
      setColor(folder?.color ?? FOLDER_COLORS[0]);
      setError(null);
    }
  }, [open, folder]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Enter a folder name.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSubmit({ name: trimmed, color });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save folder.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={folder ? 'Rename Folder' : 'New Folder'}
      description={
        folder
          ? 'Update the folder label or color accent.'
          : 'Organize documents, slide decks, and whiteboards.'
      }
      size="sm"
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button variant="primary" size="sm" loading={saving} type="submit" form="folder-form">
            {folder ? 'Save changes' : 'Create folder'}
          </Button>
        </>
      }
    >
      <form id="folder-form" onSubmit={handleSubmit} className="flex flex-col gap-5">
        <Input
          label="Folder name"
          placeholder="e.g. Product Specs"
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={error ?? undefined}
          maxLength={64}
          autoFocus
        />
        <div className="flex flex-col gap-2">
          <span className="text-[13px] font-medium text-ink">Color</span>
          <div className="flex flex-wrap items-center gap-2.5">
            {FOLDER_COLORS.map((swatch) => {
              const active = color.toLowerCase() === swatch.toLowerCase();
              return (
                <button
                  key={swatch}
                  type="button"
                  onClick={() => setColor(swatch)}
                  aria-label={`Select color ${swatch}`}
                  style={{ backgroundColor: swatch }}
                  className={cn(
                    'flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-white transition-transform',
                    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand',
                    active && 'ring-2 ring-ink ring-offset-2 ring-offset-surface',
                  )}
                >
                  {active && <Check className="h-3.5 w-3.5" strokeWidth={2.5} />}
                </button>
              );
            })}
          </div>
        </div>
      </form>
    </Modal>
  );
}
