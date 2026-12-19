import { ShopStatus } from '../entities/shop.entity';
import { applyShopOrderableAndVisible, isShopOrderableAndVisible } from './shop-availability.util';

describe('shared shop availability policy', () => {
  it.each([ShopStatus.PENDING, ShopStatus.REJECTED, ShopStatus.SUSPENDED])('hides and blocks %s shops', (status) => {
    expect(isShopOrderableAndVisible({ status } as any)).toBe(false);
  });

  it('allows approved shops and adds the same predicate to query builders', () => {
    expect(isShopOrderableAndVisible({ status: ShopStatus.APPROVED } as any)).toBe(true);
    const query: any = { expressionMap: { wheres: [] }, where: jest.fn().mockReturnThis(), andWhere: jest.fn().mockReturnThis() };
    applyShopOrderableAndVisible(query, 'shop');
    expect(query.where).toHaveBeenCalledWith('shop.status = :shopOrderableStatus', { shopOrderableStatus: ShopStatus.APPROVED });
  });
});
