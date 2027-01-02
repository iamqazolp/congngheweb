import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Building2,
  Clock,
  Command,
  Copy,
  FilePlus2,
  Folder as FolderIcon,
  FolderInput,
  FolderPlus,
  Keyboard,
  LayoutGrid,
  Layers,
  List,
  LogOut,
  MailCheck,
  Menu,
  MoreHorizontal,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Settings,
  Share2,
  ShieldCheck,
  Star,
  Trash2,
  Upload,
  UserRound,
  Users,
  X,
  FileText,
  Presentation,
  PenTool,
} from 'lucide-react';
import {
  isOwner as checkIsOwner,
  MAX_FILE_BYTES,
  type DocumentRecord,
  type DocumentScope,
  type DocumentType,
  type Folder,
  type Organization,
} from '@collabstudio/shared';
import { api } from '@/lib/api';
import { FILE_ACCEPT } from '@/lib/file-check';
import { importFile, type ImportResult } from '@/lib/import-file';
import { useAuth } from '@/context/AuthContext';
import { LanguageToggle, useI18n } from '@/context/I18nContext';
import { NotificationBell } from '@/components/studio/NotificationBell';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Dropdown, type DropdownItem } from '@/components/ui/Dropdown';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { CreateDocumentModal } from '@/components/studio/CreateDocumentModal';
import { FolderModal } from '@/components/studio/FolderModal';
import { ShareModal } from '@/components/studio/ShareModal';
import { ConfirmModal } from '@/components/studio/ConfirmModal';
import { VerifyEmailModal } from '@/components/studio/VerifyEmailModal';
import { UpgradeGuestModal } from '@/components/studio/UpgradeGuestModal';
import {
  CreateOrganizationModal,
  OrganizationSettingsModal,
} from '@/components/studio/OrganizationModal';
import { DocTypeBadge, DocTypeIcon, ROLE_LABELS } from '@/components/studio/DocTypeBadge';
import { cn, formatBytes, formatRelativeTime } from '@/lib/utils';

const SCOPE_ITEMS: Array<{ id: DocumentScope; label: string; icon: typeof Clock }> = [
  { id: 'all', label: 'All Files', icon: Layers },
  { id: 'owned', label: 'My Files', icon: FilePlus2 },
  { id: 'shared', label: 'Shared with me', icon: Users },
  { id: 'recent', label: 'Recent', icon: Clock },
  { id: 'starred', label: 'Starred', icon: Star },
  { id: 'trash', label: 'Trash', icon: Trash2 },
];

const TYPE_FILTERS: Array<{ id: DocumentType | 'all'; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'doc', label: 'Doc' },
  { id: 'pptx', label: 'PPTX' },
  { id: 'whiteboard', label: 'Whiteboard' },
];

type ViewMode = 'grid' | 'list';

