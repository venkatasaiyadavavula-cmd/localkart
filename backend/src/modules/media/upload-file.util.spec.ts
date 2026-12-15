import { acceptGeneralUpload, generalUploadExtension, normalizeGeneralUploadMime } from './upload-file.util';
import { BULK_UPLOAD_BYTES, GENERAL_UPLOAD_BYTES, VIDEO_UPLOAD_BYTES, uploadSizeMessage } from '../../core/utils/upload-limits';

describe('seller upload file contracts', () => {
  it('accepts seller PDFs and normalizes Android generic MIME types', () => {
    expect(normalizeGeneralUploadMime('application/pdf', 'certificate.pdf')).toBe('application/pdf');
    expect(normalizeGeneralUploadMime('application/octet-stream', 'certificate.PDF')).toBe('application/pdf');
    expect(normalizeGeneralUploadMime('', 'storefront.JPEG')).toBe('image/jpeg');
    expect(normalizeGeneralUploadMime('image/jpg', 'photo.jpg')).toBe('image/jpeg');
    expect(normalizeGeneralUploadMime('image/heic', 'photo.heic')).toBeNull();
  });

  it('mutates Multer MIME for a PDF and gives a specific rejection for unsupported files', () => {
    const pdf = { mimetype: 'application/octet-stream', originalname: 'document.pdf' };
    const accepted = jest.fn();
    acceptGeneralUpload(pdf, accepted);
    expect(pdf.mimetype).toBe('application/pdf');
    expect(accepted).toHaveBeenCalledWith(null, true);
    const rejected = jest.fn();
    acceptGeneralUpload({ mimetype: 'image/svg+xml', originalname: 'image.svg' }, rejected);
    expect(rejected).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('JPG, PNG, WebP, GIF, PDF') }), false);
  });

  it('uses a MIME-derived extension when Android omits it', () => {
    expect(generalUploadExtension('document', 'application/pdf')).toBe('pdf');
    expect(generalUploadExtension('photo.JPEG', 'image/jpeg')).toBe('jpeg');
  });

  it('keeps route limits and 413 messages distinct', () => {
    expect(GENERAL_UPLOAD_BYTES).toBe(50 * 1024 * 1024);
    expect(VIDEO_UPLOAD_BYTES).toBe(200 * 1024 * 1024);
    expect(BULK_UPLOAD_BYTES).toBe(5 * 1024 * 1024);
    expect(uploadSizeMessage('/api/v1/media/upload')).toContain('50 MB');
    expect(uploadSizeMessage('/api/v1/media/upload-video')).toContain('200 MB');
    expect(uploadSizeMessage('/api/v1/catalog/seller/bulk-upload')).toContain('5 MB');
  });
});
