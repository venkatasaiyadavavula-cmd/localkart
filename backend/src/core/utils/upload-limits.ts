export const GENERAL_UPLOAD_BYTES = 50 * 1024 * 1024;
export const VIDEO_UPLOAD_BYTES = 200 * 1024 * 1024;
export const BULK_UPLOAD_BYTES = 5 * 1024 * 1024;

export function uploadSizeMessage(path: string): string | undefined {
  if (path.endsWith('/media/upload-video')) return 'This video is too large. The maximum is 200 MB per video.';
  if (path.endsWith('/media/upload')) return 'This file is too large. The maximum is 50 MB per file.';
  if (path.endsWith('/catalog/seller/bulk-upload')) return 'This spreadsheet is too large. The maximum is 5 MB.';
  return undefined;
}
