import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Not } from 'typeorm';
import { OrderItem } from '../../core/entities/order-item.entity';
import { Product, ProductCategoryType, ProductStatus } from '../../core/entities/product.entity';
import { ShopStatus } from '../../core/entities/shop.entity';
import { CatalogService } from './catalog.service';

const notArchived = Not(ProductStatus.ARCHIVED);

function setup() {
  const manager = {
    findOne: jest.fn().mockResolvedValue({ id: 'prod-1', shopId: 'shop-1' }),
    exists: jest.fn().mockResolvedValue(false),
    update: jest.fn(),
    delete: jest.fn(),
  };
  const productRepository = {
    manager: { transaction: jest.fn(async (work) => work(manager)) },
    findOne: jest.fn().mockResolvedValue(null),
    findAndCount: jest.fn().mockResolvedValue([[], 0]),
    count: jest.fn().mockResolvedValue(0),
    create: jest.fn((data) => ({ ...data, id: 'prod-new' })),
    save: jest.fn(async (product) => product),
    increment: jest.fn(),
  };
  const shopRepository = {
    findOne: jest
      .fn()
      .mockResolvedValue({ id: 'shop-1', ownerId: 'seller-1', status: ShopStatus.APPROVED }),
  };
  const subscriptionRepository = { findOne: jest.fn().mockResolvedValue(null) };
  const variantService = { listByProductId: jest.fn().mockResolvedValue([]) };
  const service = new CatalogService(
    productRepository as never,
    {} as never,
    shopRepository as never,
    subscriptionRepository as never,
    variantService as never,
  );
  return { service, manager, productRepository, shopRepository };
}

describe('CatalogService.deleteProduct', () => {
  it("locks the seller's own, not yet archived, product before deciding", async () => {
    const { service, manager } = setup();

    await expect(service.deleteProduct('seller-1', 'prod-1')).resolves.toEqual({
      result: 'deleted',
    });

    expect(manager.findOne).toHaveBeenCalledWith(Product, {
      where: { id: 'prod-1', shopId: 'shop-1', status: notArchived },
      lock: { mode: 'pessimistic_write' },
    });
    expect(manager.findOne.mock.invocationCallOrder[0]).toBeLessThan(
      manager.exists.mock.invocationCallOrder[0],
    );
  });

  it('reports "archived" for a product with orders', async () => {
    const { service, manager } = setup();
    manager.exists.mockResolvedValue(true);

    await expect(service.deleteProduct('seller-1', 'prod-1')).resolves.toEqual({
      result: 'archived',
    });

    expect(manager.exists).toHaveBeenCalledWith(OrderItem, { where: { productId: 'prod-1' } });
    expect(manager.delete).not.toHaveBeenCalled();
  });

  it("changes nothing for another shop's, a missing or an already archived product", async () => {
    const { service, manager } = setup();
    manager.findOne.mockResolvedValue(null);

    await expect(service.deleteProduct('seller-1', 'prod-1')).rejects.toBeInstanceOf(
      NotFoundException,
    );

    expect(manager.update).not.toHaveBeenCalled();
    expect(manager.delete).not.toHaveBeenCalled();
  });

  it('rejects a user without a shop', async () => {
    const { service, shopRepository, productRepository } = setup();
    shopRepository.findOne.mockResolvedValue(null);

    await expect(service.deleteProduct('nobody', 'prod-1')).rejects.toBeInstanceOf(
      ForbiddenException,
    );

    expect(productRepository.manager.transaction).not.toHaveBeenCalled();
  });
});

describe('CatalogService with archived products', () => {
  it('leaves them out of the seller product list, including searches', async () => {
    const { service, productRepository } = setup();

    await service.getSellerProducts('seller-1', { search: 'rice' });

    expect(productRepository.findAndCount).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ shopId: 'shop-1', status: notArchived }),
      }),
    );
  });

  it('does not count them against the plan limit', async () => {
    const { service, productRepository } = setup();

    await service.getSellerProductLimit('seller-1');

    expect(productRepository.count).toHaveBeenCalledWith({
      where: { shopId: 'shop-1', status: notArchived },
    });
  });

  it('lets the seller reuse the name of an archived product', async () => {
    const { service, productRepository } = setup();
    productRepository.findOne.mockImplementation(async ({ where }) =>
      where.id === 'prod-new' ? { id: 'prod-new', shopId: 'shop-1' } : null,
    );

    await service.createProduct('seller-1', {
      name: 'Rice',
      price: 50,
      stock: 1,
      categoryType: ProductCategoryType.GROCERIES,
    });

    expect(productRepository.count).toHaveBeenCalledWith({
      where: { shopId: 'shop-1', status: notArchived },
    });
    expect(productRepository.findOne).toHaveBeenCalledWith({
      where: { shopId: 'shop-1', name: 'Rice', status: notArchived },
    });
  });

  it.each([
    [
      'viewed by the seller',
      (service: CatalogService) => service.getSellerProductById('seller-1', 'prod-1'),
    ],
    [
      'edited',
      (service: CatalogService) => service.updateProduct('seller-1', 'prod-1', { stock: 3 }),
    ],
  ])('cannot be %s', async (_label, action) => {
    const { service, productRepository } = setup();

    await expect(action(service)).rejects.toBeInstanceOf(NotFoundException);

    expect(productRepository.findOne).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'prod-1', shopId: 'shop-1', status: notArchived } }),
    );
    expect(productRepository.save).not.toHaveBeenCalled();
  });
});

describe('CatalogService.getProductBySlug view count', () => {
  it('increments only the counter, so a public read cannot overwrite a newer status', async () => {
    const { service, productRepository } = setup();
    productRepository.findOne.mockResolvedValue({
      id: 'prod-1',
      viewCount: 4,
      status: ProductStatus.APPROVED,
      shop: { id: 'shop-1', status: ShopStatus.APPROVED },
    });

    const product = await service.getProductBySlug('rice');

    expect(product.viewCount).toBe(5);
    expect(productRepository.increment).toHaveBeenCalledWith({ id: 'prod-1' }, 'viewCount', 1);
    expect(productRepository.save).not.toHaveBeenCalled();
  });
});
