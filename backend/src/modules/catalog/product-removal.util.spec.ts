import { In, Not } from 'typeorm';
import { AdCampaignCharge } from '../../core/entities/ad-campaign-charge.entity';
import { DailyOffer } from '../../core/entities/daily-offer.entity';
import { FeaturedVideo, FeaturedVideoStatus } from '../../core/entities/featured-video.entity';
import { OrderItem } from '../../core/entities/order-item.entity';
import { ProductLike } from '../../core/entities/product-like.entity';
import { Product, ProductStatus } from '../../core/entities/product.entity';
import { Review } from '../../core/entities/review.entity';
import { AdStatus, SponsoredProduct } from '../../core/entities/sponsored-product.entity';
import { VideoUploadCharge } from '../../core/entities/video-upload-charge.entity';
import { Wishlist } from '../../core/entities/wishlist.entity';
import { removeProduct } from './product-removal.util';

const makeManager = (hasOrders: boolean) => ({
  exists: jest.fn().mockResolvedValue(hasOrders),
  update: jest.fn().mockResolvedValue({ affected: 1 }),
  delete: jest.fn().mockResolvedValue({ affected: 1 }),
});

describe('removeProduct', () => {
  describe('when the product appears on an order', () => {
    it('archives it and deletes nothing', async () => {
      const manager = makeManager(true);

      await expect(removeProduct(manager as never, 'prod-1')).resolves.toEqual({
        result: 'archived',
      });

      expect(manager.exists).toHaveBeenCalledWith(OrderItem, { where: { productId: 'prod-1' } });
      expect(manager.update).toHaveBeenCalledWith(
        Product,
        { id: 'prod-1' },
        expect.objectContaining({
          status: ProductStatus.ARCHIVED,
          isSponsored: false,
          sponsoredUntil: null,
        }),
      );
      expect(manager.delete).not.toHaveBeenCalled();
    });

    it('switches off its offers, sponsored campaigns and featured videos', async () => {
      const manager = makeManager(true);

      await removeProduct(manager as never, 'prod-1');

      expect(manager.update).toHaveBeenCalledWith(
        DailyOffer,
        { productId: 'prod-1', isActive: true },
        { isActive: false },
      );
      expect(manager.update).toHaveBeenCalledWith(
        SponsoredProduct,
        { productId: 'prod-1', status: In([AdStatus.PENDING, AdStatus.ACTIVE, AdStatus.PAUSED]) },
        { status: AdStatus.CANCELLED },
      );
      expect(manager.update).toHaveBeenCalledWith(
        FeaturedVideo,
        { productId: 'prod-1', status: Not(FeaturedVideoStatus.EXPIRED) },
        { status: FeaturedVideoStatus.EXPIRED },
      );
    });

    it('keeps updatedAt unchanged so the monthly video allowance is not affected', async () => {
      const manager = makeManager(true);

      await removeProduct(manager as never, 'prod-1');

      const [, , changes] = manager.update.mock.calls.find(([entity]) => entity === Product);
      expect(changes.updatedAt()).toBe('"updatedAt"');
    });
  });

  describe('when no order references the product', () => {
    it('deletes it after clearing likes, wishlist entries and reviews', async () => {
      const manager = makeManager(false);

      await expect(removeProduct(manager as never, 'prod-1')).resolves.toEqual({
        result: 'deleted',
      });

      expect(manager.delete.mock.calls).toEqual([
        [ProductLike, { productId: 'prod-1' }],
        [Wishlist, { productId: 'prod-1' }],
        [Review, { productId: 'prod-1' }],
        [Product, { id: 'prod-1' }],
      ]);
      expect(manager.update).not.toHaveBeenCalled();
    });
  });

  it.each([true, false])('never touches billing rows (has orders: %s)', async (hasOrders) => {
    const manager = makeManager(hasOrders);

    await removeProduct(manager as never, 'prod-1');

    const written = [...manager.update.mock.calls, ...manager.delete.mock.calls].map(
      ([entity]) => entity,
    );
    expect(written).not.toContain(AdCampaignCharge);
    expect(written).not.toContain(VideoUploadCharge);
    expect(written).not.toContain(OrderItem);
  });
});