export function DashboardPage() {
  const { user, devVerification, logout } = useAuth();
  const { t } = useI18n();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const importInputRef = useRef<HTMLInputElement>(null);

  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [activeOrgId, setActiveOrgId] = useState<string | null>(() => searchParams.get('org'));
  const [importingFile, setImportingFile] = useState(false);
  const [importPercent, setImportPercent] = useState<number | null>(null);

  useEffect(() => {
    const paramOrg = searchParams.get('org');
    if (paramOrg && paramOrg !== activeOrgId) {
      setActiveOrgId(paramOrg);
      setScope('all');
      setSelectedFolderId(null);
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, activeOrgId, setSearchParams]);

  const [scope, setScope] = useState<DocumentScope>('all');
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [typeFilter, setTypeFilter] = useState<DocumentType | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [folders, setFolders] = useState<Folder[]>([]);
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [loadingDocs, setLoadingDocs] = useState(true);

  // Modals
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [createInitialType, setCreateInitialType] = useState<DocumentType>('doc');
  const [folderModalOpen, setFolderModalOpen] = useState(false);
  const [editingFolder, setEditingFolder] = useState<Folder | null>(null);
  const [folderToDelete, setFolderToDelete] = useState<Folder | null>(null);
  const [deletingFolder, setDeletingFolder] = useState(false);
  const [verifyModalOpen, setVerifyModalOpen] = useState(false);
  const [upgradeGuestModalOpen, setUpgradeGuestModalOpen] = useState(false);
  const [createOrgModalOpen, setCreateOrgModalOpen] = useState(false);
  const [orgSettingsModalOpen, setOrgSettingsModalOpen] = useState(false);

  const [renameDoc, setRenameDoc] = useState<DocumentRecord | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [renaming, setRenaming] = useState(false);

  const [moveDoc, setMoveDoc] = useState<DocumentRecord | null>(null);
  const [moveFolderId, setMoveFolderId] = useState<string>('');
  const [moving, setMoving] = useState(false);

  const [shareDoc, setShareDoc] = useState<DocumentRecord | null>(null);
  const [permanentDeleteDoc, setPermanentDeleteDoc] = useState<DocumentRecord | null>(null);
  const [deletingDoc, setDeletingDoc] = useState(false);

  // Debounce search query
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(searchQuery.trim()), 200);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  const loadOrganizations = useCallback(async () => {
    try {
      const res = await api.listOrganizations();
      setOrganizations(res.organizations ?? []);
    } catch {
      // Keep previous list on transient failure
    }
  }, []);

  const loadFolders = useCallback(async () => {
    try {
      const res = await api.listFolders(activeOrgId);
      setFolders(res.folders ?? []);
    } catch {
      // Keep previous list on transient failure
    }
  }, [activeOrgId]);

  const loadDocuments = useCallback(async () => {
    setLoadingDocs(true);
    try {
      const res = await api.listDocuments({
        scope: selectedFolderId ? 'all' : scope,
        folderId: selectedFolderId ?? undefined,
        orgId: activeOrgId ?? undefined,
        type: typeFilter === 'all' ? undefined : typeFilter,
        q: debouncedQuery || undefined,
      });
      setDocuments(res.documents ?? []);
    } catch (err) {
      toast({
        tone: 'danger',
        title: 'Could not load files',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setLoadingDocs(false);
    }
  }, [scope, selectedFolderId, activeOrgId, typeFilter, debouncedQuery, toast]);

  useEffect(() => {
    void loadOrganizations();
  }, [loadOrganizations]);

  useEffect(() => {
    void loadFolders();
  }, [loadFolders]);

  useEffect(() => {
    void loadDocuments();
  }, [loadDocuments]);

  const activeOrg = useMemo(
    () => (activeOrgId ? organizations.find((o) => o.id === activeOrgId) ?? null : null),
    [activeOrgId, organizations],
  );

  const folderMap = useMemo(() => {
    const map = new Map<string, Folder>();
    for (const f of folders) map.set(f.id, f);
    return map;
  }, [folders]);

  const activeHeading = useMemo(() => {
    if (selectedFolderId) {
      return folderMap.get(selectedFolderId)?.name ?? 'Folder';
    }
    if (activeOrg && scope === 'all') {
      return activeOrg.name;
    }
    return SCOPE_ITEMS.find((s) => s.id === scope)?.label ?? 'All Files';
  }, [selectedFolderId, folderMap, activeOrg, scope]);

  const openCreateModal = (type: DocumentType) => {
    setCreateInitialType(type);
    setCreateModalOpen(true);
    setMobileMenuOpen(false);
  };

  const handleCreateDocument = async (data: {
    title: string;
    type: DocumentType;
    folderId: string | null;
    template: string;
    customTemplateId?: string | null;
  }) => {
    const res = await api.createDocument({
      title: data.title,
      type: data.type,
      folderId: data.folderId,
      template: data.template,
      customTemplateId: data.customTemplateId ?? undefined,
      orgId: activeOrgId ?? null,
    });
    toast({ tone: 'success', title: `Created "${res.document.title}"` });
    void loadFolders();
    navigate(`/doc/${encodeURIComponent(res.document.id)}`);
  };

  const handleImportFiles = async (files: File[]) => {
    if (files.length === 0) return;
    setImportingFile(true);
    const imported: ImportResult[] = [];
    for (const file of files) {
      try {
        imported.push(
          await importFile(file, {
            folderId: selectedFolderId ?? null,
            orgId: activeOrgId ?? null,
            canStoreFiles: Boolean(user && !user.isGuest),
            onProgress: setImportPercent,
          }),
        );
      } catch (err) {
        toast({
          tone: 'danger',
          title: `Could not import "${file.name}"`,
          description: err instanceof Error ? err.message : undefined,
        });
      }
      setImportPercent(null);
    }
    setImportingFile(false);
    if (imported.length === 0) return;

    void loadFolders();
    if (files.length === 1) {
      const { document, attachedOnly } = imported[0];
      toast({ tone: 'success', title: `Imported "${document.title}"` });
      navigate(`/doc/${encodeURIComponent(document.id)}`, { state: { openFiles: attachedOnly } });
      return;
    }
    toast({ tone: 'success', title: `Imported ${imported.length} of ${files.length} files` });
    void loadDocuments();
  };

  const handleSaveFolder = async (data: { name: string; color: string }) => {
    if (editingFolder) {
      const res = await api.updateFolder(editingFolder.id, data);
      setFolders((prev) => prev.map((f) => (f.id === editingFolder.id ? { ...f, ...res.folder } : f)));
      toast({ tone: 'success', title: 'Folder updated' });
    } else {
      const res = await api.createFolder({ ...data, orgId: activeOrgId ?? null });
      setFolders((prev) => [...prev, res.folder]);
      toast({ tone: 'success', title: `Created folder "${res.folder.name}"` });
    }
    setEditingFolder(null);
  };

  const handleDeleteFolder = async () => {
    if (!folderToDelete) return;
    setDeletingFolder(true);
    try {
      await api.deleteFolder(folderToDelete.id);
      setFolders((prev) => prev.filter((f) => f.id !== folderToDelete.id));
      if (selectedFolderId === folderToDelete.id) {
        setSelectedFolderId(null);
      }
      setFolderToDelete(null);
      toast({ tone: 'info', title: 'Folder deleted', description: 'Files were moved to root.' });
      void loadDocuments();
    } catch (err) {
      toast({
        tone: 'danger',
        title: 'Could not delete folder',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setDeletingFolder(false);
    }
  };

  const handleToggleStar = async (doc: DocumentRecord) => {
    const next = !doc.isStarred;
    setDocuments((prev) =>
      prev.map((d) => (d.id === doc.id ? { ...d, isStarred: next } : d)),
    );
    try {
      await api.updateDocument(doc.id, { isStarred: next });
      if (scope === 'starred' && !next) {
        setDocuments((prev) => prev.filter((d) => d.id !== doc.id));
      }
    } catch {
      setDocuments((prev) =>
        prev.map((d) => (d.id === doc.id ? { ...d, isStarred: !next } : d)),
      );
      toast({ tone: 'danger', title: 'Could not update star status' });
    }
  };

  const handleRenameSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!renameDoc) return;
    const trimmed = renameValue.trim();
    if (!trimmed) return;
    setRenaming(true);
    try {
      const res = await api.updateDocument(renameDoc.id, { title: trimmed });
      setDocuments((prev) =>
        prev.map((d) => (d.id === renameDoc.id ? { ...d, ...res.document } : d)),
      );
      setRenameDoc(null);
      toast({ tone: 'success', title: 'Renamed file' });
    } catch (err) {
      toast({
        tone: 'danger',
        title: 'Rename failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setRenaming(false);
    }
  };

  const handleMoveSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!moveDoc) return;
    setMoving(true);
    try {
      const nextFolderId = moveFolderId || null;
      const res = await api.updateDocument(moveDoc.id, { folderId: nextFolderId });
      setDocuments((prev) =>
        prev.map((d) => (d.id === moveDoc.id ? { ...d, ...res.document } : d)),
      );
      setMoveDoc(null);
      toast({ tone: 'success', title: 'Moved file' });
      void loadFolders();
      if (selectedFolderId && nextFolderId !== selectedFolderId) {
        void loadDocuments();
      }
    } catch (err) {
      toast({
        tone: 'danger',
        title: 'Move failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setMoving(false);
    }
  };

  const handleDuplicate = async (doc: DocumentRecord) => {
    try {
      const res = await api.duplicateDocument(doc.id);
      toast({ tone: 'success', title: `Created "${res.document.title}"` });
      void loadDocuments();
      void loadFolders();
    } catch (err) {
      toast({
        tone: 'danger',
        title: 'Could not make a copy',
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const handleTrash = async (doc: DocumentRecord) => {
    try {
      await api.deleteDocument(doc.id, false);
      setDocuments((prev) => prev.filter((d) => d.id !== doc.id));
      toast({ tone: 'info', title: `Moved "${doc.title}" to Trash` });
      void loadFolders();
    } catch (err) {
      toast({
        tone: 'danger',
        title: 'Could not move to Trash',
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const handleRestore = async (doc: DocumentRecord) => {
    try {
      await api.restoreDocument(doc.id);
      setDocuments((prev) => prev.filter((d) => d.id !== doc.id));
      toast({ tone: 'success', title: `Restored "${doc.title}"` });
      void loadFolders();
    } catch (err) {
      toast({
        tone: 'danger',
        title: 'Restore failed',
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const handlePermanentDelete = async () => {
    if (!permanentDeleteDoc) return;
    setDeletingDoc(true);
    try {
      await api.deleteDocument(permanentDeleteDoc.id, true);
      setDocuments((prev) => prev.filter((d) => d.id !== permanentDeleteDoc.id));
      toast({ tone: 'info', title: `Permanently deleted "${permanentDeleteDoc.title}"` });
      setPermanentDeleteDoc(null);
    } catch (err) {
      toast({
        tone: 'danger',
        title: 'Delete failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setDeletingDoc(false);
    }
  };

  const handleSignOut = async () => {
    await logout();
    navigate('/auth', { replace: true });
  };

  const buildDocActions = (doc: DocumentRecord): DropdownItem[] => {
    const inTrash = scope === 'trash' && !selectedFolderId;
    const ownerAccess = doc.ownerId === user?.id || checkIsOwner(doc.role);

    if (inTrash) {
      return [
        {
          id: 'restore',
          label: 'Restore',
          icon: <RotateCcw className="h-4 w-4" />,
          onSelect: () => void handleRestore(doc),
        },
        {
          id: 'delete-forever',
          label: 'Delete Forever',
          icon: <Trash2 className="h-4 w-4" />,
          danger: true,
          dividerBefore: true,
          disabled: !ownerAccess,
          onSelect: () => setPermanentDeleteDoc(doc),
        },
      ];
    }

    const items: DropdownItem[] = [
      {
        id: 'open',
        label: 'Open',
        icon: <FileText className="h-4 w-4" />,
        onSelect: () => navigate(`/doc/${encodeURIComponent(doc.id)}`),
      },
      {
        id: 'share',
        label: 'Share',
        icon: <Share2 className="h-4 w-4" />,
        onSelect: () => setShareDoc(doc),
      },
      {
        id: 'duplicate',
        label: 'Make a copy',
        icon: <Copy className="h-4 w-4" />,
        onSelect: () => void handleDuplicate(doc),
      },
    ];

    if (doc.role === 'editor' || ownerAccess) {
      items.push({
        id: 'rename',
        label: 'Rename',
        icon: <Pencil className="h-4 w-4" />,
        onSelect: () => {
          setRenameDoc(doc);
          setRenameValue(doc.title);
        },
      });
    }

    if (ownerAccess) {
      items.push(
        {
          id: 'move',
          label: 'Move to Folder',
          icon: <FolderInput className="h-4 w-4" />,
          onSelect: () => {
            setMoveDoc(doc);
            setMoveFolderId(doc.folderId ?? '');
          },
        },
        {
          id: 'trash',
          label: 'Move to Trash',
          icon: <Trash2 className="h-4 w-4" />,
          danger: true,
          dividerBefore: true,
          onSelect: () => void handleTrash(doc),
        },
      );
    }

    return items;
  };

  const newMenuItems: DropdownItem[] = [
    {
      id: 'new-doc',
      label: 'New Document',
      icon: <FileText className="h-4 w-4 text-doc" />,
      onSelect: () => openCreateModal('doc'),
    },
    {
      id: 'new-pptx',
      label: 'New Presentation',
      icon: <Presentation className="h-4 w-4 text-pptx" />,
      onSelect: () => openCreateModal('pptx'),
    },
    {
      id: 'new-whiteboard',
      label: 'New Whiteboard',
      icon: <PenTool className="h-4 w-4 text-whiteboard" />,
      onSelect: () => openCreateModal('whiteboard'),
    },
  ];

  const sidebarContent = (
    <div className="flex h-full flex-col">
      {/* Brand header */}
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-border px-4">
        <Link
          to="/"
          onClick={() => {
            setScope('all');
            setSelectedFolderId(null);
            setMobileMenuOpen(false);
          }}
          className="flex items-center gap-2.5"
        >
          <Layers className="h-5 w-5 text-brand" strokeWidth={1.75} />
          <span className="font-display text-[17px] font-bold tracking-tight text-ink">
            CollabStudio
          </span>
        </Link>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Close sidebar"
          className="flex h-8 w-8 items-center justify-center rounded-sm text-ink-secondary hover:bg-muted lg:hidden"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Primary New button */}
      <div className="px-3 pt-4 pb-2">
        <Dropdown
          align="left"
          className="w-full"
          menuClassName="w-56"
          trigger={
            <Button
              variant="primary"
              size="md"
              className="w-full justify-center"
              leftIcon={<Plus className="h-4 w-4" />}
            >
              New
            </Button>
          }
          items={newMenuItems}
        />
      </div>

      {/* Navigation */}
      <nav aria-label="Workspace navigation" className="flex-1 overflow-y-auto px-3 py-2">
        <ul className="flex flex-col gap-0.5">
          {SCOPE_ITEMS.map(({ id, label, icon: Icon }) => {
            const active = !selectedFolderId && scope === id;
            return (
              <li key={id}>
                <button
                  type="button"
                  onClick={() => {
                    setScope(id);
                    setSelectedFolderId(null);
                    setMobileMenuOpen(false);
                  }}
                  className={cn(
                    'flex w-full cursor-pointer items-center gap-2.5 rounded-sm px-2.5 py-2 text-[13px] font-medium transition-colors',
                    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand',
                    active
                      ? 'bg-brand-soft text-brand'
                      : 'text-ink-secondary hover:bg-muted hover:text-ink',
                  )}
                >
                  <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                  <span className="truncate">{label}</span>
                </button>
              </li>
            );
          })}
        </ul>

        {/* Teams / Organizations */}
        <div className="mt-6 border-t border-border pt-4">
          <div className="mb-1.5 flex items-center justify-between px-2.5">
            <span className="text-[12px] font-medium text-ink-tertiary">
              Workspaces & teams
            </span>
            <button
              type="button"
              onClick={() => setCreateOrgModalOpen(true)}
              aria-label="New team"
              title="Create team"
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-sm text-ink-secondary hover:bg-muted hover:text-ink"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          </div>

          <ul className="flex flex-col gap-0.5">
            <li>
              <button
                type="button"
                onClick={() => {
                  setActiveOrgId(null);
                  setSelectedFolderId(null);
                  setMobileMenuOpen(false);
                }}
                className={cn(
                  'flex w-full cursor-pointer items-center gap-2.5 rounded-sm px-2.5 py-1.5 text-[13px] font-medium transition-colors',
                  activeOrgId === null
                    ? 'bg-brand-soft text-brand'
                    : 'text-ink-secondary hover:bg-muted hover:text-ink',
                )}
              >
                <UserRound className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                <span className="truncate">Personal</span>
              </button>
            </li>
            {organizations.map((org) => {
              const active = activeOrgId === org.id;
              return (
                <li key={org.id} className="group relative flex items-center">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveOrgId(org.id);
                      setScope('all');
                      setSelectedFolderId(null);
                      setMobileMenuOpen(false);
                    }}
                    className={cn(
                      'flex w-full cursor-pointer items-center gap-2.5 rounded-sm py-1.5 pl-2.5 pr-8 text-[13px] font-medium transition-colors',
                      active
                        ? 'bg-brand-soft text-brand'
                        : 'text-ink-secondary hover:bg-muted hover:text-ink',
                    )}
                  >
                    <span
                      className="flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] text-[10px] font-bold text-white"
                      style={{ backgroundColor: org.avatarColor }}
                      aria-hidden="true"
                    >
                      {org.name.slice(0, 1).toUpperCase()}
                    </span>
                    <span className="truncate">{org.name}</span>
                  </button>
                  <button
                    type="button"
                    aria-label={`Team settings for ${org.name}`}
                    title="Team settings & members"
                    onClick={() => {
                      setActiveOrgId(org.id);
                      setOrgSettingsModalOpen(true);
                    }}
                    className="absolute right-1 flex h-6 w-6 cursor-pointer items-center justify-center rounded-sm text-ink-tertiary opacity-100 hover:bg-border hover:text-ink sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100"
                  >
                    <Settings className="h-3.5 w-3.5" />
                  </button>
                </li>
              );
            })}
            {organizations.length === 0 && (
              <li>
                <button
                  type="button"
                  onClick={() => setCreateOrgModalOpen(true)}
                  className="w-full cursor-pointer rounded-sm px-2.5 py-1.5 text-left text-[12px] text-ink-tertiary hover:bg-muted hover:text-ink-secondary"
                >
                  + Create Team
                </button>
              </li>
            )}
          </ul>
        </div>

        {/* Folders */}
        <div className="mt-6 border-t border-border pt-4">
          <div className="mb-1.5 flex items-center justify-between px-2.5">
            <span className="text-[12px] font-medium text-ink-tertiary">
              Folders
            </span>
            <button
              type="button"
              onClick={() => {
                setEditingFolder(null);
                setFolderModalOpen(true);
              }}
              aria-label="New folder"
              title="New folder"
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-sm text-ink-secondary hover:bg-muted hover:text-ink"
            >
              <FolderPlus className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          </div>

          {folders.length === 0 ? (
            <button
              type="button"
              onClick={() => {
                setEditingFolder(null);
                setFolderModalOpen(true);
              }}
              className="w-full cursor-pointer rounded-sm px-2.5 py-1.5 text-left text-[12px] text-ink-tertiary hover:bg-muted hover:text-ink-secondary"
            >
              + New Folder
            </button>
          ) : (
            <ul className="flex flex-col gap-0.5">
              {folders.map((folder) => {
                const active = selectedFolderId === folder.id;
                return (
                  <li key={folder.id} className="group relative flex items-center">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedFolderId(folder.id);
                        setMobileMenuOpen(false);
                      }}
                      className={cn(
                        'flex w-full cursor-pointer items-center gap-2.5 rounded-sm py-1.5 pl-2.5 pr-8 text-[13px] font-medium transition-colors',
                        active
                          ? 'bg-brand-soft text-brand'
                          : 'text-ink-secondary hover:bg-muted hover:text-ink',
                      )}
                    >
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: folder.color }}
                        aria-hidden="true"
                      />
                      <span className="truncate">{folder.name}</span>
                      {typeof folder.documentCount === 'number' && (
                        <span className="ml-auto font-mono text-[11px] tabular-nums text-ink-tertiary">
                          {folder.documentCount}
                        </span>
                      )}
                    </button>
                    <div className="absolute right-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100">
                      <Dropdown
                        align="right"
                        trigger={
                          <button
                            type="button"
                            aria-label={`Folder actions for ${folder.name}`}
                            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-sm text-ink-tertiary hover:bg-border hover:text-ink"
                          >
                            <MoreHorizontal className="h-3.5 w-3.5" />
                          </button>
                        }
                        items={[
                          {
                            id: 'rename-folder',
                            label: 'Rename',
                            icon: <Pencil className="h-3.5 w-3.5" />,
                            onSelect: () => {
                              setEditingFolder(folder);
                              setFolderModalOpen(true);
                            },
                          },
                          {
                            id: 'delete-folder',
                            label: 'Delete Folder',
                            icon: <Trash2 className="h-3.5 w-3.5" />,
                            danger: true,
                            dividerBefore: true,
                            onSelect: () => setFolderToDelete(folder),
                          },
                        ]}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </nav>

      {/* Bottom user profile strip */}
      {user && (
        <div className="flex shrink-0 flex-col gap-1 border-t border-border p-3">
          {user.systemRole === 'admin' && (
            <Link
              to="/admin"
              className="flex items-center gap-2.5 rounded-sm px-2 py-1.5 text-[13px] font-medium text-brand transition-colors hover:bg-brand-soft"
            >
              <ShieldCheck className="h-4 w-4 shrink-0" strokeWidth={1.75} />
              <span>Admin Console</span>
            </Link>
          )}
          <div className="flex items-center gap-2">
            <Link
              to="/account"
              className="flex min-w-0 flex-1 items-center gap-2.5 rounded-sm px-1.5 py-1 transition-colors hover:bg-muted"
            >
              <Avatar name={user.displayName} color={user.avatarColor} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-medium text-ink">{user.displayName}</p>
                <p className="truncate text-[11px] text-ink-tertiary">@{user.username}</p>
              </div>
            </Link>
            <Button
              variant="ghost"
              size="icon"
              title="Sign out"
              aria-label="Sign out"
              onClick={() => void handleSignOut()}
            >
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div className="flex min-h-screen bg-canvas text-ink">
      {/* Desktop sidebar */}
      <aside className="hidden w-[240px] shrink-0 border-r border-border bg-surface lg:sticky lg:top-0 lg:block lg:h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile sidebar drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-ink/35 backdrop-blur-[1px]"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 h-full w-[260px] max-w-[82vw] border-r border-border bg-surface shadow-lg">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top bar */}
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-border bg-surface px-4 sm:px-6">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Open navigation menu"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm text-ink-secondary hover:bg-muted lg:hidden"
          >
            <Menu className="h-5 w-5" />
          </button>

          <div className="relative min-w-0 flex-1 max-w-md">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-ink-tertiary" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('action.search')}
              aria-label="Search files"
              className="h-9 w-full rounded-sm border border-border bg-canvas pl-9 pr-3 text-[13px] text-ink placeholder:text-ink-tertiary transition-colors hover:border-border-strong focus:border-brand focus:bg-surface focus:outline-2 focus:outline-offset-0 focus:outline-brand/20"
            />
          </div>

          <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
            <input
              ref={importInputRef}
              type="file"
              multiple
              accept={FILE_ACCEPT}
              aria-label="Choose files to import"
              className="hidden"
              onChange={(e) => {
                const files = Array.from(e.target.files ?? []);
                e.target.value = '';
                void handleImportFiles(files);
              }}
            />
            <Button
              variant="outline"
              size="sm"
              loading={importingFile}
              leftIcon={<Upload className="h-3.5 w-3.5" />}
              onClick={() => importInputRef.current?.click()}
              title={`${t('action.import')} (${formatBytes(MAX_FILE_BYTES)} max)`}
            >
              <span className="hidden sm:inline">
                {importPercent === null ? t('action.import') : `${importPercent}%`}
              </span>
            </Button>

            <button
              type="button"
              onClick={() => window.dispatchEvent(new Event('collab:open-palette'))}
              title="Command palette (Cmd/Ctrl+K)"
              aria-label="Command palette"
              className="hidden h-8 cursor-pointer items-center gap-1.5 rounded-md border border-border bg-canvas px-2 text-[12px] font-medium text-ink-secondary transition-colors hover:bg-muted hover:text-ink md:inline-flex"
            >
              <Command className="h-3.5 w-3.5" />
              <span className="font-mono text-[11px]">⌘K</span>
            </button>

            <button
              type="button"
              onClick={() => window.dispatchEvent(new Event('collab:open-shortcuts'))}
              title="Keyboard shortcuts (?)"
              aria-label="Keyboard shortcuts"
              className="hidden h-8 w-8 cursor-pointer items-center justify-center rounded-md text-ink-secondary transition-colors hover:bg-muted hover:text-ink md:inline-flex"
            >
              <Keyboard className="h-4 w-4" />
            </button>

            <LanguageToggle />
            <NotificationBell />

            {/* Grid / List toggle */}
            <div className="inline-flex rounded-sm border border-border bg-canvas p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('list')}
                aria-label="List view"
                aria-pressed={viewMode === 'list'}
                className={cn(
                  'flex h-7 w-7 cursor-pointer items-center justify-center rounded-[4px] transition-colors',
                  viewMode === 'list' ? 'bg-surface text-ink shadow-sm' : 'text-ink-tertiary hover:text-ink',
                )}
              >
                <List className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                aria-label="Grid view"
                aria-pressed={viewMode === 'grid'}
                className={cn(
                  'flex h-7 w-7 cursor-pointer items-center justify-center rounded-[4px] transition-colors',
                  viewMode === 'grid' ? 'bg-surface text-ink shadow-sm' : 'text-ink-tertiary hover:text-ink',
                )}
              >
                <LayoutGrid className="h-4 w-4" />
              </button>
            </div>
          </div>
        </header>

        {/* Guest mode banner */}
        {user?.isGuest && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-warning-soft px-4 py-2 text-[13px] text-ink sm:px-6">
            <div className="flex items-center gap-2">
              <UserRound className="h-4 w-4 shrink-0 text-warning" strokeWidth={1.75} />
              <span>
                <strong className="font-semibold">Guest mode</strong> — your work is active for this
                session. Create an account to keep your files permanently.
              </span>
            </div>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => setUpgradeGuestModalOpen(true)}
            >
              Create account to save work
            </Button>
          </div>
        )}

        {/* Unverified email banner */}
        {user && !user.isGuest && !user.emailVerified && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-brand-soft px-4 py-2 text-[13px] text-ink sm:px-6">
            <div className="flex flex-wrap items-center gap-2">
              <MailCheck className="h-4 w-4 shrink-0 text-brand" strokeWidth={1.75} />
              <span>
                Verify <strong className="font-semibold">{user.email}</strong> to confirm your
                account.
              </span>
              {devVerification && (
                <span className="rounded-xs bg-surface px-2 py-0.5 font-mono text-[12px] font-semibold text-brand">
                  Code: {devVerification.code}
                </span>
              )}
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setVerifyModalOpen(true)}
            >
              Verify email
            </Button>
          </div>
        )}

        {/* Content */}
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              {activeOrg && (
                <div className="mb-1.5 flex items-center gap-2">
                  <Badge variant="brand">
                    <Building2 className="mr-1 h-3 w-3" />
                    Team Workspace
                  </Badge>
                  <button
                    type="button"
                    onClick={() => setOrgSettingsModalOpen(true)}
                    className="inline-flex cursor-pointer items-center gap-1 text-[12px] font-medium text-ink-secondary hover:text-brand"
                  >
                    <Settings className="h-3.5 w-3.5" />
                    <span>
                      Members ({activeOrg.memberCount ?? 1}) & Settings
                    </span>
                  </button>
                </div>
              )}
              <h1 className="font-display text-[26px] font-semibold leading-tight tracking-[-0.02em] text-ink">
                {activeHeading}
              </h1>
              <p className="mt-1 font-mono text-[12px] tabular-nums text-ink-tertiary">
                {loadingDocs
                  ? 'Loading…'
                  : `${documents.length} ${documents.length === 1 ? 'file' : 'files'}`}
              </p>
            </div>

            {/* Type filter pills */}
            <div
              role="group"
              aria-label="Filter by file type"
              className="flex flex-wrap items-center gap-1.5"
            >
              {TYPE_FILTERS.map((filter) => {
                const active = typeFilter === filter.id;
                return (
                  <button
                    key={filter.id}
                    type="button"
                    onClick={() => setTypeFilter(filter.id)}
                    className={cn(
                      'cursor-pointer rounded-full border px-3 py-1 text-[12px] font-medium transition-colors',
                      'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand',
                      active
                        ? 'border-brand bg-brand-soft text-brand'
                        : 'border-border bg-surface text-ink-secondary hover:border-border-strong hover:text-ink',
                    )}
                  >
                    {filter.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Trash notice */}
          {scope === 'trash' && !selectedFolderId && (
            <p className="mt-4 rounded-sm bg-muted px-3.5 py-2 text-[13px] text-ink-secondary">
              Files in Trash can be restored or permanently deleted by their owner.
            </p>
          )}

          {/* Documents listing */}
          <div className="mt-6">
            {loadingDocs ? (
              <div className="py-16 text-center text-[14px] text-ink-secondary">
                Loading workspace files…
              </div>
            ) : documents.length === 0 ? (
              <div className="flex justify-center rounded-lg border border-border bg-surface py-8">
                <EmptyState
                  icon={<FolderIcon className="h-8 w-8 text-ink-tertiary" strokeWidth={1.5} />}
                  title={
                    scope === 'trash' && !selectedFolderId
                      ? 'Trash is empty'
                      : debouncedQuery
                        ? 'No matching files'
                        : 'Nothing here yet'
                  }
                  description={
                    scope === 'trash' && !selectedFolderId
                      ? 'Deleted files will appear here for recovery.'
                      : debouncedQuery
                        ? 'Try a different search term or clear the type filter.'
                        : 'Create a document, presentation, or whiteboard to get started.'
                  }
                  action={
                    scope !== 'trash' && (
                      <Button
                        variant="primary"
                        size="md"
                        leftIcon={<Plus className="h-4 w-4" />}
                        onClick={() => openCreateModal('doc')}
                      >
                        New File
                      </Button>
                    )
                  }
                />
              </div>
            ) : viewMode === 'list' ? (
              <div className="overflow-visible rounded-lg border border-border bg-surface">
                <div className="hidden grid-cols-12 gap-3 border-b border-border px-4 py-2.5 text-[12px] font-medium text-ink-tertiary sm:grid">
                  <div className="col-span-6">Name</div>
                  <div className="col-span-2">Folder</div>
                  <div className="col-span-2">Updated</div>
                  <div className="col-span-2 text-right">Actions</div>
                </div>
                <ul className="divide-y divide-border">
                  {documents.map((doc) => {
                    const folder = doc.folderId ? folderMap.get(doc.folderId) : null;
                    const isSharedWithMe = doc.ownerId !== user?.id;
                    return (
                      <li
                        key={doc.id}
                        className="group flex items-center justify-between gap-2 px-4 py-3 transition-colors hover:bg-canvas/70 sm:grid sm:grid-cols-12 sm:gap-3"
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-3 sm:col-span-6">
                          <Link
                            to={`/doc/${encodeURIComponent(doc.id)}`}
                            className="flex min-w-0 flex-1 items-center gap-3"
                          >
                            <DocTypeIcon type={doc.type} />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <span className="truncate text-[14px] font-medium text-ink group-hover:text-brand">
                                  {doc.title}
                                </span>
                                {isSharedWithMe && doc.role && (
                                  <Badge variant="neutral">{ROLE_LABELS[doc.role]}</Badge>
                                )}
                              </div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 sm:hidden">
                                <DocTypeBadge type={doc.type} compact />
                                {folder && (
                                  <span className="inline-flex items-center gap-1 truncate text-[12px] text-ink-secondary">
                                    <span
                                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                                      style={{ backgroundColor: folder.color }}
                                    />
                                    <span className="truncate">{folder.name}</span>
                                  </span>
                                )}
                                <span className="font-mono text-[11px] tabular-nums text-ink-tertiary">
                                  {formatRelativeTime(doc.updatedAt)}
                                </span>
                              </div>
                            </div>
                          </Link>
                        </div>

                        <div className="hidden items-center sm:col-span-2 sm:flex">
                          {folder ? (
                            <span className="inline-flex max-w-full items-center gap-1.5 truncate text-[12px] text-ink-secondary">
                              <span
                                className="h-2 w-2 shrink-0 rounded-full"
                                style={{ backgroundColor: folder.color }}
                              />
                              <span className="truncate">{folder.name}</span>
                            </span>
                          ) : (
                            <span className="text-[12px] text-ink-tertiary">—</span>
                          )}
                        </div>

                        <div className="hidden font-mono text-[12px] tabular-nums text-ink-tertiary sm:col-span-2 sm:block">
                          {formatRelativeTime(doc.updatedAt)}
                        </div>

                        <div className="flex shrink-0 items-center justify-end gap-0.5 sm:col-span-2 sm:gap-1">
                          {scope !== 'trash' && (
                            <button
                              type="button"
                              onClick={() => void handleToggleStar(doc)}
                              aria-label={doc.isStarred ? 'Unstar file' : 'Star file'}
                              className={cn(
                                'flex h-8 w-8 cursor-pointer items-center justify-center rounded-sm transition-colors hover:bg-muted',
                                doc.isStarred ? 'text-warning' : 'text-ink-tertiary hover:text-ink',
                              )}
                            >
                              <Star
                                className="h-4 w-4"
                                fill={doc.isStarred ? 'currentColor' : 'none'}
                                strokeWidth={1.75}
                              />
                            </button>
                          )}
                          <Dropdown
                            align="right"
                            trigger={
                              <button
                                type="button"
                                aria-label={`More actions for ${doc.title}`}
                                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-sm text-ink-secondary transition-colors hover:bg-muted hover:text-ink"
                              >
                                <MoreHorizontal className="h-4 w-4" />
                              </button>
                            }
                            items={buildDocActions(doc)}
                          />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {documents.map((doc) => {
                  const folder = doc.folderId ? folderMap.get(doc.folderId) : null;
                  const isSharedWithMe = doc.ownerId !== user?.id;
                  return (
                    <article
                      key={doc.id}
                      className="flex flex-col justify-between rounded-lg border border-border bg-surface p-4 transition-colors hover:border-border-strong"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <DocTypeBadge type={doc.type} compact />
                        <div className="flex items-center gap-0.5">
                          {scope !== 'trash' && (
                            <button
                              type="button"
                              onClick={() => void handleToggleStar(doc)}
                              aria-label={doc.isStarred ? 'Unstar file' : 'Star file'}
                              className={cn(
                                'flex h-7 w-7 cursor-pointer items-center justify-center rounded-sm transition-colors hover:bg-muted',
                                doc.isStarred ? 'text-warning' : 'text-ink-tertiary hover:text-ink',
                              )}
                            >
                              <Star
                                className="h-3.5 w-3.5"
                                fill={doc.isStarred ? 'currentColor' : 'none'}
                                strokeWidth={1.75}
                              />
                            </button>
                          )}
                          <Dropdown
                            align="right"
                            trigger={
                              <button
                                type="button"
                                aria-label={`More actions for ${doc.title}`}
                                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-sm text-ink-secondary hover:bg-muted hover:text-ink"
                              >
                                <MoreHorizontal className="h-4 w-4" />
                              </button>
                            }
                            items={buildDocActions(doc)}
                          />
                        </div>
                      </div>

                      <Link
                        to={`/doc/${encodeURIComponent(doc.id)}`}
                        className="mt-4 block"
                      >
                        <h2 className="truncate font-display text-[17px] font-semibold text-ink hover:text-brand">
                          {doc.title}
                        </h2>
                      </Link>

                      <div className="mt-4 flex items-center justify-between gap-2 border-t border-border pt-3">
                        <div className="flex min-w-0 items-center gap-2">
                          {isSharedWithMe && doc.role && (
                            <Badge variant="neutral">{ROLE_LABELS[doc.role]}</Badge>
                          )}
                          {folder && (
                            <span className="inline-flex min-w-0 items-center gap-1.5 text-[12px] text-ink-secondary">
                              <span
                                className="h-2 w-2 shrink-0 rounded-full"
                                style={{ backgroundColor: folder.color }}
                              />
                              <span className="truncate">{folder.name}</span>
                            </span>
                          )}
                        </div>
                        <time className="shrink-0 font-mono text-[11px] tabular-nums text-ink-tertiary">
                          {formatRelativeTime(doc.updatedAt)}
                        </time>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </main>
      </div>

      {/* Create Document from Template Modal */}
      <CreateDocumentModal
        open={createModalOpen}
        onClose={() => setCreateModalOpen(false)}
        initialType={createInitialType}
        folders={folders}
        defaultFolderId={selectedFolderId}
        orgId={activeOrgId}
        onCreate={handleCreateDocument}
      />

      {/* Folder Create/Rename Modal */}
      <FolderModal
        open={folderModalOpen}
        onClose={() => {
          setFolderModalOpen(false);
          setEditingFolder(null);
        }}
        folder={editingFolder}
        onSubmit={handleSaveFolder}
      />

      {/* Delete Folder Confirmation */}
      <ConfirmModal
        open={Boolean(folderToDelete)}
        onClose={() => setFolderToDelete(null)}
        onConfirm={handleDeleteFolder}
        title="Delete folder?"
        description={`"${folderToDelete?.name ?? ''}" will be removed. All files inside it will remain safely in your workspace root.`}
        confirmLabel="Delete folder"
        danger
        loading={deletingFolder}
      />

      {/* Rename Document Modal */}
      <Modal
        open={Boolean(renameDoc)}
        onClose={() => setRenameDoc(null)}
        title="Rename File"
        size="sm"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setRenameDoc(null)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" loading={renaming} type="submit" form="rename-doc-form">
              Save
            </Button>
          </>
        }
      >
        <form id="rename-doc-form" onSubmit={handleRenameSubmit}>
          <Input
            label="Title"
            value={renameValue}
            onChange={(e) => setRenameValue(e.target.value)}
            maxLength={120}
            autoFocus
          />
        </form>
      </Modal>

      {/* Move to Folder Modal */}
      <Modal
        open={Boolean(moveDoc)}
        onClose={() => setMoveDoc(null)}
        title="Move to Folder"
        description={moveDoc ? `Select a destination for "${moveDoc.title}".` : undefined}
        size="sm"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setMoveDoc(null)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" loading={moving} type="submit" form="move-doc-form">
              Move
            </Button>
          </>
        }
      >
        <form id="move-doc-form" onSubmit={handleMoveSubmit}>
          <label htmlFor="move-folder-select" className="mb-1.5 block text-[13px] font-medium text-ink">
            Folder
          </label>
          <select
            id="move-folder-select"
            value={moveFolderId}
            onChange={(e) => setMoveFolderId(e.target.value)}
            className="h-9 w-full rounded-sm border border-border bg-surface px-3 text-[13px] text-ink focus:border-brand focus:outline-2 focus:outline-offset-0 focus:outline-brand/20"
          >
            <option value="">No folder (root)</option>
            {folders.map((folder) => (
              <option key={folder.id} value={folder.id}>
                {folder.name}
              </option>
            ))}
          </select>
        </form>
      </Modal>

      {/* Share Modal */}
      {shareDoc && user && (
        <ShareModal
          open={Boolean(shareDoc)}
          onClose={() => setShareDoc(null)}
          document={shareDoc}
          currentRole={shareDoc.ownerId === user.id ? 'owner' : (shareDoc.role ?? 'viewer')}
          currentUserId={user.id}
          owner={shareDoc.owner ?? null}
          onDocumentUpdated={(updated) => {
            setShareDoc(updated);
            setDocuments((prev) =>
              prev.map((d) => (d.id === updated.id ? { ...d, ...updated } : d)),
            );
          }}
          onOwnershipTransferred={() => {
            void loadDocuments();
          }}
        />
      )}

      {/* Permanent Delete Confirmation */}
      <ConfirmModal
        open={Boolean(permanentDeleteDoc)}
        onClose={() => setPermanentDeleteDoc(null)}
        onConfirm={handlePermanentDelete}
        title="Delete forever?"
        description={`"${permanentDeleteDoc?.title ?? ''}" and all of its version history and chat messages will be permanently removed. This cannot be undone.`}
        confirmLabel="Delete forever"
        danger
        loading={deletingDoc}
      />

      {/* Email Verification Modal */}
      <VerifyEmailModal open={verifyModalOpen} onClose={() => setVerifyModalOpen(false)} />

      {/* Guest -> Full Account Upgrade Modal */}
      <UpgradeGuestModal
        open={upgradeGuestModalOpen}
        onClose={() => setUpgradeGuestModalOpen(false)}
        onUpgraded={() => setVerifyModalOpen(true)}
      />

      {/* Create Team / Organization Modal */}
      <CreateOrganizationModal
        open={createOrgModalOpen}
        onClose={() => setCreateOrgModalOpen(false)}
        onCreated={(org) => {
          setOrganizations((prev) => [...prev, org]);
          setActiveOrgId(org.id);
          setScope('all');
          setSelectedFolderId(null);
        }}
      />

      {/* Team Settings & Members Modal */}
      <OrganizationSettingsModal
        open={orgSettingsModalOpen}
        org={activeOrg}
        onClose={() => setOrgSettingsModalOpen(false)}
        onUpdated={(updated) => {
          setOrganizations((prev) =>
            prev.map((o) => (o.id === updated.id ? { ...o, ...updated } : o)),
          );
        }}
        onDeletedOrLeft={(orgId) => {
          setOrganizations((prev) => prev.filter((o) => o.id !== orgId));
          if (activeOrgId === orgId) {
            setActiveOrgId(null);
            setSelectedFolderId(null);
          }
        }}
      />
    </div>
  );
}
