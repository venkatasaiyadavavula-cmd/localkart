'use client';

import { useRef, useState } from 'react';
import { FileText, Image as ImageIcon, Loader2, Upload, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import { getApiErrorMessage } from '@/lib/api/errors';
import { SELLER_DOCUMENT_ACCEPT, uploadMediaFile, validateMediaFile, type MediaUploadProgress } from '@/lib/utils/media';
import { MediaUploadProgress as UploadProgress } from '@/components/forms/media-upload-progress';

function isPdfUrl(url: string) {
  return /\.pdf(?:\?|$)/i.test(url);
}

export function SellerDocumentUploadField({
  label,
  hint,
  value,
  onChange,
  accept = SELLER_DOCUMENT_ACCEPT,
  disabled,
  photoOnly = false,
  onUploadingChange,
}: {
  label: string;
  hint?: string;
  value?: string;
  onChange: (url: string | undefined) => void;
  accept?: string;
  disabled?: boolean;
  photoOnly?: boolean;
  onUploadingChange?: (uploading: boolean) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<MediaUploadProgress | null>(null);

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const kind = photoOnly ? 'image' : 'document';
    const validation = validateMediaFile(file, kind);
    if (validation) { setError(validation); return; }

    setError(null);
    setProgress(null);
    setIsUploading(true);
    onUploadingChange?.(true);
    try {
      const url = await uploadMediaFile(file, 'seller-document', { kind, onProgress: setProgress });
      onChange(url);
    } catch (failure) {
      setError(getApiErrorMessage(failure, 'Could not upload the file. Please try again.', 'document'));
    } finally {
      setIsUploading(false);
      onUploadingChange?.(false);
    }
  };

  const showImagePreview = value && !isPdfUrl(value);

  return (
    <div className="space-y-2">
      <Label>{label}</Label>
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      <input
        ref={inputRef}
        type="file"
        className="hidden"
        accept={accept}
        aria-label={label}
        disabled={disabled || isUploading}
        onChange={handleFile}
      />

      {value ? (
        <div className="flex items-start gap-3 rounded-lg border p-3">
          {showImagePreview ? (
            <img src={value} alt="" className="h-20 w-20 rounded-md object-cover border" />
          ) : (
            <div className="flex h-20 w-20 items-center justify-center rounded-md border bg-muted">
              <FileText className="h-8 w-8 text-muted-foreground" />
            </div>
          )}
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-green-700">Document uploaded</p>
            <p className="text-xs text-muted-foreground truncate">{value}</p>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="mt-1 h-8 text-destructive"
              disabled={disabled || isUploading}
              onClick={() => { onChange(undefined); setError(null); }}
            >
              <X className="mr-1 h-3 w-3" />
              Remove
            </Button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={disabled || isUploading}
          className={cn(
            'flex w-full cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-muted-foreground/30 p-6 transition-colors hover:border-primary/50 hover:bg-primary/5',
            (disabled || isUploading) && 'pointer-events-none opacity-60',
          )}
        >
          {isUploading ? <Loader2 className="h-8 w-8 animate-spin text-primary" /> : <Upload className="h-8 w-8 text-muted-foreground" />}
          <span className="mt-2 text-sm font-medium">{isUploading ? 'Uploading…' : 'Upload file'}</span>
          <span className="mt-1 text-xs text-muted-foreground">{photoOnly ? 'JPG, PNG, WebP or GIF' : 'JPG, PNG, WebP, GIF or PDF'} · max 50 MB</span>
        </button>
      )}

      {value ? (
        <Button type="button" variant="outline" size="sm" disabled={disabled || isUploading} onClick={() => inputRef.current?.click()}>
          {isUploading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ImageIcon className="mr-2 h-4 w-4" />}
          {isUploading ? 'Replacing…' : 'Replace file'}
        </Button>
      ) : null}
      <UploadProgress progress={progress} error={error} label={label} />
    </div>
  );
}
