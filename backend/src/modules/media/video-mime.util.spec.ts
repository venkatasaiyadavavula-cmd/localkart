import { normalizeVideoMime } from './video-mime.util';

describe('normalizeVideoMime', () => {
  it('accepts standard video mime types', () => {
    expect(normalizeVideoMime('video/mp4', 'clip.mp4')).toBe('video/mp4');
  });

  it('infers mime from extension when browser sends octet-stream', () => {
    expect(normalizeVideoMime('application/octet-stream', 'promo.MOV')).toBe('video/quicktime');
    expect(normalizeVideoMime('', 'clip.webm')).toBe('video/webm');
  });

  it('rejects unknown types and explicit non-video MIME even with a video extension', () => {
    expect(normalizeVideoMime('image/jpeg', 'photo.jpg')).toBeNull();
    expect(normalizeVideoMime('text/plain', 'clip.mp4')).toBeNull();
  });

  it('normalizes Android video aliases and MIME parameters', () => {
    expect(normalizeVideoMime('video/avi', 'clip.avi')).toBe('video/x-msvideo');
    expect(normalizeVideoMime('video/x-m4v', 'clip.m4v')).toBe('video/mp4');
    expect(normalizeVideoMime('video/mp4; codecs=avc1', 'clip.mp4')).toBe('video/mp4');
  });
});
