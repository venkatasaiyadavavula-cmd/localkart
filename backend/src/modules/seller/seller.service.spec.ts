import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { SellerService } from './seller.service';
import { Shop, ShopStatus } from '../../core/entities/shop.entity';
import { User } from '../../core/entities/user.entity';
import { Product } from '../../core/entities/product.entity';
import { Order } from '../../core/entities/order.entity';

describe('SellerService shop location', () => {
  let service: SellerService;

  const execute = jest.fn().mockResolvedValue({ affected: 1 });
  const queryBuilder = {
    update: jest.fn().mockReturnThis(),
    set: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    execute,
  };

  const shopRepository = {
    findOne: jest.fn(),
    create: jest.fn((data) => ({ id: 'shop-1', ...data })),
    save: jest.fn(async (shop) => shop),
    createQueryBuilder: jest.fn(() => queryBuilder),
  };

  const userRepository = {
    findOne: jest.fn(),
    save: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SellerService,
        { provide: getRepositoryToken(Shop), useValue: shopRepository },
        { provide: getRepositoryToken(User), useValue: userRepository },
        { provide: getRepositoryToken(Product), useValue: {} },
        { provide: getRepositoryToken(Order), useValue: {} },
      ],
    }).compile();

    service = module.get(SellerService);
    jest.clearAllMocks();
  });

  const profile = {
    name: 'Test Shop',
    address: '123 Main St',
    city: 'Kadapa',
    state: 'Andhra Pradesh',
    pincode: '516001',
    contactPhone: '+919876543210',
    latitude: 14.4673,
    longitude: 78.8242,
  };

  it('createShop sets location via query builder, not repository.create()', async () => {
    shopRepository.findOne
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null);
    userRepository.findOne.mockResolvedValue({ id: 'owner-1', role: 'seller' });

    await service.createShop('owner-1', profile as any);

    const createArg = shopRepository.create.mock.calls[0][0];
    expect(createArg.location).toBeUndefined();
    expect(shopRepository.createQueryBuilder).toHaveBeenCalled();
    expect(queryBuilder.set).toHaveBeenCalledWith(
      expect.objectContaining({
        latitude: profile.latitude,
        longitude: profile.longitude,
        location: expect.any(Function),
      }),
    );
    expect(queryBuilder.set.mock.calls[0][0].location()).toBe(
      `ST_SetSRID(ST_MakePoint(${profile.longitude}, ${profile.latitude}), 4326)`,
    );
    expect(execute).toHaveBeenCalled();
  });

  it('updateShop sets location via query builder when coordinates provided', async () => {
    shopRepository.findOne.mockResolvedValue({
      id: 'shop-1',
      ownerId: 'owner-1',
      status: ShopStatus.APPROVED,
    });

    await service.updateShop('owner-1', profile as any);

    expect(shopRepository.createQueryBuilder).toHaveBeenCalled();
    expect(queryBuilder.where).toHaveBeenCalledWith('id = :id', { id: 'shop-1' });
    expect(execute).toHaveBeenCalled();
  });

  it('does not reapprove an unchanged or minor shop edit', async () => {
    shopRepository.findOne.mockResolvedValue({ ...profile, id: 'shop-1', status: ShopStatus.APPROVED });
    const result = await service.updateShop('owner-1', { ...profile, description: 'Updated description' } as any);
    expect(result.status).toBe(ShopStatus.APPROVED);
  });

  it('resets an approved shop only for significant changes and never unsuspends it', async () => {
    shopRepository.findOne.mockResolvedValue({ ...profile, id: 'shop-1', status: ShopStatus.APPROVED });
    const changed = await service.updateShop('owner-1', { ...profile, address: '456 Different Street' } as any);
    expect(changed.status).toBe(ShopStatus.PENDING);
    shopRepository.findOne.mockResolvedValue({ ...profile, id: 'shop-1', status: ShopStatus.SUSPENDED });
    const suspended = await service.updateShop('owner-1', { ...profile, address: '456 Different Street' } as any);
    expect(suspended.status).toBe(ShopStatus.SUSPENDED);
  });

  it('createShop appends numeric suffix when base slug is taken', async () => {
    shopRepository.findOne
      .mockResolvedValueOnce(null) // no existing shop for owner
      .mockResolvedValueOnce({ id: 'other-shop', slug: 'test-shop' }) // base slug taken
      .mockResolvedValueOnce(null); // test-shop-2 free
    userRepository.findOne.mockResolvedValue({ id: 'owner-1', role: 'seller' });

    await service.createShop('owner-1', profile as any);

    expect(shopRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({ slug: 'test-shop-2' }),
    );
  });
});
