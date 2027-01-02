import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react';
import { Download, Paperclip, Trash2, Upload, X } from 'lucide-react';
import { ALLOWED_FILES_LABEL, canEdit, MAX_FILE_BYTES, type DocumentFile, type Role } from '@collabstudio/shared';
import { api } from '@/lib/api';
import { FILE_ACCEPT, findFileProblem } from '@/lib/file-check';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { cn, formatBytes, formatRelativeTime } from '@/lib/utils';

export interface FilesDrawerProps {
  open: boolean;
  onClose: () => void;
  documentId: string;
  role: Role;
  isGuest: boolean;
  shareToken?: string | null;
  /** Changes whenever someone adds or removes a file, so the list reloads. */
  version: number;
}

export function FilesDrawer({
  open,
  onClose,
  documentId,
  role,
  isGuest,
  shareToken,
  version,
}: FilesDrawerProps) {
  const { toast } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<DocumentFile[]>([]);
  const [loading, setLoading] = useState(true);
  const [upload, setUpload] = useState<{ name: string; percent: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const allowEdit = canEdit(role);
  const allowUpload = allowEdit && !isGuest;
  const maxLabel = formatBytes(MAX_FILE_BYTES);

  const loadFiles = useCallback(async () => {
    try {
      const res = await api.listFiles(documentId, shareToken);
      setFiles(res.files);
    } catch (err) {
      toast({
        tone: 'danger',
        title: 'Could not load files',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setLoading(false);
    }
  }, [documentId, shareToken, toast]);

  useEffect(() => {
    if (open) void loadFiles();
  }, [open, version, loadFiles]);

  if (!open) return null;

  const uploadAll = async (selected: File[]) => {
    if (!allowUpload || upload) return;
    for (const file of selected) {
      setUpload({ name: file.name, percent: 0 });
      try {
        const problem = await findFileProblem(file);
        if (problem) throw new Error(problem);
        await api.uploadFile(documentId, file, shareToken, (percent) =>
          setUpload({ name: file.name, percent }),
        );
        toast({ tone: 'success', title: 'File uploaded', description: file.name });
      } catch (err) {
        toast({
          tone: 'danger',
          title: `Could not upload "${file.name}"`,
          description: err instanceof Error ? err.message : undefined,
        });
      }
    }
    setUpload(null);
    void loadFiles();
  };

  const handleDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    void uploadAll(Array.from(e.dataTransfer.files));
  };

  const handleDelete = async (file: DocumentFile) => {
    setDeletingId(file.id);
    try {
      await api.deleteFile(documentId, file.id, shareToken);
      setFiles((prev) => prev.filter((f) => f.id !== file.id));
      setConfirmId(null);
    } catch (err) {
      toast({
        tone: 'danger',
        title: 'Could not delete file',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <aside
      aria-label="Files"
      className="fixed inset-y-14 right-0 z-30 flex w-full max-w-[340px] flex-col border-l border-border bg-surface shadow-lg"
    >
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-border px-4">
        <div className="flex items-center gap-2">
          <Paperclip className="h-4 w-4 text-ink-secondary" strokeWidth={1.75} />
          <h2 className="font-display text-[15px] font-semibold text-ink">Files</h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close files"
          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-sm text-ink-secondary hover:bg-muted hover:text-ink"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {allowUpload && (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          className={cn(
            'm-3 shrink-0 rounded-md border border-dashed p-4 text-center',
            dragging ? 'border-brand bg-brand-soft' : 'border-border bg-canvas/50',
          )}
        >
          <input
            ref={inputRef}
            type="file"
            multiple
            accept={FILE_ACCEPT}
            className="sr-only"
            tabIndex={-1}
            aria-label="Choose files to upload"
            onChange={(e) => {
              const selected = Array.from(e.target.files ?? []);
              e.target.value = '';
              void uploadAll(selected);
            }}
          />
          {upload ? (
            <div aria-live="polite">
              <p className="truncate text-[13px] font-medium text-ink">{upload.name}</p>
              <div
                role="progressbar"
                aria-label="Upload progress"
                aria-valuenow={upload.percent}
                aria-valuemin={0}
                aria-valuemax={100}
                className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted"
              >
                <div className="h-full bg-brand" style={{ width: `${upload.percent}%` }} />
              </div>
              <p className="mt-1.5 font-mono text-[11px] text-ink-tertiary">
                {upload.percent < 100 ? `${upload.percent}%` : 'Saving…'}
              </p>
            </div>
          ) : (
            <>
              <Button
                variant="outline"
                size="sm"
                leftIcon={<Upload className="h-3.5 w-3.5" />}
                onClick={() => inputRef.current?.click()}
              >
                Upload files
              </Button>
              <p className="mt-2 text-[12px] text-ink-secondary">
                or drop them here, up to {maxLabel} each
                <br />
                {ALLOWED_FILES_LABEL}
              </p>
            </>
          )}
        </div>
      )}
      {allowEdit && isGuest && (
        <p className="m-3 rounded-md bg-muted p-3 text-[13px] text-ink-secondary">
          Create an account to upload files.
        </p>
      )}

      <div className="flex-1 overflow-y-auto px-4 pb-3">
        {loading ? (
          <p className="py-4 text-[13px] text-ink-secondary">Loading files…</p>
        ) : files.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 text-center">
            <Paperclip className="h-6 w-6 text-ink-tertiary" strokeWidth={1.5} />
            <p className="mt-3 text-[14px] font-medium text-ink">No files yet</p>
            <p className="mt-1 text-[13px] text-ink-secondary">
              Everyone who can open this document can download its files.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {files.map((file) => (
              <li key={file.id} className="py-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="break-words text-[14px] font-medium text-ink">{file.name}</p>
                    <p className="mt-0.5 text-[12px] text-ink-secondary">
                      {formatBytes(file.size)} · {file.uploaderName} ·{' '}
                      {formatRelativeTime(file.createdAt)}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center">
                    <a
                      href={api.fileUrl(documentId, file.id, shareToken)}
                      download={file.name}
                      aria-label={`Download ${file.name}`}
                      title="Download"
                      className="flex h-7 w-7 items-center justify-center rounded-sm text-ink-secondary hover:bg-muted hover:text-ink"
                    >
                      <Download className="h-4 w-4" />
                    </a>
                    {allowEdit && (
                      <button
                        type="button"
                        aria-label={`Delete ${file.name}`}
                        title="Delete"
                        onClick={() => setConfirmId(file.id)}
                        className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-sm text-ink-secondary hover:bg-danger-soft hover:text-danger"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
                {confirmId === file.id && (
                  <div className="mt-2 flex items-center gap-2">
                    <Button
                      variant="danger"
                      size="sm"
                      loading={deletingId === file.id}
                      onClick={() => void handleDelete(file)}
                    >
                      Delete for everyone
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setConfirmId(null)}>
                      Cancel
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </aside>
  );
}
