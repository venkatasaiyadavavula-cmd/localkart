import { MediaService } from './media.service';
import { getSignedUploadUrl, putObjectBuffer } from '../../config/storage.config';
import { SubscriptionPlan, SubscriptionStatus } from '../../core/entities/subscription.entity';

jest.mock('../../config/storage.config', () => ({
  getPublicObjectUrl: jest.fn((key: string) => `https://example.test/${key}`),
  getSignedUploadUrl: jest.fn(),
  putObjectBuffer: jest.fn().mockResolvedValue(undefined),
  getSignedViewUrl: jest.fn(),
}));

describe('MediaService.uploadVideo', () => {
  const mediaQueue = { add: jest.fn().mockResolvedValue({ id: 'job-1' }) };
  const shopRepo = { findOne: jest.fn() };
  const subscriptionRepo = { findOne: jest.fn().mockResolvedValue(null) };
  const productRepo = { createQueryBuilder: jest.fn() };
  const videoUploadChargeRepo = {
    create: jest.fn((data) => data),
    save: jest.fn().mockResolvedValue({ id: 'charge-1' }),
  };

  let service: MediaService;
  let andWhere: jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    andWhere = jest.fn().mockReturnThis();
    productRepo.createQueryBuilder.mockReturnValue({
      where: jest.fn().mockReturnThis(),
      andWhere,
      getCount: jest.fn().mockResolvedValue(0),
    });
    shopRepo.findOne.mockResolvedValue({ id: 'shop-1', ownerId: 'seller-1' });

    service = new MediaService(
      mediaQueue as never,
      shopRepo as never,
      productRepo as never,
      subscriptionRepo as never,
      videoUploadChargeRepo as never,
    );
  });

  it('counts products with videos using jsonb_array_length (not array_length)', async () => {
    const file = {
      originalname: 'clip.mp4',
      mimetype: 'video/mp4',
      size: 1024,
      buffer: Buffer.from('fake'),
    } as Express.Multer.File;

    const result = await service.uploadVideo('seller-1', file);

    expect(andWhere).toHaveBeenCalledWith(
      expect.stringContaining('jsonb_array_length'),
    );
    expect(putObjectBuffer).toHaveBeenCalled();
    expect(result.uploadedByServer).toBe(true);
    expect(result.publicUrl).toContain('videos/shop-1/');
    expect(videoUploadChargeRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({ shopId: 'shop-1', amount: 10, storageKey: expect.stringContaining('videos/shop-1/') }),
    );
  });

  it('does not accrue a charge when the upload is within the monthly free limit', async () => {
    subscriptionRepo.findOne.mockResolvedValue({
      plan: SubscriptionPlan.GROWTH,
      status: SubscriptionStatus.ACTIVE,
    });

    const file = {
      originalname: 'clip.mp4',
      mimetype: 'video/mp4',
      size: 1024,
      buffer: Buffer.from('fake'),
    } as Express.Multer.File;

    const result = await service.uploadVideo('seller-1', file);

    expect(result.chargeAmount).toBe(0);
    expect(videoUploadChargeRepo.save).not.toHaveBeenCalled();
  });

  it('does not charge when video storage fails and returns an actionable error', async () => {
    (putObjectBuffer as jest.Mock).mockRejectedValueOnce(new Error('sensitive storage detail'));
    const file = { originalname: 'clip.mp4', mimetype: 'video/mp4', size: 512, buffer: Buffer.from('x') } as Express.Multer.File;
    await expect(service.uploadVideo('seller-1', file)).rejects.toMatchObject({ status: 503, message: 'Could not save the video to file storage. Please try again.' });
    expect(videoUploadChargeRepo.save).not.toHaveBeenCalled();
    expect(mediaQueue.add).not.toHaveBeenCalled();
  });

  it('does not expose signing failures for general file uploads', async () => {
    (getSignedUploadUrl as jest.Mock).mockRejectedValueOnce(new Error('sensitive storage detail'));
    const file = { originalname: 'photo.jpg', mimetype: 'image/jpeg', size: 512 } as Express.Multer.File;
    await expect(service.uploadFile('seller-1', file)).rejects.toMatchObject({ status: 503, message: 'Could not prepare file storage. Please try again.' });
  });

  it('still returns publicUrl when transcode queue is unavailable', async () => {
    mediaQueue.add.mockRejectedValueOnce(new Error('Redis down'));

    const file = {
      originalname: 'clip.mp4',
      mimetype: 'video/mp4',
      size: 512,
      buffer: Buffer.from('x'),
    } as Express.Multer.File;

    const result = await service.uploadVideo('seller-1', file);

    expect(result.publicUrl).toBeTruthy();
    expect(result.uploadedByServer).toBe(true);
  });
});
