import { EntityManager, In, Not } from 'typeorm';
import { DailyOffer } from '../../core/entities/daily-offer.entity';
import { FeaturedVideo, FeaturedVideoStatus } from '../../core/entities/featured-video.entity';
import { OrderItem } from '../../core/entities/order-item.entity';
import { ProductLike } from '../../core/entities/product-like.entity';
import { Product, ProductStatus } from '../../core/entities/product.entity';
import { Review } from '../../core/entities/review.entity';
import { AdStatus, SponsoredProduct } from '../../core/entities/sponsored-product.entity';
import { Wishlist } from '../../core/entities/wishlist.entity';

export type ProductRemovalResult = { result: 'deleted' | 'archived' };

/**
 * Removes a product: archives it if any order references it, so order history stays
 * intact, and deletes it otherwise. Billing rows (video upload and ad campaign charges)
 * are kept either way. Call inside a transaction that already holds a write lock on the
 * product row, so that no order can be placed between the check and the write.
 */
export async function removeProduct(
  manager: EntityManager,
  productId: string,
): Promise<ProductRemovalResult> {
  if (await manager.exists(OrderItem, { where: { productId } })) {
    await archiveProduct(manager, productId);
    return { result: 'archived' };
  }

  // product_likes has no foreign key, and no migration defines the wishlist or review
  // constraints, so do not rely on a cascade. Campaigns, offers, featured videos and
  // variants do cascade.
  await manager.delete(ProductLike, { productId });
  await manager.delete(Wishlist, { productId });
  await manager.delete(Review, { productId });
  await manager.delete(Product, { id: productId });
  return { result: 'deleted' };
}

async function archiveProduct(manager: EntityManager, productId: string): Promise<void> {
  await manager.update(
    Product,
    { id: productId },
    {
      status: ProductStatus.ARCHIVED,
      isSponsored: false,
      sponsoredUntil: null,
      // Keep the old timestamp: the monthly video allowance counts products by updatedAt.
      updatedAt: () => '"updatedAt"',
    },
  );

  await manager.update(DailyOffer, { productId, isActive: true }, { isActive: false });
  await manager.update(
    SponsoredProduct,
    { productId, status: In([AdStatus.PENDING, AdStatus.ACTIVE, AdStatus.PAUSED]) },
    { status: AdStatus.CANCELLED },
  );
  await manager.update(
    FeaturedVideo,
    { productId, status: Not(FeaturedVideoStatus.EXPIRED) },
    { status: FeaturedVideoStatus.EXPIRED },
  );
}
