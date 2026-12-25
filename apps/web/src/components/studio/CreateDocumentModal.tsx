import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Check, Folder as FolderIcon, Trash2 } from 'lucide-react';
import {
  getTemplatesForType,
  type CustomTemplate,
  type DocumentType,
  type Folder,
} from '@collabstudio/shared';
import { api } from '@/lib/api';
import { Modal } from '@/components/ui/Modal';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { DOC_TYPE_META } from '@/components/studio/DocTypeBadge';
import { cn } from '@/lib/utils';

export interface CreateDocumentModalProps {
  open: boolean;
  onClose: () => void;
  initialType?: DocumentType;
  folders: Folder[];
  defaultFolderId?: string | null;
  orgId?: string | null;
  onCreate: (data: {
    title: string;
    type: DocumentType;
    folderId: string | null;
    template: string;
    customTemplateId?: string | null;
  }) => Promise<void>;
}

const DEFAULT_TITLES: Record<DocumentType, string> = {
  doc: 'Untitled Document',
  pptx: 'Untitled Presentation',
  whiteboard: 'Untitled Whiteboard',
};

const TYPE_OPTIONS: DocumentType[] = ['doc', 'pptx', 'whiteboard'];

export function CreateDocumentModal({
  open,
  onClose,
  initialType = 'doc',
  folders,
  defaultFolderId = null,
  orgId = null,
  onCreate,
}: CreateDocumentModalProps) {
  const [type, setType] = useState<DocumentType>(initialType);
  const [title, setTitle] = useState('');
  const [folderId, setFolderId] = useState<string>(defaultFolderId ?? '');
  const [templateId, setTemplateId] = useState<string>('blank');
  const [customTemplateId, setCustomTemplateId] = useState<string | null>(null);
  const [customTemplates, setCustomTemplates] = useState<CustomTemplate[]>([]);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const templates = useMemo(() => getTemplatesForType(type), [type]);

  useEffect(() => {
    if (open) {
      setType(initialType);
      setTitle('');
      setFolderId(defaultFolderId ?? '');
      setTemplateId('blank');
      setCustomTemplateId(null);
      setError(null);
    }
  }, [open, initialType, defaultFolderId]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    api
      .listCustomTemplates({ orgId, type })
      .then((res) => {
        if (!cancelled) setCustomTemplates(res.templates ?? []);
      })
      .catch(() => {
        if (!cancelled) setCustomTemplates([]);
      });
    return () => {
      cancelled = true;
    };
  }, [open, orgId, type]);

  useEffect(() => {
    if (!customTemplateId && !templates.some((t) => t.id === templateId)) {
      setTemplateId(templates[0]?.id ?? 'blank');
    }
  }, [templates, templateId, customTemplateId]);

  const handleDeleteCustomTemplate = async (id: string) => {
    try {
      await api.deleteCustomTemplate(id);
      setCustomTemplates((prev) => prev.filter((t) => t.id !== id));
      if (customTemplateId === id) {
        setCustomTemplateId(null);
      }
    } catch {
      // ignore
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const resolvedTitle = title.trim() || DEFAULT_TITLES[type];
    setCreating(true);
    setError(null);
    try {
      await onCreate({
        title: resolvedTitle,
        type,
        folderId: folderId || null,
        template: templateId,
        customTemplateId,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create file.');
    } finally {
      setCreating(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Create New File"
      description="Choose a file format and optional starter template."
      size="lg"
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onClose} disabled={creating}>
            Cancel
          </Button>
          <Button
            variant="primary"
            size="sm"
            loading={creating}
            type="submit"
            form="create-doc-form"
          >
            Create {DOC_TYPE_META[type].shortLabel}
          </Button>
        </>
      }
    >
      <form id="create-doc-form" onSubmit={handleSubmit} className="flex flex-col gap-6">
        {/* Format selector — segmented bar */}
        <div className="flex flex-col gap-2">
          <span className="text-[13px] font-medium text-ink">Format</span>
          <div className="grid grid-cols-3 gap-2 rounded-md bg-muted p-1">
            {TYPE_OPTIONS.map((option) => {
              const meta = DOC_TYPE_META[option];
              const Icon = meta.Icon;
              const active = type === option;
              return (
                <button
                  key={option}
                  type="button"
                  onClick={() => {
                    setType(option);
                    setCustomTemplateId(null);
                  }}
                  className={cn(
                    'flex cursor-pointer items-center justify-center gap-2 rounded-sm px-3 py-2 text-[13px] font-medium transition-colors',
                    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand',
                    active
                      ? 'bg-surface text-ink shadow-sm'
                      : 'text-ink-secondary hover:text-ink',
                  )}
                >
                  <Icon
                    className={cn('h-4 w-4 shrink-0', active ? meta.colorClass : 'text-ink-tertiary')}
                    strokeWidth={1.75}
                  />
                  <span className="truncate">{meta.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Title + Folder row */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <Input
              label="Title"
              placeholder={DEFAULT_TITLES[type]}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={120}
              autoFocus
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="doc-folder-select" className="text-[13px] font-medium text-ink">
              Folder
            </label>
            <div className="relative flex items-center">
              <FolderIcon className="pointer-events-none absolute left-3 h-4 w-4 text-ink-tertiary" />
              <select
                id="doc-folder-select"
                value={folderId}
                onChange={(e) => setFolderId(e.target.value)}
                className="h-9 w-full cursor-pointer appearance-none rounded-sm border border-border bg-surface pl-9 pr-3 text-[13px] text-ink transition-colors hover:border-border-strong focus:border-brand focus:outline-2 focus:outline-offset-0 focus:outline-brand/20"
              >
                <option value="">No folder (root)</option>
                {folders.map((folder) => (
                  <option key={folder.id} value={folder.id}>
                    {folder.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Template list — flat rows separated by hairlines (no nested cards) */}
        <div className="flex flex-col gap-2 border-t border-border pt-5">
          <span className="text-[13px] font-medium text-ink">Starter Template</span>
          <div className="divide-y divide-border">
            {templates.map((tpl) => {
              const selected = !customTemplateId && templateId === tpl.id;
              return (
                <button
                  key={`${tpl.type}-${tpl.id}`}
                  type="button"
                  onClick={() => {
                    setCustomTemplateId(null);
                    setTemplateId(tpl.id);
                  }}
                  className={cn(
                    'flex w-full cursor-pointer items-center justify-between gap-4 rounded-sm px-3 py-3 text-left transition-colors',
                    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand',
                    selected ? 'bg-brand-soft' : 'hover:bg-muted/60',
                  )}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[14px] font-medium text-ink">{tpl.name}</span>
                      <span className="font-mono text-[11px] font-medium uppercase tracking-[0.04em] text-ink-tertiary">
                        {tpl.badge}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[13px] text-ink-secondary">{tpl.description}</p>
                  </div>
                  <span
                    className={cn(
                      'flex h-5 w-5 shrink-0 items-center justify-center rounded-full',
                      selected ? 'bg-brand text-white' : 'border border-border-strong',
                    )}
                  >
                    {selected && <Check className="h-3 w-3" strokeWidth={2.5} />}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Custom Saved Templates */}
        {customTemplates.length > 0 && (
          <div className="flex flex-col gap-2 border-t border-border pt-5">
            <span className="text-[13px] font-medium text-ink">Your Custom Templates</span>
            <div className="divide-y divide-border">
              {customTemplates.map((tpl) => {
                const selected = customTemplateId === tpl.id;
                return (
                  <div
                    key={tpl.id}
                    className={cn(
                      'flex w-full items-center justify-between gap-2 rounded-sm px-3 py-2.5 transition-colors',
                      selected ? 'bg-brand-soft' : 'hover:bg-muted/60',
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => setCustomTemplateId(tpl.id)}
                      className="flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-4 text-left"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-[14px] font-medium text-ink">
                            {tpl.title}
                          </span>
                          <span className="font-mono text-[11px] font-medium uppercase tracking-[0.04em] text-brand">
                            {tpl.orgId ? 'Team' : 'Personal'}
                          </span>
                        </div>
                        {tpl.description && (
                          <p className="mt-0.5 truncate text-[13px] text-ink-secondary">
                            {tpl.description}
                          </p>
                        )}
                      </div>
                      <span
                        className={cn(
                          'flex h-5 w-5 shrink-0 items-center justify-center rounded-full',
                          selected ? 'bg-brand text-white' : 'border border-border-strong',
                        )}
                      >
                        {selected && <Check className="h-3 w-3" strokeWidth={2.5} />}
                      </span>
                    </button>
                    <button
                      type="button"
                      title="Delete template"
                      aria-label={`Delete template ${tpl.title}`}
                      onClick={() => void handleDeleteCustomTemplate(tpl.id)}
                      className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-sm text-ink-tertiary hover:bg-danger-soft hover:text-danger"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {error && <p className="text-[13px] text-danger">{error}</p>}
      </form>
    </Modal>
  );
}
