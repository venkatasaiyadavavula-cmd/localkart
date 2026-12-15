'use client';

import { useRef, useState } from 'react';
import { getApiErrorMessage } from '@/lib/api/errors';
import { uploadMediaFiles, type MediaKind, type MediaUploadProgress } from '@/lib/utils/media';

/** Keeps successful file URLs so retrying a product save does not re-upload (or re-charge) videos. */
export function useMediaUpload(kind: MediaKind) {
  const cache = useRef(new Map<File, string>());
  const [progress, setProgress] = useState<MediaUploadProgress | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const upload = async (files: File[]) => {
    if (!files.length) return [];
    setIsUploading(true);
    setError(null);
    setProgress({ percent: 0, stage: 'uploading' });
    try {
      const urls = await uploadMediaFiles(files, undefined, { kind, cache: cache.current, onProgress: setProgress });
      return urls;
    } catch (failure) {
      setError(getApiErrorMessage(failure, kind === 'video' ? 'Video upload failed. Please try again.' : 'Photo upload failed. Please try again.'));
      throw failure;
    } finally {
      setIsUploading(false);
    }
  };

  return {
    upload,
    progress,
    error,
    isUploading,
    forget: (file: File) => { cache.current.delete(file); },
  };
}
