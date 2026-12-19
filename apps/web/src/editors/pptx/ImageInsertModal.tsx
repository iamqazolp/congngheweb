import { useState, type ChangeEvent, type FormEvent } from 'react';
import { ImagePlus, Link2, Upload, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';

const MAX_FILE_BYTES = 2 * 1024 * 1024; // 2 MB keeps Yjs state lean

export interface ImageInsertModalProps {
  open: boolean;
  onClose: () => void;
  onInsert: (payload: { src: string; alt: string }) => void;
}

export function ImageInsertModal({ open, onClose, onInsert }: ImageInsertModalProps) {
  const [url, setUrl] = useState('');
  const [alt, setAlt] = useState('');
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const resetAndClose = () => {
    setUrl('');
    setAlt('');
    setError(null);
    onClose();
  };

  const handleUrlSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = url.trim();
    if (!trimmed) {
      setError('Enter an image URL or upload a file.');
      return;
    }
    if (!/^https?:\/\//i.test(trimmed) && !trimmed.startsWith('data:image/')) {
      setError('URL must start with https://, http://, or be a valid image data URI.');
      return;
    }
    onInsert({ src: trimmed, alt: alt.trim() || 'Slide image' });
    resetAndClose();
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    setError(null);
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Please select a PNG, JPG, GIF, WebP, or SVG image file.');
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setError('Image is larger than 2 MB. Compress it before embedding in the deck.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onInsert({ src: reader.result, alt: alt.trim() || file.name });
        resetAndClose();
      }
    };
    reader.onerror = () => setError('Failed to read the selected image file.');
    reader.readAsDataURL(file);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Insert image"
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/35 p-4"
      onClick={resetAndClose}
    >
      <div
        className="w-full max-w-md rounded-lg border border-border bg-surface shadow-lg"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
          <div className="flex items-center gap-2">
            <ImagePlus className="h-4 w-4 text-pptx" />
            <h2 className="text-[16px] font-semibold text-ink">Insert Image</h2>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            aria-label="Close modal"
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-sm text-ink-tertiary hover:bg-muted hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleUrlSubmit} className="p-5">
          <label className="mb-3 block">
            <span className="mb-1 flex items-center gap-1.5 text-[12px] font-medium text-ink-secondary">
              <Link2 className="h-3.5 w-3.5" /> Image URL
            </span>
            <input
              type="url"
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
                setError(null);
              }}
              placeholder="https://example.com/diagram.png"
              className="h-9 w-full rounded-sm border border-border bg-surface px-3 text-[13px] text-ink placeholder:text-ink-tertiary focus:border-brand focus:outline-none"
            />
          </label>

          <label className="mb-4 block">
            <span className="mb-1 block text-[12px] font-medium text-ink-secondary">
              Alt text (optional)
            </span>
            <input
              type="text"
              value={alt}
              onChange={(e) => setAlt(e.target.value)}
              placeholder="Describe the image"
              className="h-9 w-full rounded-sm border border-border bg-surface px-3 text-[13px] text-ink placeholder:text-ink-tertiary focus:border-brand focus:outline-none"
            />
          </label>

          <div className="border-t border-border pt-4">
            <label className="flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-sm border border-dashed border-border-strong bg-canvas text-[13px] font-medium text-ink-secondary transition-colors hover:bg-muted hover:text-ink">
              <Upload className="h-4 w-4" />
              Upload local image (max 2 MB)
              <input
                type="file"
                accept="image/*"
                onChange={handleFileChange}
                className="hidden"
              />
            </label>
          </div>

          {error && (
            <p className="mt-3 text-[12px] font-medium text-danger" role="alert">
              {error}
            </p>
          )}

          <div className="mt-5 flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={resetAndClose}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" type="submit">
              Insert Image
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
