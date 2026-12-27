import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FileText,
  Home,
  Keyboard,
  Languages,
  Loader2,
  PenTool,
  Presentation,
  Search,
  Settings,
  ShieldCheck,
  Users,
} from 'lucide-react';
import type { DocumentRecord, DocumentType, Organization } from '@collabstudio/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { useI18n } from '@/context/I18nContext';
import { useToast } from '@/components/ui/Toast';
import { DocTypeIcon } from './DocTypeBadge';

interface CommandPaletteModalProps {
  open: boolean;
  onClose: () => void;
  onOpenShortcuts: () => void;
}

interface PaletteItem {
  id: string;
  section: string;
  label: string;
  sublabel?: string;
  icon: React.ReactNode;
  run: () => void | Promise<void>;
}

export function CommandPaletteModal({
  open,
  onClose,
  onOpenShortcuts,
}: CommandPaletteModalProps) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { t, locale, toggleLocale } = useI18n();
  const { toast } = useToast();
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [query, setQuery] = useState('');
  const [docs, setDocs] = useState<DocumentRecord[]>([]);
  const [orgs, setOrgs] = useState<Organization[]>([]);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setSelectedIndex(0);
    setLoading(true);
    Promise.all([api.listDocuments({ scope: 'all' }), api.listOrganizations()])
      .then(([docRes, orgRes]) => {
        setDocs(docRes.documents);
        setOrgs(orgRes.organizations);
      })
      .catch(() => {})
      .finally(() => setLoading(false));

    const onWindowKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onWindowKeyDown);
    const raf = window.requestAnimationFrame(() => inputRef.current?.focus());
    return () => {
      window.removeEventListener('keydown', onWindowKeyDown);
      window.cancelAnimationFrame(raf);
    };
  }, [open, onClose]);

  const quickCreate = async (type: DocumentType, defaultTitle: string) => {
    if (creating) return;
    setCreating(true);
    try {
      const res = await api.createDocument({ title: defaultTitle, type });
      onClose();
      navigate(`/doc/${res.document.id}`);
    } catch (err) {
      toast({
        title: 'Could not create file',
        description: err instanceof Error ? err.message : undefined,
        tone: 'danger',
      });
    } finally {
      setCreating(false);
    }
  };

  const items = useMemo<PaletteItem[]>(() => {
    const q = query.trim().toLowerCase();
    const list: PaletteItem[] = [];

    const actions: PaletteItem[] = [
      {
        id: 'new-doc',
        section: 'Create',
        label: 'New Document',
        sublabel: 'Rich text collaborative document',
        icon: <FileText className="h-4 w-4 text-[#1D4ED8]" />,
        run: () => quickCreate('doc', 'Untitled Document'),
      },
      {
        id: 'new-pptx',
        section: 'Create',
        label: 'New Presentation',
        sublabel: 'Slide deck with live sync',
        icon: <Presentation className="h-4 w-4 text-[#C2410C]" />,
        run: () => quickCreate('pptx', 'Untitled Presentation'),
      },
      {
        id: 'new-wb',
        section: 'Create',
        label: 'New Whiteboard',
        sublabel: 'Infinite collaborative canvas',
        icon: <PenTool className="h-4 w-4 text-[#0F766E]" />,
        run: () => quickCreate('whiteboard', 'Untitled Whiteboard'),
      },
      {
        id: 'go-home',
        section: 'Navigation',
        label: 'Go to Dashboard',
        sublabel: 'Personal & team workspace',
        icon: <Home className="h-4 w-4 text-ink-secondary" />,
        run: () => {
          onClose();
          navigate('/');
        },
      },
      {
        id: 'go-account',
        section: 'Navigation',
        label: 'Account Settings & Sessions',
        sublabel: 'Profile, password, active devices',
        icon: <Settings className="h-4 w-4 text-ink-secondary" />,
        run: () => {
          onClose();
          navigate('/account');
        },
      },
      ...(user?.systemRole === 'admin'
        ? [
            {
              id: 'go-admin',
              section: 'Navigation',
              label: 'Admin Console',
              sublabel: 'System overview, users, moderation & audit logs',
              icon: <ShieldCheck className="h-4 w-4 text-brand" />,
              run: () => {
                onClose();
                navigate('/admin');
              },
            },
          ]
        : []),
      {
        id: 'open-shortcuts',
        section: 'Utilities',
        label: t('action.shortcuts'),
        sublabel: 'Press ? anytime',
        icon: <Keyboard className="h-4 w-4 text-ink-secondary" />,
        run: () => {
          onClose();
          onOpenShortcuts();
        },
      },
      {
        id: 'toggle-lang',
        section: 'Utilities',
        label: locale === 'en' ? 'Switch language to Tiếng Việt' : 'Switch language to English',
        sublabel: `Current: ${locale.toUpperCase()}`,
        icon: <Languages className="h-4 w-4 text-ink-secondary" />,
        run: () => {
          toggleLocale();
          onClose();
        },
      },
    ];

    for (const action of actions) {
      if (
        !q ||
        action.label.toLowerCase().includes(q) ||
        (action.sublabel?.toLowerCase().includes(q) ?? false)
      ) {
        list.push(action);
      }
    }

    for (const org of orgs) {
      if (!q || org.name.toLowerCase().includes(q)) {
        list.push({
          id: `org-${org.id}`,
          section: 'Teams',
          label: org.name,
          sublabel: `${org.memberCount ?? 1} members`,
          icon: <Users className="h-4 w-4 text-ink-secondary" />,
          run: () => {
            onClose();
            navigate(`/?org=${encodeURIComponent(org.id)}`);
          },
        });
      }
    }

    const matchingDocs = docs
      .filter((d) => !q || d.title.toLowerCase().includes(q) || d.type.includes(q))
      .slice(0, 10);

    for (const doc of matchingDocs) {
      list.push({
        id: `doc-${doc.id}`,
        section: 'Documents',
        label: doc.title,
        sublabel: doc.type.toUpperCase(),
        icon: <DocTypeIcon type={doc.type} boxClassName="h-6 w-6" className="h-3.5 w-3.5" />,
        run: () => {
          onClose();
          navigate(`/doc/${doc.id}`);
        },
      });
    }

    return list;
  }, [query, docs, orgs, locale, navigate, onClose, onOpenShortcuts, t, toggleLocale]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query, items.length]);

  if (!open) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (items.length === 0 ? 0 : (prev + 1) % items.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) =>
        items.length === 0 ? 0 : (prev - 1 + items.length) % items.length,
      );
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = items[selectedIndex];
      if (target) void target.run();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-ink/35 px-4 pt-[12vh] backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full max-w-[560px] overflow-hidden rounded-xl border border-border bg-surface shadow-modal"
        onKeyDown={handleKeyDown}
        role="dialog"
        aria-modal="true"
        aria-label={t('action.commandPalette')}
      >
        <div className="flex items-center gap-2.5 border-b border-border px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-ink-tertiary" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('palette.placeholder')}
            className="w-full bg-transparent text-[14px] text-ink placeholder:text-ink-tertiary focus:outline-none"
          />
          {loading || creating ? (
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-ink-tertiary" />
          ) : (
            <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[11px] text-ink-tertiary">
              ESC
            </kbd>
          )}
        </div>

        <div className="max-h-[380px] overflow-y-auto py-1.5">
          {items.length === 0 ? (
            <p className="px-4 py-8 text-center text-[13px] text-ink-tertiary">
              {t('palette.noResults')}
            </p>
          ) : (
            items.map((item, idx) => {
              const prevSection = idx > 0 ? items[idx - 1].section : null;
              const showHeader = item.section !== prevSection;
              const active = idx === selectedIndex;
              return (
                <div key={item.id}>
                  {showHeader && (
                    <div className="px-4 pb-1 pt-2 text-[11px] font-medium text-ink-tertiary">
                      {item.section}
                    </div>
                  )}
                  <button
                    type="button"
                    onMouseEnter={() => setSelectedIndex(idx)}
                    onClick={() => void item.run()}
                    className={`flex w-full cursor-pointer items-center gap-3 px-4 py-2 text-left transition-colors ${
                      active ? 'bg-brand-soft text-brand' : 'text-ink hover:bg-muted'
                    }`}
                  >
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border bg-surface">
                      {item.icon}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13.5px] font-medium">{item.label}</span>
                      {item.sublabel && (
                        <span className="block truncate text-[11.5px] text-ink-tertiary">
                          {item.sublabel}
                        </span>
                      )}
                    </span>
                  </button>
                </div>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between border-t border-border bg-muted/60 px-4 py-2 text-[11.5px] text-ink-tertiary">
          <span>↑↓ Navigate · Enter Select</span>
          <span>Cmd/Ctrl + K</span>
        </div>
      </div>
    </div>
  );
}
