import { useState, type FormEvent } from 'react';
import { MailCheck, RefreshCw } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';

export interface VerifyEmailModalProps {
  open: boolean;
  onClose: () => void;
}

export function VerifyEmailModal({ open, onClose }: VerifyEmailModalProps) {
  const { user, devVerification, verifyEmail, resendVerification } = useAuth();
  const { toast } = useToast();

  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleaned = code.replace(/\s+/g, '');
    if (!/^\d{6}$/.test(cleaned)) {
      setError('Enter the 6-digit verification code.');
      return;
    }

    setSubmitting(true);
    try {
      await verifyEmail({ email: user?.email, code: cleaned });
      setCode('');
      toast({ tone: 'success', title: 'Email verified' });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid verification code.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResend = async () => {
    setResending(true);
    setError(null);
    try {
      const res = await resendVerification(user?.email);
      if (res.alreadyVerified) {
        toast({ tone: 'success', title: 'Email is already verified' });
        onClose();
      } else {
        toast({ tone: 'info', title: 'New verification code sent' });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not resend code.');
    } finally {
      setResending(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Verify your email"
      description={
        user?.email
          ? `Enter the 6-digit verification code sent to ${user.email}.`
          : 'Enter the 6-digit verification code sent to your email.'
      }
      size="sm"
    >
      <div className="flex flex-col gap-4">
        {devVerification && (
          <div className="rounded-md border border-border bg-brand-soft px-3.5 py-2.5 text-[13px] text-ink">
            <div className="flex items-center gap-1.5 font-semibold text-brand">
              <MailCheck className="h-4 w-4" strokeWidth={1.75} />
              <span>Local mail preview</span>
            </div>
            <p className="mt-1 text-ink-secondary">
              Your 6-digit code:{' '}
              <span className="font-mono font-bold tracking-wider text-ink">
                {devVerification.code}
              </span>
            </p>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-sm bg-danger-soft px-3 py-2 text-[13px] font-medium text-danger"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
          <Input
            label="6-digit verification code"
            placeholder="123456"
            inputMode="numeric"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            autoFocus
          />

          <div className="flex items-center justify-between border-t border-border pt-4">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              loading={resending}
              onClick={handleResend}
            >
              <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>Resend code</span>
            </Button>

            <div className="flex items-center gap-2">
              <Button type="button" variant="secondary" size="sm" onClick={onClose}>
                Later
              </Button>
              <Button type="submit" variant="primary" size="sm" loading={submitting}>
                Verify email
              </Button>
            </div>
          </div>
        </form>
      </div>
    </Modal>
  );
}
