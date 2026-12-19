import { ModerationService } from './moderation.service';
import { ShopStatus, ShopSuspensionReason } from '../../core/entities/shop.entity';
import { CommissionBillStatus } from '../../core/entities/commission-bill.entity';

describe('manual shop suspension reasons', () => {
  const shop = { id: 'shop-1', ownerId: 'owner-1', status: ShopStatus.APPROVED, suspensionReason: null, suspendedAt: null, suspensionNote: null, owner: { id: 'owner-1' } } as any;
  const shops: any = { findOne: jest.fn(), save: jest.fn(async (row) => row) };
  const audits: any = { save: jest.fn(async (row) => row) };
  const bills: any = { find: jest.fn() };
  const notifications: any = { sendSellerNotification: jest.fn() };
  let service: ModerationService;

  beforeEach(() => {
    Object.assign(shop, { status: ShopStatus.APPROVED, suspensionReason: null, suspensionNote: null });
    jest.clearAllMocks();
    shops.findOne.mockResolvedValue(shop);
    service = new ModerationService(shops, {} as any, notifications, audits, bills);
  });

  it('stores the selected reason and seller note in shop and audit row', async () => {
    await service.suspendShop('shop-1', ShopSuspensionReason.ADMIN, 'admin-1', 'Please contact support.');
    expect(shop.suspensionReason).toBe(ShopSuspensionReason.ADMIN);
    expect(shop.suspensionNote).toBe('Please contact support.');
    expect(audits.save).toHaveBeenCalledWith(expect.objectContaining({ reason: ShopSuspensionReason.ADMIN, note: 'Please contact support.' }));
  });

  it('blocks the commission reason if no unpaid amount exists and permits it when a bill is due', async () => {
    bills.find.mockResolvedValue([]);
    await expect(service.suspendShop('shop-1', ShopSuspensionReason.COMMISSION_OVERDUE, 'admin-1'))
      .rejects.toThrow('There is nothing to pay for this shop. Choose “Other (admin must reopen)” instead.');
    expect(shops.save).not.toHaveBeenCalled();

    bills.find.mockResolvedValue([{ status: CommissionBillStatus.PENDING, commissionAmount: 200, fineAmount: 0, videoUploadFees: 0, adCampaignFees: 0 }]);
    await service.suspendShop('shop-1', ShopSuspensionReason.COMMISSION_OVERDUE, 'admin-1');
    expect(shop.suspensionReason).toBe(ShopSuspensionReason.COMMISSION_OVERDUE);
  });
});
