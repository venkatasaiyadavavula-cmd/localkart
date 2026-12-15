import axios, { type AxiosProgressEvent } from 'axios';
import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api/errors';
import { unwrapApiData } from '@/lib/utils/api';

interface UploadResponse {
  uploadUrl?: string;
  publicUrl: string;
  key: string;
  fileType?: string;
  uploadedByServer?: boolean;
  chargeMessage?: string;
}

export type MediaKind = 'image' | 'video' | 'document';
export type MediaUploadStage = 'uploading' | 'storage' | 'complete';
export interface MediaUploadProgress {
  percent: number;
  stage: MediaUploadStage;
  file?: File;
  index?: number;
  total?: number;
}

export interface MediaUploadOptions {
  kind?: MediaKind;
  onProgress?: (progress: MediaUploadProgress) => void;
  cache?: Map<File, string>;
}

export const MAX_IMAGE_BYTES = 50 * 1024 * 1024;
export const MAX_DOCUMENT_BYTES = 50 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 200 * 1024 * 1024;
export const MAX_BULK_BYTES = 5 * 1024 * 1024;
export const PRODUCT_IMAGE_ACCEPT = 'image/*';
export const PRODUCT_VIDEO_ACCEPT = 'video/*';
export const SELLER_DOCUMENT_ACCEPT = 'image/*,.pdf,application/pdf';

const IMAGE_MIME_BY_EXTENSION: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif',
};
const VIDEO_MIME_BY_EXTENSION: Record<string, string> = {
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', avi: 'video/x-msvideo', webm: 'video/webm',
};
const IMAGE_MIMES = new Set(Object.values(IMAGE_MIME_BY_EXTENSION));
const VIDEO_MIMES = new Set(Object.values(VIDEO_MIME_BY_EXTENSION));
const VIDEO_EXTENSIONS = /\.(mp4|mov|webm|avi|mkv|m4v)$/i;

function extension(file: File): string {
  return file.name.split('.').pop()?.toLowerCase() ?? '';
}

export function isVideoFile(file: File): boolean {
  return file.type.toLowerCase().startsWith('video/') || VIDEO_EXTENSIONS.test(file.name);
}

export function normalizeMediaMime(file: File): string {
  const mime = file.type.toLowerCase().split(';', 1)[0].trim();
  const ext = extension(file);
  if (!mime || mime === 'application/octet-stream' || mime === 'binary/octet-stream') {
    return IMAGE_MIME_BY_EXTENSION[ext] ?? VIDEO_MIME_BY_EXTENSION[ext] ?? (ext === 'pdf' ? 'application/pdf' : mime);
  }
  if (mime === 'image/jpg' || mime === 'image/pjpeg') return 'image/jpeg';
  if (mime === 'image/x-png') return 'image/png';
  if (mime === 'application/x-pdf') return 'application/pdf';
  if (mime === 'video/x-m4v') return 'video/mp4';
  if (mime === 'video/avi' || mime === 'video/msvideo') return 'video/x-msvideo';
  if (mime.startsWith('video/') && VIDEO_MIME_BY_EXTENSION[ext]) return VIDEO_MIME_BY_EXTENSION[ext];
  return mime;
}

export function validateMediaFile(file: File, kind: MediaKind): string | null {
  if (file.size === 0) return 'The selected file is empty. Choose another file.';
  const mime = normalizeMediaMime(file);
  if (kind === 'video') {
    if (!VIDEO_MIMES.has(mime)) return 'Unsupported video format. Use MP4, M4V, MOV, AVI or WebM.';
    if (file.size > MAX_VIDEO_BYTES) return 'This video is too large. The maximum is 200 MB per video.';
  } else if (kind === 'image') {
    if (!IMAGE_MIMES.has(mime)) return 'Unsupported photo format. Use JPG, PNG, WebP or GIF.';
    if (file.size > MAX_IMAGE_BYTES) return 'This photo is too large. The maximum is 50 MB per photo.';
  } else {
    if (!IMAGE_MIMES.has(mime) && mime !== 'application/pdf') return 'Unsupported document format. Use JPG, PNG, WebP, GIF or PDF.';
    if (file.size > MAX_DOCUMENT_BYTES) return 'This document is too large. The maximum is 50 MB per file.';
  }
  return null;
}

/** Returns only valid selections, with one actionable message per invalid file. */
export function selectMediaFiles(files: File[], kind: MediaKind): { files: File[]; errors: string[] } {
  const selected: File[] = [];
  const errors: string[] = [];
  for (const file of files) {
    const error = validateMediaFile(file, kind);
    if (error) errors.push(`${file.name}: ${error}`);
    else selected.push(file);
  }
  return { files: selected, errors };
}

function percent(value: AxiosProgressEvent): number | undefined {
  const total = value.total ?? 0;
  return total > 0 ? Math.min(100, Math.round((value.loaded / total) * 100)) : undefined;
}

