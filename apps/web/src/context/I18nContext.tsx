import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { Languages } from 'lucide-react';

export type Locale = 'en' | 'vi';

const STORAGE_KEY = 'collabstudio_locale';

const DICTIONARY: Record<Locale, Record<string, string>> = {
  en: {
    'nav.workspace': 'Workspace',
    'nav.personal': 'Personal',
    'nav.teams': 'Teams',
    'nav.all': 'All Documents',
    'nav.owned': 'Owned by Me',
    'nav.shared': 'Shared with Me',
    'nav.recent': 'Recent',
    'nav.starred': 'Starred',
    'nav.trash': 'Trash',
    'nav.folders': 'Folders',
    'nav.account': 'Account settings',
    'nav.signOut': 'Sign out',
    'action.new': 'New',
    'action.import': 'Import .md/.txt',
    'action.search': 'Search files…',
    'action.share': 'Share',
    'action.comments': 'Comments',
    'action.chat': 'Chat',
    'action.history': 'History',
    'action.export': 'Export',
    'action.saveTemplate': 'Save as template',
    'action.shortcuts': 'Keyboard shortcuts',
    'action.commandPalette': 'Command palette',
    'notifications.title': 'Notifications',
    'notifications.markAll': 'Mark all read',
    'notifications.empty': 'You are all caught up.',
    'comments.title': 'Comments',
    'comments.open': 'Open',
    'comments.resolved': 'Resolved',
    'comments.placeholder': 'Add a comment… Use @username to notify',
    'comments.reply': 'Reply',
    'comments.resolve': 'Resolve',
    'comments.reopen': 'Reopen',
    'comments.empty': 'No comments yet. Start a review thread below.',
    'sessions.title': 'Active sessions',
    'sessions.subtitle': 'Devices currently signed in to your CollabStudio account.',
    'sessions.current': 'Current device',
    'sessions.revoke': 'Revoke',
    'sessions.revokeOthers': 'Sign out other devices',
    'deleteAccount.title': 'Delete account',
    'deleteAccount.subtitle':
      'Permanently deletes your account and every file you own, including files you shared with others. To keep a shared file, transfer its ownership first. Messages and comments you left in other people\'s files stay, shown as "Deleted user".',
    'deleteAccount.action': 'Delete my account',
    'deleteAccount.username': 'Type your username to confirm',
    'deleteAccount.password': 'Password',
    'deleteAccount.cancel': 'Cancel',
    'deleteAccount.done': 'Account deleted',
    'share.expiration': 'Link expiration',
    'share.never': 'Never expires',
    'share.24h': '24 hours',
    'share.7d': '7 days',
    'share.30d': '30 days',
    'share.password': 'Password protection',
    'share.passwordPlaceholder': 'Set optional link password…',
    'share.removePassword': 'Remove password',
    'templates.custom': 'Your custom templates',
    'templates.saveTitle': 'Save as reusable template',
    'palette.placeholder': 'Search documents, switch teams, or run a command…',
    'palette.noResults': 'No matching commands or documents.',
    'shortcuts.title': 'Keyboard shortcuts',
    'lang.label': 'Language',
  },
  vi: {
    'nav.workspace': 'Không gian làm việc',
    'nav.personal': 'Cá nhân',
    'nav.teams': 'Nhóm / Tổ chức',
    'nav.all': 'Tất cả tài liệu',
    'nav.owned': 'Của tôi',
    'nav.shared': 'Chia sẻ với tôi',
    'nav.recent': 'Gần đây',
    'nav.starred': 'Đã gắn sao',
    'nav.trash': 'Thùng rác',
    'nav.folders': 'Thư mục',
    'nav.account': 'Cài đặt tài khoản',
    'nav.signOut': 'Đăng xuất',
    'action.new': 'Tạo mới',
    'action.import': 'Nhập .md/.txt',
    'action.search': 'Tìm tài liệu...',
    'action.share': 'Chia sẻ',
    'action.comments': 'Bình luận',
    'action.chat': 'Trò chuyện',
    'action.history': 'Lịch sử',
    'action.export': 'Xuất tệp',
    'action.saveTemplate': 'Lưu làm mẫu',
    'action.shortcuts': 'Phím tắt',
    'action.commandPalette': 'Bảng lệnh nhanh',
    'notifications.title': 'Thông báo',
    'notifications.markAll': 'Đọc tất cả',
    'notifications.empty': 'Không có thông báo mới.',
    'comments.title': 'Bình luận',
    'comments.open': 'Đang mở',
    'comments.resolved': 'Đã giải quyết',
    'comments.placeholder': 'Viết bình luận… Gõ @username để nhắc tên',
    'comments.reply': 'Trả lời',
    'comments.resolve': 'Hoàn tất',
    'comments.reopen': 'Mở lại',
    'comments.empty': 'Chưa có bình luận nào. Tạo luồng góp ý bên dưới.',
    'sessions.title': 'Phiên đăng nhập đang hoạt động',
    'sessions.subtitle': 'Các thiết bị hiện đang đăng nhập vào tài khoản CollabStudio của bạn.',
    'sessions.current': 'Thiết bị này',
    'sessions.revoke': 'Thu hồi',
    'sessions.revokeOthers': 'Đăng xuất các thiết bị khác',
    'deleteAccount.title': 'Xóa tài khoản',
    'deleteAccount.subtitle':
      'Xóa vĩnh viễn tài khoản và mọi tệp bạn sở hữu, kể cả tệp đã chia sẻ cho người khác. Muốn giữ tệp chung, hãy chuyển quyền sở hữu trước. Tin nhắn và bình luận của bạn trong tệp của người khác vẫn còn, dưới tên "Deleted user".',
    'deleteAccount.action': 'Xóa tài khoản của tôi',
    'deleteAccount.username': 'Nhập tên đăng nhập để xác nhận',
    'deleteAccount.password': 'Mật khẩu',
    'deleteAccount.cancel': 'Hủy',
    'deleteAccount.done': 'Đã xóa tài khoản',
    'share.expiration': 'Thời hạn liên kết',
    'share.never': 'Không hết hạn',
    'share.24h': '24 giờ',
    'share.7d': '7 ngày',
    'share.30d': '30 ngày',
    'share.password': 'Mật khẩu bảo vệ liên kết',
    'share.passwordPlaceholder': 'Đặt mật khẩu tuỳ chọn…',
    'share.removePassword': 'Gỡ mật khẩu',
    'templates.custom': 'Mẫu tự tạo của bạn',
    'templates.saveTitle': 'Lưu thành mẫu dùng lại',
    'palette.placeholder': 'Tìm tài liệu, chuyển nhóm hoặc chạy lệnh nhanh…',
    'palette.noResults': 'Không tìm thấy lệnh hoặc tài liệu phù hợp.',
    'shortcuts.title': 'Bảng phím tắt',
    'lang.label': 'Ngôn ngữ',
  },
};

