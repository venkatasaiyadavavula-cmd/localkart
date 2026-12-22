import { CommissionService } from './commission.service';
import { CommissionBill, CommissionBillStatus } from '../../core/entities/commission-bill.entity';
import { Order, OrderStatus, PaymentStatus } from '../../core/entities/order.entity';
import { Shop } from '../../core/entities/shop.entity';
import { VideoUploadCharge } from '../../core/entities/video-upload-charge.entity';
import { AdCampaignCharge } from '../../core/entities/ad-campaign-charge.entity';

describe('CommissionService.generateWeeklyBillForShop', () => {
  const shopId = 'shop-1';
  const weekEndingFriday = '2025-07-18';

  function buildWeeklyService(initialBill: Record<string, unknown> | null = null) {
    let billState = initialBill
      ? { id: 'bill-existing', shopId, billDate: weekEndingFriday, ...initialBill }
      : null;

    const innerBillRepo = {
      find: jest.fn(async () => (billState ? [billState] : [])),
      findOne: jest.fn(async () => billState),
      create: jest.fn((data) => data),
      save: jest.fn(async (data) => {
        billState = { id: billState?.id ?? 'bill-new', ...data };
        return billState;
      }),
    };
    const orderRepo = {
      find: jest.fn().mockResolvedValue([]),
      update: jest.fn(async (criteria: any, _patch?: any) => ({ affected: criteria.id?._value?.length ?? 0 })),
    };
    const shopRepo = {
      findOne: jest.fn().mockResolvedValue({ id: shopId, status: 'approved' }),
    };
    const videoChargeRepo = {
      find: jest.fn().mockResolvedValue([]),
      update: jest.fn().mockResolvedValue(undefined),
    };

    const adChargeRepo = {
      find: jest.fn().mockResolvedValue([]),
      update: jest.fn().mockResolvedValue(undefined),
    };

    const manager = {
      query: jest.fn().mockResolvedValue(undefined),
      getRepository: jest.fn((entity: unknown) => {
        if (entity === CommissionBill) return innerBillRepo;
        if (entity === Order) return orderRepo;
        if (entity === VideoUploadCharge) return videoChargeRepo;
        if (entity === AdCampaignCharge) return adChargeRepo;
        if (entity === Shop) return shopRepo;
        throw new Error(`Unexpected entity ${entity}`);
      }),
    };

    const dataSource = {
      transaction: jest.fn(async (cb: (m: typeof manager) => Promise<unknown>) => cb(manager)),
    };

    const service = new CommissionService(
      { findOne: jest.fn() } as never,
      {} as never,
      {} as never,
      dataSource as never,
      { sendCommissionReminder: jest.fn() } as never,
    );

    return {
      service,
      innerBillRepo,
      orderRepo,
      videoChargeRepo,
      adChargeRepo,
      manager,
      getBill: () => billState,
    };
  }

  it('returns null when there are no delivered orders, video charges, or ad charges', async () => {
    const { service } = buildWeeklyService();
    const bill = await service.generateWeeklyBillForShop(shopId, weekEndingFriday);
    expect(bill).toBeNull();
  });

  it('bills only delivered orders: three Rs 12 commissions total Rs 36; cancellations are excluded by the query', async () => {
    const { service, orderRepo, manager } = buildWeeklyService();
    const rows = [
      { id: 'd1', totalAmount: 100, commissionAmount: 12, status: OrderStatus.DELIVERED },
      { id: 'd2', totalAmount: 100, commissionAmount: 12, status: OrderStatus.DELIVERED },
      { id: 'd3', totalAmount: 100, commissionAmount: 12, status: OrderStatus.DELIVERED },
      ...[1, 2, 3, 4].map((n) => ({
        id: `c${n}`, totalAmount: 100, commissionAmount: 12, status: OrderStatus.CANCELLED,
        cancellationReason: n === 4 ? 'SELLER_NO_RESPONSE' : 'CUSTOMER_CANCELLED',
      })),
      { id: 'rejected', totalAmount: 100, commissionAmount: 12, status: OrderStatus.REJECTED },
      { id: 'returned', totalAmount: 100, commissionAmount: 12, status: OrderStatus.RETURNED },
      { id: 'refunded', totalAmount: 100, commissionAmount: 12, status: OrderStatus.DELIVERED, paymentStatus: PaymentStatus.REFUNDED },
    ] as Order[];
    orderRepo.find.mockImplementation(async ({ where }: any) => rows.filter((row) =>
      row.status === where.status && row.paymentStatus !== PaymentStatus.REFUNDED && !(row as any).billedInCommissionBillId));
    orderRepo.update.mockImplementation(async (where: any, patch: any) => {
      for (const id of where.id._value) Object.assign(rows.find((row) => row.id === id), patch);
      return { affected: where.id._value.length } as any;
    });

    const bill = await service.generateWeeklyBillForShop(shopId, weekEndingFriday);

    expect(bill).toMatchObject({ orderCount: 3, commissionAmount: 36 });
    const query = orderRepo.find.mock.calls[0][0];
    expect(query.where.status).toBe(OrderStatus.DELIVERED);
    expect(query.where.deliveredAt._type).toBe('lessThanOrEqual');
    expect(query.where.paymentStatus._type).toBe('not');
    expect(query.where.paymentStatus._value).toBe(PaymentStatus.REFUNDED);
    expect(query.where.billedInCommissionBillId).toBeDefined();
    expect(manager.query).toHaveBeenCalledWith(
      'SELECT pg_advisory_xact_lock(hashtext($1))',
      [`commission-bill:${shopId}:${weekEndingFriday}`],
    );
    expect(orderRepo.update).toHaveBeenCalledWith(
      expect.objectContaining({ id: expect.anything(), billedInCommissionBillId: expect.anything() }),
      { billedInCommissionBillId: 'bill-new' },
    );

    const repeated = await service.generateWeeklyBillForShop(shopId, weekEndingFriday);
    expect(repeated).toMatchObject({ orderCount: 3, commissionAmount: 36 });
    expect((rows as any[]).filter((row) => row.status === OrderStatus.CANCELLED && row.billedInCommissionBillId)).toHaveLength(0);
  });

  it('reconciles legacy 18 Dec Sat–Fri bill membership before billing the 18–24 Dec window', async () => {
    const { service, orderRepo } = buildWeeklyService();
    const legacyOrders = [
      { id: 'legacy-dec-12', commissionAmount: 12, totalAmount: 100 },
      { id: 'legacy-dec-18', commissionAmount: 12, totalAmount: 100 },
    ] as Order[];
    orderRepo.find.mockResolvedValue(legacyOrders);
    const legacyBill = {
      id: 'legacy-bill-18', shopId, billDate: '2026-12-18', weekStartDate: '2026-12-12',
      orderCount: 2, commissionAmount: 24, totalOrderValue: 200,
    } as CommissionBill;

    await (service as any).linkLegacyBillOrders(orderRepo as any, legacyBill);

    expect(orderRepo.update).toHaveBeenCalledWith(
      expect.objectContaining({ id: expect.anything(), billedInCommissionBillId: expect.anything() }),
      { billedInCommissionBillId: 'legacy-bill-18' },
    );
    expect(orderRepo.find).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ shopId, status: OrderStatus.DELIVERED }),
    }));
  });

  it('creates a bill for video-only weeks and links accrual rows', async () => {
    const { service, orderRepo, videoChargeRepo, innerBillRepo } = buildWeeklyService();
    orderRepo.find.mockResolvedValue([]);
    videoChargeRepo.find.mockResolvedValue([
      { id: 'vc-1', amount: 10, shopId },
      { id: 'vc-2', amount: 10, shopId },
    ]);

    const bill = await service.generateWeeklyBillForShop(shopId, weekEndingFriday);

    expect(bill).toMatchObject({
      shopId,
      billDate: weekEndingFriday,
      orderCount: 0,
      commissionAmount: 0,
      videoUploadFees: 20,
      status: CommissionBillStatus.PENDING,
    });
    expect(videoChargeRepo.update).toHaveBeenCalledWith(
      { id: expect.anything() },
      { commissionBillId: 'bill-new' },
    );
    expect(innerBillRepo.save).toHaveBeenCalled();
  });

  it('preserves historical Rs 10 and new Rs 25 accruals when generating a bill', async () => {
    const { service, videoChargeRepo } = buildWeeklyService();
    const historical = { id: 'vc-old', amount: '10.00', shopId };
    const current = { id: 'vc-new', amount: 25, shopId };
    videoChargeRepo.find.mockResolvedValue([historical, current]);

    const bill = await service.generateWeeklyBillForShop(shopId, weekEndingFriday);

    expect(bill).toMatchObject({ videoUploadFees: 35 });
    expect(historical.amount).toBe('10.00');
    expect(current.amount).toBe(25);
    expect(videoChargeRepo.update).toHaveBeenCalledWith(
      { id: expect.anything() },
      { commissionBillId: 'bill-new' },
    );
  });

  it('sums commission, video upload fees, and ad campaign fees on the same weekly bill', async () => {
    const { service, orderRepo, videoChargeRepo, adChargeRepo } = buildWeeklyService();
    orderRepo.find.mockResolvedValue([
      {
        totalAmount: 500,
        commissionAmount: 50,
        status: OrderStatus.DELIVERED,
      },
    ]);
    videoChargeRepo.find.mockResolvedValue([{ id: 'vc-1', amount: 10, shopId }]);
    adChargeRepo.find.mockResolvedValue([{ id: 'ac-1', amount: 200, shopId }]);

    const bill = await service.generateWeeklyBillForShop(shopId, weekEndingFriday);

    expect(bill).toMatchObject({
      orderCount: 1,
      commissionAmount: 50,
      videoUploadFees: 10,
      adCampaignFees: 200,
    });
  });

  it('creates a bill when only ad campaign accruals exist', async () => {
    const { service, adChargeRepo } = buildWeeklyService();
    adChargeRepo.find.mockResolvedValue([{ id: 'ac-1', amount: 50, shopId }]);

    const bill = await service.generateWeeklyBillForShop(shopId, weekEndingFriday);

    expect(bill).toMatchObject({
      orderCount: 0,
      commissionAmount: 0,
      adCampaignFees: 50,
    });
  });

  it('does not change an unpaid bill when generate runs again with no new accruals', async () => {
    const { service, innerBillRepo, videoChargeRepo, adChargeRepo } = buildWeeklyService({
      status: CommissionBillStatus.PENDING,
      videoUploadFees: 10,
      adCampaignFees: 0,
      orderCount: 0,
      commissionAmount: 0,
      totalOrderValue: 0,
    });

    await service.generateWeeklyBillForShop(shopId, weekEndingFriday);
    await service.generateWeeklyBillForShop(shopId, weekEndingFriday);

    expect(innerBillRepo.save).not.toHaveBeenCalled();
    expect(videoChargeRepo.update).not.toHaveBeenCalled();
    expect(adChargeRepo.update).not.toHaveBeenCalled();
  });

  it('tops up an existing unpaid bill when new accruals appear later in the same week', async () => {
    const { service, adChargeRepo, getBill } = buildWeeklyService({
      status: CommissionBillStatus.PENDING,
      videoUploadFees: 10,
      adCampaignFees: 0,
      orderCount: 0,
      commissionAmount: 0,
      totalOrderValue: 0,
    });

    adChargeRepo.find.mockResolvedValue([{ id: 'ac-late', amount: 200, shopId }]);

    const bill = await service.generateWeeklyBillForShop(shopId, weekEndingFriday);

    expect(bill).toMatchObject({
      videoUploadFees: 10,
      adCampaignFees: 200,
    });
    expect(adChargeRepo.update).toHaveBeenCalledWith(
      { id: expect.anything() },
      { commissionBillId: 'bill-existing' },
    );
    expect(getBill()).toMatchObject({ adCampaignFees: 200 });
  });

  it('does not reopen a paid bill; late accruals are billed on a later generate run', async () => {
    const { service, adChargeRepo, videoChargeRepo, innerBillRepo } = buildWeeklyService({
      status: CommissionBillStatus.PAID,
      videoUploadFees: 10,
      adCampaignFees: 0,
      orderCount: 0,
      commissionAmount: 0,
      totalOrderValue: 0,
    });

    adChargeRepo.find.mockResolvedValue([{ id: 'ac-late', amount: 200, shopId }]);
    videoChargeRepo.find.mockResolvedValue([{ id: 'vc-late', amount: 25, shopId }]);

    const bill = await service.generateWeeklyBillForShop(shopId, weekEndingFriday);

    expect(bill).toMatchObject({ status: CommissionBillStatus.PAID, videoUploadFees: 10, adCampaignFees: 0 });
    expect(innerBillRepo.save).not.toHaveBeenCalled();
    expect(videoChargeRepo.update).not.toHaveBeenCalled();
    expect(adChargeRepo.update).not.toHaveBeenCalled();

    const { service: service2, adChargeRepo: adRepo2 } = buildWeeklyService();
    adRepo2.find.mockResolvedValue([{ id: 'ac-late', amount: 200, shopId }]);

    const nextBill = await service2.generateWeeklyBillForShop(shopId, '2025-07-25');

    expect(nextBill).toMatchObject({ adCampaignFees: 200 });
    expect(adRepo2.update).toHaveBeenCalled();
  });
});
