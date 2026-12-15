'use client';

import { Progress } from '@/components/ui/progress';
import type { MediaUploadProgress } from '@/lib/utils/media';

export function MediaUploadProgress({ progress, error, label }: {
  progress: MediaUploadProgress | null;
  error?: string | null;
  label: string;
}) {
  if (!progress && !error) return null;
  const value = progress?.percent ?? 0;
  const stage = progress?.stage === 'storage' ? 'Saving to storage…' : progress?.stage === 'complete' ? 'Upload complete' : 'Uploading…';
  const count = progress?.total && progress.total > 1 ? ` (${(progress.index ?? 0) + 1}/${progress.total})` : '';
  return (
    <div className="space-y-1" aria-live="polite">
      {progress && progress.stage !== 'complete' && !error ? (
        <>
          <p className="text-xs text-muted-foreground">{label}: {stage}{count} {value}%</p>
          <Progress value={value} aria-label={`${label} upload progress`} />
        </>
      ) : null}
      {error ? <p role="alert" className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}