interface I18nContextValue {
  locale: Locale;
  setLocale: (next: Locale) => void;
  toggleLocale: () => void;
  t: (key: string, fallback?: string) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

function readInitialLocale(): Locale {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'vi' || saved === 'en') return saved;
  } catch {
    // ignore storage errors
  }
  return 'en';
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(readInitialLocale);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
      document.documentElement.lang = next;
    } catch {
      // ignore
    }
  }, []);

  const toggleLocale = useCallback(() => {
    setLocale(locale === 'en' ? 'vi' : 'en');
  }, [locale, setLocale]);

  const t = useCallback(
    (key: string, fallback?: string) => {
      return DICTIONARY[locale][key] ?? DICTIONARY.en[key] ?? fallback ?? key;
    },
    [locale],
  );

  const value = useMemo(
    () => ({ locale, setLocale, toggleLocale, t }),
    [locale, setLocale, toggleLocale, t],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error('useI18n must be used within an I18nProvider');
  }
  return ctx;
}

export function LanguageToggle({ className = '' }: { className?: string }) {
  const { locale, toggleLocale } = useI18n();
  return (
    <button
      type="button"
      onClick={toggleLocale}
      title={locale === 'en' ? 'Switch to Vietnamese (Tiếng Việt)' : 'Switch to English'}
      className={`inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 text-[12px] font-medium text-ink-secondary transition-colors hover:bg-canvas-subtle hover:text-ink ${className}`}
    >
      <Languages className="h-3.5 w-3.5" />
      <span className="font-mono uppercase">{locale}</span>
    </button>
  );
}
