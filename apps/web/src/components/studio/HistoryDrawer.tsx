import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { History, RotateCcw, Save, X } from 'lucide-react';
import {
  canEdit,
  type DocumentSnapshot,
  type Role,
} from '@collabstudio/shared';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { formatRelativeTime } from '@/lib/utils';

export interface HistoryDrawerProps {
  open: boolean;
  onClose: () => void;
  documentId: string;
  role: Role;
  shareToken?: string | null;
  onRestored?: (label: string) => void;
}

export function HistoryDrawer({
  open,
  onClose,
  documentId,
  role,
  shareToken,
  onRestored,
}: HistoryDrawerProps) {
  const { toast } = useToast();
  const [snapshots, setSnapshots] = useState<DocumentSnapshot[]>([]);
  const [loading, setLoading] = useState(false);
  const [label, setLabel] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmSnapId, setConfirmSnapId] = useState<string | null>(null);
  const [restoringId, setRestoringId] = useState<string | null>(null);

  const allowEdit = canEdit(role);

  const loadSnapshots = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.listSnapshots(documentId, shareToken);
      setSnapshots(res.snapshots);
    } catch (err) {
      toast({
        tone: 'danger',
        title: 'Could not load version history',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setLoading(false);
    }
  }, [documentId, shareToken, toast]);

  useEffect(() => {
    if (open) {
      setConfirmSnapId(null);
      void loadSnapshots();
    }
  }, [open, loadSnapshots]);

  if (!open) return null;

  const handleSaveSnapshot = async (e: FormEvent) => {
    e.preventDefault();
    if (!allowEdit) return;
    setSaving(true);
    try {
      const res = await api.createSnapshot(documentId, {
        label: label.trim() || undefined,
      });
      setSnapshots((prev) => [res.snapshot, ...prev]);
      setLabel('');
      toast({
        tone: 'success',
        title: 'Version saved',
        description: res.snapshot.label,
      });
    } catch (err) {
      toast({
        tone: 'danger',
        title: 'Could not save version',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleRestore = async (snap: DocumentSnapshot) => {
    setRestoringId(snap.id);
    try {
      await api.restoreSnapshot(documentId, snap.id);
      setConfirmSnapId(null);
      onRestored?.(snap.label);
      toast({
        tone: 'success',
        title: 'Snapshot restored',
        description: `Restored "${snap.label}" for all collaborators.`,
      });
    } catch (err) {
      toast({
        tone: 'danger',
        title: 'Restore failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setRestoringId(null);
    }
  };

  return (
    <aside
      aria-label="Version history"
      className="fixed inset-y-14 right-0 z-30 flex w-full max-w-[340px] flex-col border-l border-border bg-surface shadow-lg"
    >
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-border px-4">
        <div className="flex items-center gap-2">
          <History className="h-4 w-4 text-ink-secondary" strokeWidth={1.75} />
          <h2 className="font-display text-[15px] font-semibold text-ink">Version History</h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close history"
          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-sm text-ink-secondary hover:bg-muted hover:text-ink"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {allowEdit && (
        <form
          onSubmit={handleSaveSnapshot}
          className="shrink-0 border-b border-border bg-canvas/50 p-3"
        >
          <label htmlFor="snapshot-label-input" className="sr-only">
            Snapshot name
          </label>
          <div className="flex items-center gap-2">
            <input
              id="snapshot-label-input"
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Name this version (optional)"
              maxLength={80}
              className="h-9 flex-1 rounded-sm border border-border bg-surface px-3 text-[13px] text-ink placeholder:text-ink-tertiary focus:border-brand focus:outline-2 focus:outline-offset-0 focus:outline-brand/20"
            />
            <Button
              type="submit"
              variant="primary"
              size="sm"
              loading={saving}
              leftIcon={<Save className="h-3.5 w-3.5" />}
            >
              Save
            </Button>
          </div>
        </form>
      )}

      <div className="flex-1 overflow-y-auto px-4 py-3">
        {loading ? (
          <p className="py-4 text-[13px] text-ink-secondary">Loading snapshots…</p>
        ) : snapshots.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 text-center">
            <History className="h-6 w-6 text-ink-tertiary" strokeWidth={1.5} />
            <p className="mt-3 text-[14px] font-medium text-ink">No saved versions</p>
            <p className="mt-1 text-[13px] text-ink-secondary">
              {allowEdit
                ? 'Save a named snapshot to checkpoint your work.'
                : 'Snapshots saved by editors will appear here.'}
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {snapshots.map((snap) => {
              const isConfirming = confirmSnapId === snap.id;
              return (
                <li key={snap.id} className="py-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-[14px] font-medium text-ink">{snap.label}</p>
                      <p className="mt-0.5 text-[12px] text-ink-secondary">
                        {snap.createdByUser?.displayName ?? 'Collaborator'} ·{' '}
                        <span className="font-mono text-[11px] tabular-nums text-ink-tertiary">
                          {formatRelativeTime(snap.createdAt)}
                        </span>
                      </p>
                      {snap.previewSummary && (
                        <p className="mt-1 text-[12px] text-ink-tertiary">{snap.previewSummary}</p>
                      )}
                    </div>
                  </div>

                  {allowEdit && (
                    <div className="mt-2.5 flex items-center gap-2">
                      {isConfirming ? (
                        <>
                          <Button
                            variant="danger"
                            size="sm"
                            loading={restoringId === snap.id}
                            onClick={() => void handleRestore(snap)}
                          >
                            Confirm restore
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={restoringId === snap.id}
                            onClick={() => setConfirmSnapId(null)}
                          >
                            Cancel
                          </Button>
                        </>
                      ) : (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setConfirmSnapId(snap.id)}
                          leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
                        >
                          Restore
                        </Button>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </aside>
  );
}
