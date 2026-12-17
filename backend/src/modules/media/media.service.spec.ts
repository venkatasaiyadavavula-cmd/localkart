import { MediaService } from './media.service';
import { getSignedUploadUrl, putObjectBuffer } from '../../config/storage.config';
import { SubscriptionPlan, SubscriptionStatus } from '../../core/entities/subscription.entity';
import { VIDEO_CHARGE_PER_UPLOAD } from '../../core/constants/video-upload-pricing';

jest.mock('../../config/storage.config', () => ({
  getPublicObjectUrl: jest.fn((key: string) => `https://example.test/${key}`),
  getSignedUploadUrl: jest.fn(),
  putObjectBuffer: jest.fn().mockResolvedValue(undefined),
  getSignedViewUrl: jest.fn(),
}));

const file = {
  originalname: 'clip.mp4',
  mimetype: 'video/mp4',
  size: 1024,
  buffer: Buffer.from('fake'),
} as Express.Multer.File;

describe('MediaService video pricing', () => {
  const mediaQueue = { add: jest.fn().mockResolvedValue({ id: 'job-1' }) };
  const shopRepo = { findOne: jest.fn() };
  const subscriptionRepo = { findOne: jest.fn() };
  const productRepo = { createQueryBuilder: jest.fn() };
  const videoUploadChargeRepo = {
    create: jest.fn((data) => data),
    save: jest.fn().mockResolvedValue({ id: 'charge-1' }),
  };

  let service: MediaService;
  let andWhere: jest.Mock;
  let getCount: jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    andWhere = jest.fn().mockReturnThis();
    getCount = jest.fn().mockResolvedValue(0);
    productRepo.createQueryBuilder.mockReturnValue({
      where: jest.fn().mockReturnThis(),
      andWhere,
      getCount,
    });
    shopRepo.findOne.mockResolvedValue({ id: 'shop-1', ownerId: 'seller-1' });
    subscriptionRepo.findOne.mockResolvedValue(null);

    service = new MediaService(
      mediaQueue as never,
      shopRepo as never,
      productRepo as never,
      subscriptionRepo as never,
      videoUploadChargeRepo as never,
    );
  });

  it('counts products with videos using jsonb_array_length and records Rs 25 for Starter', async () => {
    const result = await service.uploadVideo('seller-1', file, 'product-1');

    expect(VIDEO_CHARGE_PER_UPLOAD).toBe(25);
    expect(andWhere).toHaveBeenCalledWith(expect.stringContaining('jsonb_array_length'));
    expect(putObjectBuffer).toHaveBeenCalled();
    expect(result.uploadedByServer).toBe(true);
    expect(result.publicUrl).toContain('videos/shop-1/');
    expect(result.chargeAmount).toBe(25);
    expect(result.chargeMessage).toContain('Rs 25');
    expect(videoUploadChargeRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({ shopId: 'shop-1', productId: 'product-1', amount: 25, storageKey: expect.stringContaining('videos/shop-1/') }),
    );
  });

  it.each([
    { plan: SubscriptionPlan.GROWTH, count: 1, freeLimit: 2, expected: 0 },
    { plan: SubscriptionPlan.GROWTH, count: 2, freeLimit: 2, expected: 25 },
    { plan: SubscriptionPlan.GROWTH, count: 3, freeLimit: 2, expected: 25 },
    { plan: SubscriptionPlan.BUSINESS, count: 4, freeLimit: 5, expected: 0 },
    { plan: SubscriptionPlan.BUSINESS, count: 5, freeLimit: 5, expected: 25 },
    { plan: SubscriptionPlan.BUSINESS, count: 6, freeLimit: 5, expected: 25 },
  ])('$plan with $count prior uploads charges Rs $expected', async ({ plan, count, freeLimit, expected }) => {
    subscriptionRepo.findOne.mockResolvedValue({ plan, status: SubscriptionStatus.ACTIVE });
    getCount.mockResolvedValue(count);

    const upload = await service.uploadVideo('seller-1', file);
    const stats = await service.getVideoStats('seller-1');

    expect(upload).toMatchObject({ chargeAmount: expected, monthlyCount: count + 1, freeLimit, isWithinFreeLimit: expected === 0 });
    expect(stats).toMatchObject({ plan, freeLimit, monthlyCount: count, chargePerVideo: 25, nextVideoCharge: expected, nextVideoIsFree: expected === 0 });
    if (expected === 0) {
      expect(upload.chargeMessage).toContain('Free video');
      expect(videoUploadChargeRepo.save).not.toHaveBeenCalled();
    } else {
      expect(upload.chargeMessage).toContain('Rs 25');
      expect(videoUploadChargeRepo.save).toHaveBeenCalledWith(expect.objectContaining({ amount: 25 }));
    }
  });

  it('does not charge when video storage fails and returns an actionable error', async () => {
    (putObjectBuffer as jest.Mock).mockRejectedValueOnce(new Error('sensitive storage detail'));
    await expect(service.uploadVideo('seller-1', file)).rejects.toMatchObject({ status: 503, message: 'Could not save the video to file storage. Please try again.' });
    expect(videoUploadChargeRepo.save).not.toHaveBeenCalled();
    expect(mediaQueue.add).not.toHaveBeenCalled();
  });

  it('does not expose signing failures for general file uploads', async () => {
    (getSignedUploadUrl as jest.Mock).mockRejectedValueOnce(new Error('sensitive storage detail'));
    const photo = { originalname: 'photo.jpg', mimetype: 'image/jpeg', size: 512 } as Express.Multer.File;
    await expect(service.uploadFile('seller-1', photo)).rejects.toMatchObject({ status: 503, message: 'Could not prepare file storage. Please try again.' });
  });

  it('still returns publicUrl when transcode queue is unavailable', async () => {
    mediaQueue.add.mockRejectedValueOnce(new Error('Redis down'));
    const result = await service.uploadVideo('seller-1', file);
    expect(result.publicUrl).toBeTruthy();
    expect(result.uploadedByServer).toBe(true);
    expect(result.chargeAmount).toBe(25);
  });
});
