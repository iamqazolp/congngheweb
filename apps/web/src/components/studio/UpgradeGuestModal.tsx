import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { UpgradeGuestRequestSchema } from '@collabstudio/shared';
import { useAuth } from '@/context/AuthContext';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';

export interface UpgradeGuestModalProps {
  open: boolean;
  onClose: () => void;
  onUpgraded?: () => void;
}

export function UpgradeGuestModal({ open, onClose, onUpgraded }: UpgradeGuestModalProps) {
  const { user, upgradeGuest } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();

  const [displayName, setDisplayName] = useState(
    user?.displayName && !user.displayName.startsWith('Guest #') ? user.displayName : '',
  );
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFieldErrors({});
    setFormError(null);

    const parsed = UpgradeGuestRequestSchema.safeParse({
      displayName,
      username,
      email,
      password,
    });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? '');
        if (key && !next[key]) next[key] = issue.message;
      }
      setFieldErrors(next);
      return;
    }

    setSubmitting(true);
    try {
      const res = await upgradeGuest(parsed.data);
      toast({
        tone: 'info',
        title: 'Verification code sent',
        description: 'Enter the 6-digit code sent to your email to finish saving your account.',
      });
      onClose();
      if (res.verificationRequired) {
        navigate(`/verify-email?email=${encodeURIComponent(res.email ?? parsed.data.email.trim())}`, {
          replace: true,
        });
      } else {
        onUpgraded?.();
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not upgrade account.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Create account to save your work"
      description="All documents, folders, and edits from this guest session will stay intact."
      size="md"
    >
      {formError && (
        <div
          role="alert"
          className="mb-4 rounded-sm bg-danger-soft px-3 py-2 text-[13px] font-medium text-danger"
        >
          {formError}
        </div>
      )}

      <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
        <Input
          label="Display name"
          placeholder="Alex Morgan"
          value={displayName}
          onChange={(e) => setDisplayName(e.target.value)}
          error={fieldErrors.displayName}
          autoFocus
        />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label="Username"
            placeholder="alex.morgan"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            error={fieldErrors.username}
          />
          <Input
            label="Email"
            type="email"
            placeholder="alex@gmail.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            error={fieldErrors.email}
          />
        </div>
        <Input
          label="Password"
          type="password"
          placeholder="At least 8 characters"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={fieldErrors.password}
        />

        <div className="flex items-center justify-end gap-2 border-t border-border pt-4">
          <Button type="button" variant="secondary" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" size="sm" loading={submitting}>
            Save account
          </Button>
        </div>
      </form>
    </Modal>
  );
}
