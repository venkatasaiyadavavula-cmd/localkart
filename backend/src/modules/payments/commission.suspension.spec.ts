import { CommissionService } from './commission.service';
import { CommissionBillStatus } from '../../core/entities/commission-bill.entity';
import { OrderStatus, PaymentMethod } from '../../core/entities/order.entity';
import { ShopStatus, ShopSuspensionReason } from '../../core/entities/shop.entity';
import { isCommissionAutoSuspendEnabled, shouldAutoSuspendCommission } from './commission.constants';
import razorpayInstance from '../../config/razorpay.config';

jest.mock('../../config/razorpay.config', () => ({ __esModule: true, default: { orders: { create: jest.fn() } } }));

const due = '2026-12-18';
const dayFiveStart = new Date('2026-12-22T18:30:00.000Z'); // Wednesday 00:00 IST, late day five
function harness(shopOverrides: Record<string, unknown> = {}) {
  const shop: any = { id: 'shop-1', name: 'Test Shop', status: ShopStatus.APPROVED, suspensionReason: null, suspendedAt: null, ...shopOverrides };
  const bill: any = { id: 'bill-1', shopId: shop.id, billDate: due, status: CommissionBillStatus.PENDING, commissionAmount: 125, videoUploadFees: 0, adCampaignFees: 0, fineAmount: 0, daysOverdue: 0, shop };
  const audit = { save: jest.fn(async (row) => row), find: jest.fn().mockResolvedValue([]) };
  const billRepo: any = { find: jest.fn().mockResolvedValue([bill]), save: jest.fn(async (row) => row), findOne: jest.fn(async () => bill), update: jest.fn(async (_where, values) => Object.assign(bill, values)), count: jest.fn().mockResolvedValue(0) };
  const orderRepo: any = { find: jest.fn().mockResolvedValue([]) };
  const shopRepo: any = { findOne: jest.fn(async () => shop), find: jest.fn().mockResolvedValue([shop]), save: jest.fn(async (row) => row) };
  const dataSource: any = { getRepository: jest.fn(() => audit), transaction: jest.fn() };
  const service = new CommissionService(billRepo, orderRepo, shopRepo, dataSource, {} as any);
  return { service, shop, bill, audit, billRepo, orderRepo, shopRepo, dataSource };
}

