import { NotFoundException } from '@nestjs/common';
import { Not } from 'typeorm';
import { ProductStatus } from '../../core/entities/product.entity';
import { WishlistService } from './wishlist.service';

function setup() {
  const wishlistRepo = {
    find: jest.fn().mockResolvedValue([]),
    findOne: jest.fn().mockResolvedValue(null),
    create: jest.fn((data) => data),
    save: jest.fn(),
    remove: jest.fn(),
  };
  const productRepo = { exists: jest.fn().mockResolvedValue(false) };
  return {
    service: new WishlistService(wishlistRepo as never, productRepo as never),
    wishlistRepo,
    productRepo,
  };
}

describe('WishlistService and archived products', () => {
  it('leaves archived products out of the wishlist', async () => {
    const { service, wishlistRepo } = setup();

    await service.getWishlist('customer-1');

    expect(wishlistRepo.find).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 'customer-1', product: { status: Not(ProductStatus.ARCHIVED) } },
      }),
    );
  });

  it('does not add an archived product', async () => {
    const { service, wishlistRepo, productRepo } = setup();
    productRepo.exists.mockResolvedValue(true);

    await expect(service.toggle('customer-1', 'prod-1')).rejects.toBeInstanceOf(NotFoundException);

    expect(productRepo.exists).toHaveBeenCalledWith({
      where: { id: 'prod-1', status: ProductStatus.ARCHIVED },
    });
    expect(wishlistRepo.save).not.toHaveBeenCalled();
  });

  it('still adds a product that is not archived', async () => {
    const { service, wishlistRepo } = setup();

    await expect(service.toggle('customer-1', 'prod-1')).resolves.toEqual({ added: true });

    expect(wishlistRepo.save).toHaveBeenCalledWith({ userId: 'customer-1', productId: 'prod-1' });
  });

  it('still lets a customer remove an entry whose product was archived', async () => {
    const { service, wishlistRepo, productRepo } = setup();
    wishlistRepo.findOne.mockResolvedValue({ id: 'wish-1' });
    productRepo.exists.mockResolvedValue(true);

    await expect(service.toggle('customer-1', 'prod-1')).resolves.toEqual({ added: false });

    expect(wishlistRepo.remove).toHaveBeenCalledWith({ id: 'wish-1' });
  });
});
