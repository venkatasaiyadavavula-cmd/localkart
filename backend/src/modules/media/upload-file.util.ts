import { BadRequestException } from '@nestjs/common';

const GENERAL_MIMES = new Set([
  'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf',
  'video/mp4', 'video/quicktime',
]);
const EXTENSION_MIMES: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', pdf: 'application/pdf',
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime',
};
const MIME_EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'application/pdf': 'pdf',
  'video/mp4': 'mp4', 'video/quicktime': 'mov',
};

export function normalizeGeneralUploadMime(mimetype: string, filename: string): string | null {
  const mime = (mimetype || '').toLowerCase().split(';', 1)[0].trim();
  const ext = filename.split('.').pop()?.toLowerCase() ?? '';
  if (!mime || mime === 'application/octet-stream' || mime === 'binary/octet-stream') return EXTENSION_MIMES[ext] ?? null;
  if (mime === 'image/jpg' || mime === 'image/pjpeg') return 'image/jpeg';
  if (mime === 'image/x-png') return 'image/png';
  if (mime === 'application/x-pdf') return 'application/pdf';
  if (mime === 'video/x-m4v') return 'video/mp4';
  return GENERAL_MIMES.has(mime) ? mime : null;
}

export function generalUploadExtension(filename: string, mimetype: string): string {
  const ext = filename.split('.').pop()?.toLowerCase() ?? '';
  return EXTENSION_MIMES[ext] === mimetype ? ext : MIME_EXTENSIONS[mimetype] ?? 'bin';
}

export function acceptGeneralUpload(file: { mimetype: string; originalname: string }, cb: (error: Error | null, accept: boolean) => void): void {
  const mime = normalizeGeneralUploadMime(file.mimetype, file.originalname);
  if (!mime) {
    cb(new BadRequestException('Invalid file type. Use JPG, PNG, WebP, GIF, PDF, MP4 or MOV.'), false);
    return;
  }
  file.mimetype = mime;
  cb(null, true);
}
