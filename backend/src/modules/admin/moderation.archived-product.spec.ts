import { BadRequestException } from '@nestjs/common';
import { ProductStatus } from '../../core/entities/product.entity';
import { ModerationService } from './moderation.service';

describe('ModerationService and archived products', () => {
  it.each([
    ['approve', (service: ModerationService) => service.approveProduct('prod-1')],
    ['reject', (service: ModerationService) => service.rejectProduct('prod-1', 'Blurry photo')],
  ])('refuses to %s a product the seller removed', async (_label, moderate) => {
    const shopRepository = { increment: jest.fn() };
    const productRepository = {
      findOne: jest
        .fn()
        .mockResolvedValue({ id: 'prod-1', status: ProductStatus.ARCHIVED, shop: {} }),
      save: jest.fn(),
    };
    const notifications = { sendSellerNotification: jest.fn() };
    const service = new ModerationService(
      shopRepository as never,
      productRepository as never,
      notifications as never,
    );

    await expect(moderate(service)).rejects.toBeInstanceOf(BadRequestException);

    expect(productRepository.save).not.toHaveBeenCalled();
    expect(shopRepository.increment).not.toHaveBeenCalled();
    expect(notifications.sendSellerNotification).not.toHaveBeenCalled();
  });
});
