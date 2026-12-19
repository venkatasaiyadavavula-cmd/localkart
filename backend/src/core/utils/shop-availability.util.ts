import { SelectQueryBuilder } from 'typeorm';
import { Shop, ShopStatus } from '../entities/shop.entity';

/** One shared policy: approved shops alone are visible to customers and may accept new orders. */
export function shopOrderableAndVisibleWhere(): { status: ShopStatus } {
  return { status: ShopStatus.APPROVED };
}

export function isShopOrderableAndVisible(shop: Pick<Shop, 'status'> | null | undefined): boolean {
  return shop?.status === shopOrderableAndVisibleWhere().status;
}

/** Query-builder counterpart for all customer discovery/search SQL paths. */
export function applyShopOrderableAndVisible<T>(query: SelectQueryBuilder<T>, alias: string) {
  const condition = `${alias}.status = :${alias}OrderableStatus`;
  const params = { [`${alias}OrderableStatus`]: shopOrderableAndVisibleWhere().status };
  return query.expressionMap.wheres.length
    ? query.andWhere(condition, params)
    : query.where(condition, params);
}
