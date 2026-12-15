import type { Shop } from '../../core/entities/shop.entity';
import type { ShopProfileDto } from './dto/shop-profile.dto';

const SIGNIFICANT_FIELDS = [
  'name', 'address', 'city', 'state', 'pincode', 'contactPhone', 'contactEmail',
  'latitude', 'longitude', 'fssaiLicense', 'gstNumber', 'panCard',
  'fssaiDocumentUrl', 'gstDocumentUrl', 'panDocumentUrl', 'shopPhotoUrl',
] as const;

function equal(a: unknown, b: unknown): boolean {
  if (a == null || a === '') return b == null || b === '';
  if (typeof a === 'number' || typeof b === 'number') return Number(a) === Number(b);
  return a === b;
}

/** Minor delivery/description/hour edits should not lock an approved seller out of the dashboard. */
export function shopUpdateRequiresReapproval(dto: ShopProfileDto, shop: Shop): boolean {
  return SIGNIFICANT_FIELDS.some((field) => Object.prototype.hasOwnProperty.call(dto, field) && dto[field] !== undefined && !equal(dto[field], shop[field]));
}