function report(options: MediaUploadOptions, value: number, stage: MediaUploadStage) {
  options.onProgress?.({ percent: Math.min(100, Math.max(0, value)), stage });
}

function fileWithMime(file: File, mime: string): File {
  if (file.type === mime || !mime) return file;
  return new File([file], file.name, { type: mime, lastModified: file.lastModified });
}

async function putFileToSignedUrl(file: File, uploadUrl: string, contentType: string, video: boolean, options: MediaUploadOptions, base: number) {
  try {
    await axios.put(uploadUrl, file, {
      headers: { 'Content-Type': contentType || file.type || 'application/octet-stream' },
      withCredentials: false,
      timeout: video ? 300_000 : 120_000,
      onUploadProgress: (event) => {
        const value = percent(event);
        if (value !== undefined) report(options, base + Math.round(value * (95 - base) / 100), 'storage');
      },
    });
  } catch (error) {
    throw new Error(getApiErrorMessage(error, 'File storage rejected the upload. Please try again.', 'storage'));
  }
}

/** Seller video pipeline: multipart to the API; Multer buffers and the service writes to S3. */
export async function uploadVideoFile(file: File, options: MediaUploadOptions = {}): Promise<string> {
  const validation = validateMediaFile(file, 'video');
  if (validation) throw new Error(validation);
  const mime = normalizeMediaMime(file);
  const formData = new FormData();
  formData.append('file', fileWithMime(file, mime));
  report(options, 0, 'uploading');

  try {
    const { data } = await apiClient.post<unknown>('/media/upload-video', formData, {
      timeout: 300_000,
      skipErrorToast: true,
      onUploadProgress: (event) => {
        const value = percent(event);
        if (value !== undefined) report(options, Math.round(value * 0.9), value === 100 ? 'storage' : 'uploading');
      },
    });
    const result = unwrapApiData<UploadResponse>(data);
    if (!result?.publicUrl) throw new Error('The server did not return a video URL. Please try again.');
    if (!result.uploadedByServer) {
      if (!result.uploadUrl) throw new Error('The server did not confirm the video upload. Please try again.');
      await putFileToSignedUrl(fileWithMime(file, mime), result.uploadUrl, result.fileType || mime, true, options, 90);
    }
    report(options, 100, 'complete');
    return result.publicUrl;
  } catch (error) {
    throw new Error(getApiErrorMessage(error, 'Video upload failed. Please try again.', 'video'));
  }
}

/** General upload: API signs the key, then the browser uploads directly to storage. */
export async function uploadMediaFile(file: File, type?: string, options: MediaUploadOptions = {}): Promise<string> {
  const kind = options.kind ?? (type === 'seller-document' ? 'document' : isVideoFile(file) ? 'video' : 'image');
  if (kind === 'video') return uploadVideoFile(file, options);
  const validation = validateMediaFile(file, kind);
  if (validation) throw new Error(validation);
  const mime = normalizeMediaMime(file);
  const uploadFile = fileWithMime(file, mime);
  const formData = new FormData();
  formData.append('file', uploadFile);
  report(options, 0, 'uploading');

  try {
    const { data } = await apiClient.post<unknown>('/media/upload', formData, {
      params: type ? { type } : undefined,
      timeout: 60_000,
      skipErrorToast: true,
      onUploadProgress: (event) => {
        const value = percent(event);
        if (value !== undefined) report(options, Math.round(value * 0.4), 'uploading');
      },
    });
    const result = unwrapApiData<UploadResponse>(data);
    if (!result?.publicUrl) throw new Error('The server did not return a file URL. Please try again.');
    if (!result.uploadUrl && !result.uploadedByServer) throw new Error('The server did not provide a file upload URL. Please try again.');
    if (result.uploadUrl) {
      report(options, 40, 'storage');
      await putFileToSignedUrl(uploadFile, result.uploadUrl, result.fileType || mime, false, options, 40);
    }
    report(options, 100, 'complete');
    return result.publicUrl;
  } catch (error) {
    throw new Error(getApiErrorMessage(error, 'File upload failed. Please try again.', kind === 'document' ? 'document' : 'upload'));
  }
}

/** Sequential uploads preserve order, bound concurrency and can reuse successful files on retry. */
export async function uploadMediaFiles(files: File[], type?: string, options: MediaUploadOptions = {}): Promise<string[]> {
  const urls: string[] = [];
  for (let index = 0; index < files.length; index++) {
    const file = files[index];
    const cached = options.cache?.get(file);
    if (cached) { urls.push(cached); continue; }
    const url = await uploadMediaFile(file, type, {
      ...options,
      onProgress: (progress) => options.onProgress?.({
        ...progress,
        file,
        index,
        total: files.length,
        percent: Math.round(((index + progress.percent / 100) / files.length) * 100),
      }),
    });
    options.cache?.set(file, url);
    urls.push(url);
  }
  return urls;
}