describe('commission suspension and reactivation', () => {
  afterEach(() => { delete process.env.COMMISSION_AUTO_SUSPEND_ENABLED; delete process.env.RAZORPAY_KEY_SECRET; jest.restoreAllMocks(); });

  it('reads the flag at call time and logs-only when disabled, then suspends on a second run after enabling', async () => {
    delete process.env.COMMISSION_AUTO_SUSPEND_ENABLED;
    expect(isCommissionAutoSuspendEnabled()).toBe(false);
    expect(shouldAutoSuspendCommission(5)).toBe(false);
    const h = harness();
    const log = jest.spyOn((h.service as any).logger, 'log').mockImplementation();
    await h.service.enforceCommissionSuspensions(dayFiveStart);
    expect(h.shop.status).toBe(ShopStatus.APPROVED);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('would be suspended'));
    expect(h.audit.save).not.toHaveBeenCalled();
    await h.service.applyDailyFines(new Date('2026-12-22T18:35:00.000Z'));
    expect(h.bill.daysOverdue).toBe(5);

    process.env.COMMISSION_AUTO_SUSPEND_ENABLED = ' TRUE ';
    expect(isCommissionAutoSuspendEnabled()).toBe(true);
    expect(shouldAutoSuspendCommission(5)).toBe(true);
    await h.service.enforceCommissionSuspensions(dayFiveStart);
    expect(h.shop.status).toBe(ShopStatus.SUSPENDED);
    expect(h.audit.save).toHaveBeenCalledWith(expect.objectContaining({ action: 'suspended' }));
  });

  it('enables the runtime flag only for trimmed, case-insensitive true', () => {
    for (const value of [undefined, '', 'false', 'yes', '1', 'true ' + 'x']) {
      if (value === undefined) delete process.env.COMMISSION_AUTO_SUSPEND_ENABLED;
      else process.env.COMMISSION_AUTO_SUSPEND_ENABLED = value;
      expect(isCommissionAutoSuspendEnabled()).toBe(false);
    }
    process.env.COMMISSION_AUTO_SUSPEND_ENABLED = 'true';
    expect(isCommissionAutoSuspendEnabled()).toBe(true);
    process.env.COMMISSION_AUTO_SUSPEND_ENABLED = ' TRUE ';
    expect(isCommissionAutoSuspendEnabled()).toBe(true);
  });

  it('suspends at the start of late day five and freezes fines afterwards', async () => {
    process.env.COMMISSION_AUTO_SUSPEND_ENABLED = 'true';
    expect(shouldAutoSuspendCommission(4)).toBe(false);
    expect(shouldAutoSuspendCommission(5)).toBe(true);
    const h = harness();
    h.bill.fineAmount = 100;
    h.bill.daysOverdue = 4;
    await h.service.enforceCommissionSuspensions(new Date('2026-12-21T18:30:00.000Z'));
    expect(h.shop.status).toBe(ShopStatus.APPROVED);
    await h.service.enforceCommissionSuspensions(dayFiveStart);
    expect(h.shop.status).toBe(ShopStatus.SUSPENDED);
    expect(h.shop.suspensionReason).toBe(ShopSuspensionReason.COMMISSION_OVERDUE);
    expect(h.shop.suspendedAt).toEqual(dayFiveStart);
    expect(h.bill.fineAmount).toBe(100);
    expect(h.audit.save).toHaveBeenCalledWith(expect.objectContaining({ adminId: null, action: 'suspended' }));
    h.billRepo.save.mockClear();
    await h.service.applyDailyFines(new Date('2026-12-22T18:35:00.000Z'));
    await h.service.applyDailyFines(new Date('2026-12-25T18:30:00.000Z'));
    expect(h.billRepo.save).not.toHaveBeenCalled();
    expect(h.bill.fineAmount).toBe(100);
  });

  it('cancels only waiting-for-seller orders once and restores each product stock in the locked transaction', async () => {
    process.env.COMMISSION_AUTO_SUSPEND_ENABLED = 'true';
    const h = harness();
    const waiting = { id: 'order-1', status: OrderStatus.WAITING_FOR_SELLER, paymentMethod: PaymentMethod.COD, stockReservedAt: new Date(), stockRestoredAt: null, items: [{ productId: 'product-1', quantity: 2 }], save: jest.fn() } as any;
    h.orderRepo.find.mockResolvedValue([waiting]);
    const lockedRepo = { findOne: jest.fn().mockResolvedValue(waiting), save: jest.fn() };
    const manager = { getRepository: jest.fn(() => lockedRepo), increment: jest.fn() };
    h.dataSource.transaction.mockImplementation(async (callback) => callback(manager));
    await h.service.enforceCommissionSuspensions(dayFiveStart);
    expect(waiting.status).toBe(OrderStatus.CANCELLED);
    expect(waiting.cancellationReason).toBe('This shop is temporarily unavailable');
    expect(manager.increment).toHaveBeenCalledWith(expect.anything(), { id: 'product-1' }, 'stock', 2);
    expect(lockedRepo.save).toHaveBeenCalledTimes(1);
  });

  it('reopens only commission-overdue suspensions after the final overdue bill is captured; duplicate webhooks do not duplicate work', async () => {
    process.env.COMMISSION_AUTO_SUSPEND_ENABLED = 'true';
    const h = harness({ status: ShopStatus.SUSPENDED, suspensionReason: ShopSuspensionReason.COMMISSION_OVERDUE });
    const payment = { id: 'pay_1', order_id: 'order_1' };
    await h.service.handleCommissionWebhookPayment(payment);
    await h.service.handleCommissionWebhookPayment(payment);
    expect(h.shop.status).toBe(ShopStatus.APPROVED);
    expect(h.audit.save).toHaveBeenCalledTimes(1);
    expect(h.billRepo.update).toHaveBeenCalledTimes(1);
  });

  it('creates a mocked Razorpay commission order and verifies the server-side HMAC signature', async () => {
    const h = harness();
    h.bill.razorpayOrderId = null;
    h.bill.updatedAt = new Date(0);
    const create = (razorpayInstance as any).orders.create as jest.Mock;
    create.mockResolvedValueOnce({ id: 'order_rzp_test', amount: 12500, currency: 'INR' });
    const order = await h.service.createCommissionPaymentOrder('shop-1', 'bill-1');
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ amount: expect.any(Number), currency: 'INR', notes: expect.objectContaining({ billId: 'bill-1' }) }));
    process.env.RAZORPAY_KEY_SECRET = 'test_only_secret';
    h.bill.razorpayOrderId = 'order_rzp_test';
    const crypto = require('crypto');
    const signature = crypto.createHmac('sha256', process.env.RAZORPAY_KEY_SECRET).update('order_rzp_test|pay_test').digest('hex');
    await expect(h.service.verifyCommissionPayment('shop-1', 'bill-1', 'pay_test', 'order_rzp_test', signature)).resolves.toMatchObject({ success: true });
    expect(h.billRepo.update).toHaveBeenCalledWith(expect.objectContaining({ id: 'bill-1', status: expect.objectContaining({ _type: 'in' }) }), expect.objectContaining({ status: CommissionBillStatus.PAID, razorpayPaymentId: 'pay_test' }));
    delete process.env.RAZORPAY_KEY_SECRET;
  });

  it('supports admin suspend/reactivate and records admin actor, reason, action and time', async () => {
    const h = harness();
    await h.service.manualSuspendShop('shop-1', 'admin-7', ShopSuspensionReason.ADMIN, 'Please contact the platform.');
    expect(h.shop.suspensionReason).toBe(ShopSuspensionReason.ADMIN);
    expect(h.audit.save).toHaveBeenCalledWith(expect.objectContaining({ shopId: 'shop-1', adminId: 'admin-7', reason: ShopSuspensionReason.ADMIN, note: 'Please contact the platform.', action: 'suspended' }));
    await h.service.manualReactivateShop('shop-1', 'admin-7');
    expect(h.shop.status).toBe(ShopStatus.APPROVED);
    expect(h.audit.save).toHaveBeenLastCalledWith(expect.objectContaining({ shopId: 'shop-1', adminId: 'admin-7', reason: ShopSuspensionReason.ADMIN, action: 'reactivated' }));
  });

  it('allows unpaid-commission manual suspension only when there is an amount due', async () => {
    const h = harness();
    await h.service.manualSuspendShop('shop-1', 'admin-7', ShopSuspensionReason.COMMISSION_OVERDUE, 'Unpaid bill');
    expect(h.shop.suspensionReason).toBe(ShopSuspensionReason.COMMISSION_OVERDUE);
    expect(h.audit.save).toHaveBeenCalledWith(expect.objectContaining({ reason: ShopSuspensionReason.COMMISSION_OVERDUE, note: 'Unpaid bill', action: 'suspended' }));

    const empty = harness();
    empty.billRepo.find.mockResolvedValue([]);
    await expect(empty.service.manualSuspendShop('shop-1', 'admin-7', ShopSuspensionReason.COMMISSION_OVERDUE))
      .rejects.toThrow('There is nothing to pay for this shop. Choose “Other (admin must reopen)” instead.');
    expect(empty.shopRepo.save).not.toHaveBeenCalled();
  });

  it('never reopens an admin-suspended shop after its bill payment', async () => {
    const h = harness({ status: ShopStatus.SUSPENDED, suspensionReason: ShopSuspensionReason.ADMIN });
    await h.service.handleCommissionWebhookPayment({ id: 'pay_2', order_id: 'order_2' });
    expect(h.shop.status).toBe(ShopStatus.SUSPENDED);
    expect(h.shopRepo.save).not.toHaveBeenCalled();
  });
});
