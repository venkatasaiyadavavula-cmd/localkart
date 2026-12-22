import { BadRequestException } from '@nestjs/common';
import { CartService } from './cart.service';
import { ShopStatus } from '../../core/entities/shop.entity';
import { ProductStatus } from '../../core/entities/product.entity';

const item = { productId: 'product-1', shopId: 'shop-1', shopName: 'Test', name: 'Rice', price: 10, quantity: 1, image: null, maxQuantity: 5 };
function makeCartService(shopStatus: ShopStatus) {
  const redis: any = { get: jest.fn().mockResolvedValue(JSON.stringify([item])), setex: jest.fn(), del: jest.fn() };
  const product = { id: item.productId, shopId: item.shopId, name: item.name, price: 10, stock: 5, status: ProductStatus.APPROVED, shop: { id: item.shopId, ownerId: 'seller-1', status: shopStatus, name: 'Test' } };
  const products: any = { find: jest.fn().mockResolvedValue([product]), findOne: jest.fn().mockResolvedValue(product) };
  const shops: any = { findOne: jest.fn() };
  const users: any = { findOne: jest.fn().mockResolvedValue({ id: 'customer-1', role: 'customer' }) };
  return { service: new CartService(redis, products, shops, users), redis, products, product };
}

describe('CartService shared shop visibility and orderability', () => {
  it('marks persisted cart entries unavailable when a shop becomes suspended', async () => {
    const { service } = makeCartService(ShopStatus.SUSPENDED);
    const cart = await service.getCart('customer-1');
    expect(cart.items[0].shopOrderableAndVisible).toBe(false);
  });

  it('rejects adding and checking out products from a suspended shop', async () => {
    const { service } = makeCartService(ShopStatus.SUSPENDED);
    await expect(service.addToCart('customer-1', { productId: item.productId, quantity: 1 } as any))
      .rejects.toThrow(new BadRequestException('Shop is not currently accepting orders'));
    const validateSpy = jest.spyOn(service, 'getCart').mockResolvedValue({ items: [{ ...item, shopOrderableAndVisible: false, productAvailable: true }], totalAmount: 10, totalItems: 1 });
    await expect(service.validateCartForCheckout('customer-1'))
      .rejects.toThrow(new BadRequestException('Shop for Rice is not accepting orders'));
    validateSpy.mockRestore();
  });
});

describe('CartService product availability', () => {
  it('marks an approved product as available', async () => {
    const { service } = makeCartService(ShopStatus.APPROVED);
    const cart = await service.getCart('customer-1');
    expect(cart.items[0].productAvailable).toBe(true);
  });

  it('marks an archived product unavailable and refuses to check it out', async () => {
    const { service, product } = makeCartService(ShopStatus.APPROVED);
    product.status = ProductStatus.ARCHIVED;

    const cart = await service.getCart('customer-1');

    expect(cart.items[0].productAvailable).toBe(false);
    await expect(service.validateCartForCheckout('customer-1'))
      .rejects.toThrow(new BadRequestException('Product Rice is no longer available'));
  });

  it('marks a deleted product unavailable', async () => {
    const { service, products } = makeCartService(ShopStatus.APPROVED);
    products.find.mockResolvedValue([]);

    const cart = await service.getCart('customer-1');

    expect(cart.items[0].productAvailable).toBe(false);
  });
});
