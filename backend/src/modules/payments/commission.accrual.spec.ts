import { CommissionService } from './commission.service';
import { CommissionBill, CommissionBillStatus } from '../../core/entities/commission-bill.entity';
import { OrderStatus, PaymentStatus } from '../../core/entities/order.entity';

function makeService(orderRows: any[] = []) {
  const orderRepo: any = {
    find: jest.fn(async ({ where, relations }: any) => {
      let found = orderRows.filter((row) => row.status === where.status);
      if (where.shopId) found = found.filter((row) => row.shopId === where.shopId);
      if (where.paymentStatus?._type === 'not') found = found.filter((row) => row.paymentStatus !== where.paymentStatus._value);
      if (where.billedInCommissionBillId?._type === 'isNull') found = found.filter((row) => !row.billedInCommissionBillId);
      if (where.deliveredAt?._type === 'between') {
        const [start, end] = where.deliveredAt._value;
        found = found.filter((row) => row.deliveredAt >= start && row.deliveredAt <= end);
      }
      if (relations) return found;
      return found;
    }),
  };
  const billRepo: any = { find: jest.fn() };
  const shopRepo: any = {};
  const service = new CommissionService(billRepo, orderRepo, shopRepo, {} as any, {} as any);
  return { service, orderRepo, billRepo };
}

describe('shared unbilled delivered-order accrual query', () => {
  const shopId = 'shop-1';
  const delivered = (id: string, amount: number, extra: Record<string, unknown> = {}) => ({
    id, shopId, status: OrderStatus.DELIVERED, paymentStatus: PaymentStatus.PAID,
    commissionAmount: amount, deliveredAt: new Date('2026-12-10T10:00:00+05:30'),
    ...extra,
  });

  it('includes carried-over delivered orders; excludes cancelled/rejected/returned/refunded and already billed rows', async () => {
    const { service, orderRepo } = makeService([
      delivered('a', 12, { deliveredAt: new Date('2026-11-20T10:00:00+05:30') }),
      delivered('b', 12),
      { ...delivered('cancelled', 12), status: OrderStatus.CANCELLED },
      { ...delivered('rejected', 12), status: OrderStatus.REJECTED },
      { ...delivered('returned', 12), status: OrderStatus.RETURNED },
      delivered('refunded', 12, { paymentStatus: PaymentStatus.REFUNDED }),
      delivered('already-billed', 50, { billedInCommissionBillId: 'bill-1' }),
    ]);

    await expect(service.getAccruedCommissionForShop(shopId)).resolves.toMatchObject({ orderCount: 2, commissionAmount: 24, nextBillDate: expect.any(String) });
    const { where } = orderRepo.find.mock.calls[0][0];
    expect(where).toMatchObject({ shopId, status: OrderStatus.DELIVERED });
    expect(where.paymentStatus._value).toBe(PaymentStatus.REFUNDED);
    expect(where.billedInCommissionBillId._type).toBe('isNull');
    expect(where.deliveredAt).toBeUndefined();
  });

  it('reduces immediately when a delivered order is returned or refunded', async () => {
    const rows = [delivered('a', 12), delivered('b', 12), delivered('c', 12)];
    const { service } = makeService(rows);
    await expect(service.getAccruedCommissionForShop(shopId)).resolves.toMatchObject({ orderCount: 3, commissionAmount: 36 });

    rows[0].status = OrderStatus.RETURNED;
    rows[1].paymentStatus = PaymentStatus.REFUNDED;
    await expect(service.getAccruedCommissionForShop(shopId)).resolves.toMatchObject({ orderCount: 1, commissionAmount: 12 });
  });

  it('lists only overdue bills and pending bills due today or earlier in the admin at-risk list', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-18T00:05:00+05:30'));
    try {
      const bills = [
        { id: 'past-pending', shopId, billDate: '2026-12-11', status: CommissionBillStatus.PENDING, commissionAmount: 36, fineAmount: 175, videoUploadFees: 0, adCampaignFees: 0, daysOverdue: 0, shop: { name: 'A', owner: { name: 'Seller A', phone: '+919000000001' } } },
        { id: 'today-pending', shopId, billDate: '2026-12-18', status: CommissionBillStatus.PENDING, commissionAmount: 12, fineAmount: 0, videoUploadFees: 0, adCampaignFees: 0, daysOverdue: 0, shop: { name: 'B', owner: { name: 'Seller B', phone: '+919000000002' } } },
        { id: 'future-pending', shopId, billDate: '2026-12-25', status: CommissionBillStatus.PENDING, commissionAmount: 20, fineAmount: 0, videoUploadFees: 0, adCampaignFees: 0, daysOverdue: 0, shop: { name: 'C', owner: { name: 'Seller C', phone: '+919000000003' } } },
        { id: 'paid', shopId, billDate: '2026-12-18', status: CommissionBillStatus.PAID, commissionAmount: 20, fineAmount: 0, videoUploadFees: 0, adCampaignFees: 0, daysOverdue: 0, shop: { name: 'D', owner: { name: 'Seller D', phone: '+919000000004' } } },
      ];
      const { service, billRepo } = makeService();
      billRepo.find.mockResolvedValue(bills.filter((bill) =>
        bill.status === CommissionBillStatus.OVERDUE ||
        (bill.status === CommissionBillStatus.PENDING && bill.billDate <= '2026-12-18')));

      const result = await service.getAtRiskCommissionBills();
      expect(result.map((bill) => bill.id)).toEqual(['past-pending', 'today-pending']);
      expect(result[0]).toMatchObject({ shopName: 'A', sellerPhone: '+919000000001', amount: 211, fineAmount: 175, daysOverdue: 7 });
      expect(billRepo.find.mock.calls[0][0].where).toHaveLength(2);
    } finally {
      jest.useRealTimers();
    }
  });
});
