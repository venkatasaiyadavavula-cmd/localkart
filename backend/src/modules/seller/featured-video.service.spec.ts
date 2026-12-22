import { FeaturedVideoService } from './featured-video.service';
import { ProductStatus } from '../../core/entities/product.entity';
import { Not } from 'typeorm';
import { FEATURED_VIDEO_PRICE } from './ad-packages';

describe('FeaturedVideoService.getActiveFeaturedVideos', () => {
  it('never returns a video of an archived product', async () => {
    const featuredRepo = {
      update: jest.fn().mockResolvedValue({ affected: 0 }),
      find: jest.fn().mockResolvedValue([]),
    };
    const service = new FeaturedVideoService(
      featuredRepo as never,
      {} as never,
      {} as never,
      {} as never,
    );

    await service.getActiveFeaturedVideos();

    expect(featuredRepo.find).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ product: { status: Not(ProductStatus.ARCHIVED) } }),
      }),
    );
  });
});

describe('FeaturedVideoService.promoteVideo', () => {
  it('records a ₹29 accrual when featuring a video', async () => {
    const shop = { id: 'shop-1', ownerId: 'owner-1' };
    const product = {
      id: 'prod-1',
      shopId: shop.id,
      status: ProductStatus.APPROVED,
      videos: ['https://cdn.test/v.mp4'],
    };

    const featuredRepo = {
      findOne: jest.fn().mockResolvedValue(null),
      create: jest.fn((data) => ({ id: 'fv-1', ...data })),
      save: jest.fn(async (data) => data),
    };
    const productRepo = { findOne: jest.fn().mockResolvedValue(product) };
    const shopRepo = { findOne: jest.fn().mockResolvedValue(shop) };
    const adChargeRepo = {
      create: jest.fn((data) => data),
      save: jest.fn().mockResolvedValue({ id: 'charge-1' }),
    };

    const service = new FeaturedVideoService(
      featuredRepo as never,
      productRepo as never,
      shopRepo as never,
      adChargeRepo as never,
    );

    const result = await service.promoteVideo('owner-1', product.id);
    expect(result.message).toContain('₹29');

    expect(adChargeRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        shopId: shop.id,
        amount: FEATURED_VIDEO_PRICE,
        productId: product.id,
        featuredVideoId: 'fv-1',
      }),
    );
  });

  it('shows the current upload fee when the product has no video', async () => {
    const shop = { id: 'shop-1', ownerId: 'owner-1' };
    const product = { id: 'prod-1', shopId: shop.id, status: ProductStatus.APPROVED, videos: [] };
    const service = new FeaturedVideoService(
      {} as never,
      { findOne: jest.fn().mockResolvedValue(product) } as never,
      { findOne: jest.fn().mockResolvedValue(shop) } as never,
      {} as never,
    );

    await expect(service.promoteVideo('owner-1', product.id)).rejects.toThrow('Rs 25 per video after your plan’s free allowance');
  });
});
