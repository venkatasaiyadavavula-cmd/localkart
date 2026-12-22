import { Injectable, Logger, BadRequestException, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource, Between, IsNull, In, LessThan, LessThanOrEqual, Not } from 'typeorm';
import { Cron } from '@nestjs/schedule';
import { CommissionBill, CommissionBillStatus } from '../../core/entities/commission-bill.entity';
import { VideoUploadCharge } from '../../core/entities/video-upload-charge.entity';
import { AdCampaignCharge } from '../../core/entities/ad-campaign-charge.entity';
import { Order, OrderStatus, PaymentMethod, PaymentStatus } from '../../core/entities/order.entity';
import { Product } from '../../core/entities/product.entity';
import { Shop, ShopStatus, ShopSuspensionReason } from '../../core/entities/shop.entity';
import { ShopSuspensionAudit } from '../../core/entities/shop-suspension-audit.entity';
import { WhatsappService } from '../notifications/whatsapp.service';
import razorpayInstance from '../../config/razorpay.config';
import {
  daysOverdueFromFridayDue,
  formatWeekLabel,
  getWeekOrderRange,
  getWeekStartSaturday,
  istDayOfWeek,
  toIstDateString,
  parseDateOnly,
} from './commission-week.util';
import { RAZORPAY_ORDER_TTL_MS } from './payments.config';
import { razorpayReceipt } from './razorpay-receipt.util';
import { commissionBillTotalDue } from './commission-bill-total.util';
import {
  COMMISSION_TIME_ZONE, WEEKLY_BILL_CRON, DAILY_COMMISSION_MAINTENANCE_CRON,
  FINE_PER_DAY, SUSPEND_AFTER_OVERDUE_DAYS, isCommissionAutoSuspendEnabled, shouldAutoSuspendCommission,
} from './commission.constants';
import { getBillingWindowForBillDate, getCurrentBillingWindow, getMostRecentFriday } from './commission-week.util';

@Injectable()
export class CommissionService {
  private readonly logger = new Logger(CommissionService.name);

  constructor(
    @InjectRepository(CommissionBill)
    private readonly billRepo: Repository<CommissionBill>,
    @InjectRepository(Order)
    private readonly orderRepo: Repository<Order>,
    @InjectRepository(Shop)
    private readonly shopRepo: Repository<Shop>,
    private readonly dataSource: DataSource,
    private readonly whatsappService: WhatsappService,
  ) {}

  /** Shared source of truth used by bill generation, seller accrual cards, earnings, and admin totals. */
  private findUnbilledDeliveredOrders(
    shopId?: string,
    window?: { start: Date; end: Date },
    repository: Repository<Order> = this.orderRepo,
    includeShopOwner = false,
  ) {
    const where: any = {
      status: OrderStatus.DELIVERED,
      paymentStatus: Not(PaymentStatus.REFUNDED),
      billedInCommissionBillId: IsNull(),
    };
    if (shopId) where.shopId = shopId;
    // Include carry-over deliveries left unbilled by a missed/partial prior run; the end boundary
    // keeps this aligned with the next invoice and Friday deliveries still roll to the next cycle.
    if (window) where.deliveredAt = LessThanOrEqual(window.end);
    return repository.find({ where, ...(includeShopOwner ? { relations: ['shop', 'shop.owner'] } : {}) });
  }

  private summarizeAccruedOrders(orders: Order[]) {
    return {
      orderCount: orders.length,
      commissionAmount: Number(orders.reduce((sum, order) => sum + Number(order.commissionAmount || 0), 0).toFixed(2)),
    };
  }

  async getSuspensionStatusForShop(shopId: string, now = new Date()) {
    const shop = await this.shopRepo.findOne({ where: { id: shopId } });
    const bills = await this.billRepo.find({ where: { shopId, status: In([CommissionBillStatus.PENDING, CommissionBillStatus.OVERDUE]) } });
    const candidates = bills.map((bill) => ({ bill, daysLate: daysOverdueFromFridayDue(bill.billDate, now) }))
      .filter(({ daysLate }) => daysLate >= 1 && daysLate <= 4)
      .sort((a, b) => b.daysLate - a.daysLate);
    return {
      enabled: isCommissionAutoSuspendEnabled(),
      suspended: shop?.status === ShopStatus.SUSPENDED,
      suspensionReason: shop?.suspensionReason ?? null,
      willSuspendInDays: candidates.length ? 5 - candidates[0].daysLate : null,
    };
  }

  async getAccruedCommissionForShop(shopId: string) {
    return {
      ...this.summarizeAccruedOrders(await this.findUnbilledDeliveredOrders(shopId)),
      nextBillDate: getCurrentBillingWindow().billDate,
    };
  }

  async getAdminAccruedCommissionBySeller() {
    const [orders, shops] = await Promise.all([
      this.findUnbilledDeliveredOrders(undefined, undefined, this.orderRepo, true),
      this.shopRepo.find({ relations: ['owner'] }),
    ]);
    const grouped = new Map<string, { shopId: string; shopName: string; sellerName: string; sellerPhone: string; shopStatus: ShopStatus; suspensionReason: ShopSuspensionReason | null; orderCount: number; commissionAmount: number }>();
    for (const shop of shops) grouped.set(shop.id, {
      shopId: shop.id, shopName: shop.name, sellerName: shop.owner?.name ?? '', sellerPhone: shop.owner?.phone ?? '',
      shopStatus: shop.status, suspensionReason: shop.suspensionReason ?? null, orderCount: 0, commissionAmount: 0,
    });
    for (const order of orders) {
      if (!order.shop) continue;
      const row = grouped.get(order.shopId) ?? {
        shopId: order.shopId, shopName: order.shop.name, sellerName: order.shop.owner?.name ?? '',
        sellerPhone: order.shop.owner?.phone ?? '', shopStatus: order.shop.status, suspensionReason: order.shop.suspensionReason ?? null, orderCount: 0, commissionAmount: 0,
      };
      row.orderCount += 1;
      row.commissionAmount += Number(order.commissionAmount || 0);
      grouped.set(order.shopId, row);
    }
    return [...grouped.values()].map((row) => ({
      ...row, commissionAmount: Number(row.commissionAmount.toFixed(2)),
    })).sort((a, b) => b.commissionAmount - a.commissionAmount);
  }

  // Weekly bill: Friday 00:00 IST. Bills are created on Fridays only and dated that day, so none starts
  // out overdue. Unbilled deliveries from earlier weeks are carried onto it.
  @Cron(WEEKLY_BILL_CRON, { timeZone: COMMISSION_TIME_ZONE })
  async generateWeeklyBills(now = new Date()) {
    if (istDayOfWeek(now) !== 5) {
      const billDate = getCurrentBillingWindow(now).billDate;
      const nextFriday = parseDateOnly(billDate).toLocaleDateString('en-IN', {
        day: 'numeric', month: 'short', year: 'numeric', timeZone: COMMISSION_TIME_ZONE,
      });
      const skippedReason = `No bills were created. Commission bills are only generated on Fridays (IST). Unbilled deliveries will be billed on Friday ${nextFriday}.`;
      this.logger.log(skippedReason);
      return { billDate, shopsChecked: 0, created: 0, skippedReason };
    }

    const billDate = toIstDateString(now);
    const shops = await this.shopRepo.find({ where: { status: ShopStatus.APPROVED } });
    let created = 0;
    for (const shop of shops) {
      try {
        if (await this.generateWeeklyBillForShop(shop.id, billDate)) created++;
      } catch (error) {
        this.logger.error(`Commission bill generation deferred for shop ${shop.id}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    this.logger.log(`Weekly commission run for ${billDate} checked ${shops.length} shops; ${created} created or updated.`);
    return { billDate, shopsChecked: shops.length, created, skippedReason: null };
  }

  /** @deprecated Kept for the existing admin trigger; computes a weekly bill only. */
  async generateDailyBills() { return this.generateWeeklyBills(); }

  // Suspension starts at midnight IST on late day five; this separate job preserves the existing fines cron.
  @Cron('0 0 * * *', { timeZone: COMMISSION_TIME_ZONE })
  async enforceCommissionSuspensions(now = new Date()) {
    const unpaidBills = await this.billRepo.find({
      where: [{ status: CommissionBillStatus.PENDING }, { status: CommissionBillStatus.OVERDUE }],
      relations: ['shop'],
    });
    const shopDaysLate = new Map<string, { shop: Shop; daysLate: number }>();
    for (const bill of unpaidBills) {
      const daysLate = daysOverdueFromFridayDue(bill.billDate, now);
      const shop = bill.shop ?? await this.shopRepo.findOne({ where: { id: bill.shopId } });
      if (!shop || daysLate <= SUSPEND_AFTER_OVERDUE_DAYS || shop.status !== ShopStatus.APPROVED) continue;
      const current = shopDaysLate.get(shop.id);
      if (!current || current.daysLate < daysLate) shopDaysLate.set(shop.id, { shop, daysLate });
    }
    const enabled = isCommissionAutoSuspendEnabled();
    for (const { shop, daysLate } of shopDaysLate.values()) {
      if (!enabled) this.logger.log(`COMMISSION_AUTO_SUSPEND_ENABLED=false; shop ${shop.id} (${shop.name}) would be suspended for overdue commission (${daysLate} days late).`);
      else if (shouldAutoSuspendCommission(daysLate)) await this.suspendShopForCommission(shop, null, now);
    }
  }

  // Daily fine calculation stays on the PR #126 schedule; a commission-suspended shop's amount is frozen.
  @Cron(DAILY_COMMISSION_MAINTENANCE_CRON, { timeZone: COMMISSION_TIME_ZONE })
  async applyDailyFines(now = new Date()) {
    const unpaidBills = await this.billRepo.find({
      where: [{ status: CommissionBillStatus.PENDING }, { status: CommissionBillStatus.OVERDUE }],
      relations: ['shop'],
    });
    for (const bill of unpaidBills) {
      const shop = bill.shop ?? await this.shopRepo.findOne({ where: { id: bill.shopId } });
      if (shop?.status === ShopStatus.SUSPENDED) continue;
      const daysLate = daysOverdueFromFridayDue(bill.billDate, now);
      bill.daysOverdue = daysLate;
      bill.fineAmount = daysLate * FINE_PER_DAY;
      bill.status = daysLate > 0 ? CommissionBillStatus.OVERDUE : CommissionBillStatus.PENDING;
      await this.billRepo.save(bill);
    }
  }

  /** No outbound reminders: seller warnings and admin follow-up are in-app only. */
  async sendReminders() {
    this.logger.log('Commission reminders are in-app only; no WhatsApp API is called.');
  }

  // ─── Core: one weekly bill for shop, week ending Friday ─────────
  async generateWeeklyBillForShop(shopId: string, billDate: string): Promise<CommissionBill | null> {
    const { start, end, weekStartDate } = getBillingWindowForBillDate(billDate);

    return this.dataSource.transaction(async (manager) => {
      if (typeof manager.query === 'function') {
        await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`commission-bill:${shopId}:${billDate}`]);
      }
      const billRepo = manager.getRepository(CommissionBill);
      const videoChargeRepo = manager.getRepository(VideoUploadCharge);
      const adChargeRepo = manager.getRepository(AdCampaignCharge);
      const orderRepo = manager.getRepository(Order);
      const scopedShopRepo = manager.getRepository(Shop);
      const shop = await scopedShopRepo.findOne({ where: { id: shopId }, lock: { mode: 'pessimistic_write' } });
      if (!shop) throw new NotFoundException('Shop not found');

      // Must run before choosing orders, or ones already on an old bill would be billed again.
      await this.recordOldBillMembership(billRepo, orderRepo, shopId);

      const existingBill = await billRepo.findOne({ where: { shopId, billDate }, lock: { mode: 'pessimistic_write' } });
      // An old-format bill already dated today is left as it is; other orders go on the next bill.
      if (existingBill && existingBill.weekStartDate === getWeekStartSaturday(billDate)) return existingBill;

      const orders = await this.findUnbilledDeliveredOrders(shopId, { start, end }, orderRepo);
      const unbilledVideoCharges = await this.findUnbilledVideoCharges(videoChargeRepo, shopId, start, end);
      const unbilledAdCharges = await this.findUnbilledAdCharges(adChargeRepo, shopId, start, end);
      const addedOrderValue = orders.reduce((sum, order) => sum + Number(order.totalAmount || 0), 0);
      const addedCommission = Number(orders.reduce((sum, order) => sum + Number(order.commissionAmount || 0), 0).toFixed(2));
      const addedVideoFees = Number(unbilledVideoCharges.reduce((sum, row) => sum + Number(row.amount), 0).toFixed(2));
      const addedAdFees = Number(unbilledAdCharges.reduce((sum, row) => sum + Number(row.amount), 0).toFixed(2));

      if (!existingBill && orders.length === 0 && unbilledVideoCharges.length === 0 && unbilledAdCharges.length === 0) return null;
      if (existingBill?.status === CommissionBillStatus.PAID) return existingBill;

      if (existingBill) {
        if (orders.length === 0 && addedVideoFees === 0 && addedAdFees === 0) return existingBill;
        existingBill.orderCount += orders.length;
        existingBill.totalOrderValue = Number(existingBill.totalOrderValue) + addedOrderValue;
        existingBill.commissionAmount = Number((Number(existingBill.commissionAmount) + addedCommission).toFixed(2));
        existingBill.commissionPercent = existingBill.totalOrderValue > 0
          ? Number((existingBill.commissionAmount / existingBill.totalOrderValue * 100).toFixed(2)) : 0;
        existingBill.videoUploadFees = Number((Number(existingBill.videoUploadFees) + addedVideoFees).toFixed(2));
        existingBill.adCampaignFees = Number((Number(existingBill.adCampaignFees) + addedAdFees).toFixed(2));
        const saved = await billRepo.save(existingBill);
        await this.markOrdersBilled(orderRepo, orders, saved.id);
        await this.linkChargesToBill(videoChargeRepo, adChargeRepo, unbilledVideoCharges, unbilledAdCharges, saved.id);
        return saved;
      }

      const commissionPercent = addedOrderValue > 0 ? Number((addedCommission / addedOrderValue * 100).toFixed(2)) : 0;
      const created = await billRepo.save(billRepo.create({
        shopId,
        billDate,
        weekStartDate,
        orderCount: orders.length,
        totalOrderValue: addedOrderValue,
        commissionAmount: addedCommission,
        commissionPercent,
        videoUploadFees: addedVideoFees,
        adCampaignFees: addedAdFees,
        fineAmount: 0,
        daysOverdue: 0,
        status: CommissionBillStatus.PENDING,
      }));
      await this.markOrdersBilled(orderRepo, orders, created.id);
      await this.linkChargesToBill(videoChargeRepo, adChargeRepo, unbilledVideoCharges, unbilledAdCharges, created.id);
      return created;
    });
  }

  private async markOrdersBilled(orderRepo: Repository<Order>, orders: Order[], billId: string) {
    if (!orders.length) return;
    const result = await orderRepo.update({
      id: In(orders.map((order) => order.id)),
      billedInCommissionBillId: IsNull(),
      status: OrderStatus.DELIVERED,
      paymentStatus: Not(PaymentStatus.REFUNDED),
    }, { billedInCommissionBillId: billId });
    if (result.affected !== orders.length) {
      throw new BadRequestException(`Commission bill ${billId} could not atomically claim every eligible delivered order. Transaction rolled back for safe retry.`);
    }
  }

  /** Old Sat–Fri bills were saved without recording which orders they charged. Record it once. */
  private async recordOldBillMembership(billRepo: Repository<CommissionBill>, orderRepo: Repository<Order>, shopId: string) {
    const bills = await billRepo.find({ where: { shopId }, order: { billDate: 'ASC' } });
    for (const bill of bills) {
      if (bill.weekStartDate !== getWeekStartSaturday(bill.billDate)) continue;
      if (await orderRepo.count({ where: { billedInCommissionBillId: bill.id } })) continue;
      await this.linkLegacyBillOrders(orderRepo, bill);
    }
  }

  /**
   * An old bill covers the first `orderCount` orders of its week by delivery time, including ones returned
   * or refunded since. Delivery after the bill was created does not prove an order is unbilled, because a
   * later run could rewrite an unpaid bill. If the totals do not match, only orders delivered before the bill
   * was created count as billed and the mismatch is logged. Everything else goes on the next bill.
   */
  private async linkLegacyBillOrders(orderRepo: Repository<Order>, bill: CommissionBill) {
    const { start, end } = getWeekOrderRange(bill.billDate);
    const inWeek = { shopId: bill.shopId, deliveredAt: Between(start, end), billedInCommissionBillId: IsNull() };
    const delivered = await orderRepo.find({ where: { ...inWeek, status: OrderStatus.DELIVERED } });
    const returned = await orderRepo.find({
      where: { ...inWeek, status: In([OrderStatus.RETURN_REQUESTED, OrderStatus.RETURNED]) },
    });
    // An order that was already returned when the bill was created cannot be on it.
    const returnedLater = returned.filter((order) => order.updatedAt >= bill.createdAt);
    const candidates = [...new Map([...delivered, ...returnedLater].map((order) => [order.id, order])).values()]
      .sort((a, b) => Number(a.deliveredAt) - Number(b.deliveredAt) || a.id.localeCompare(b.id));

    const sum = (rows: Order[], field: 'commissionAmount' | 'totalAmount') =>
      Number(rows.reduce((total, order) => total + Number(order[field] || 0), 0).toFixed(2));
    const first = candidates.slice(0, Number(bill.orderCount));
    const matches = first.length === Number(bill.orderCount)
      && sum(first, 'commissionAmount') === Number(bill.commissionAmount)
      && sum(first, 'totalAmount') === Number(bill.totalOrderValue);
    const billed = matches ? first : candidates.filter((order) => order.deliveredAt < bill.createdAt);

    if (!matches) {
      this.logger.warn(
        `Old commission bill does not match its orders: shop=${bill.shopId} bill=${bill.id} (${bill.billDate}). `
        + `Expected ${bill.orderCount} orders, commission ${bill.commissionAmount}, order value ${bill.totalOrderValue}. `
        + `Actual first ${first.length} of ${candidates.length} orders: commission ${sum(first, 'commissionAmount')}, order value ${sum(first, 'totalAmount')}. `
        + `Treating ${billed.length} delivered before the bill was created as billed; the rest go on the next bill.`,
      );
    }
    if (billed.length) {
      await orderRepo.update(
        { id: In(billed.map((order) => order.id)), billedInCommissionBillId: IsNull() },
        { billedInCommissionBillId: bill.id },
      );
    }
  }

  /**
   * Unbilled accruals for this billing run: charges in the Sat–Fri week plus any older
   * still-unbilled rows (e.g. deferred because that week's bill was already PAID).
   */
  private findUnbilledVideoCharges(
    repo: Repository<VideoUploadCharge>,
    shopId: string,
    weekStart: Date,
    weekEnd: Date,
  ) {
    return repo.find({
      where: [
        { shopId, commissionBillId: IsNull(), createdAt: Between(weekStart, weekEnd) },
        { shopId, commissionBillId: IsNull(), createdAt: LessThan(weekStart) },
      ],
    });
  }

  private findUnbilledAdCharges(
    repo: Repository<AdCampaignCharge>,
    shopId: string,
    weekStart: Date,
    weekEnd: Date,
  ) {
    return repo.find({
      where: [
        { shopId, commissionBillId: IsNull(), createdAt: Between(weekStart, weekEnd) },
        { shopId, commissionBillId: IsNull(), createdAt: LessThan(weekStart) },
      ],
    });
  }

  private async linkChargesToBill(
    videoChargeRepo: Repository<VideoUploadCharge>,
    adChargeRepo: Repository<AdCampaignCharge>,
    unbilledVideoCharges: VideoUploadCharge[],
    unbilledAdCharges: AdCampaignCharge[],
    billId: string,
  ) {
    if (unbilledVideoCharges.length > 0) {
      await videoChargeRepo.update(
        { id: In(unbilledVideoCharges.map((row) => row.id)) },
        { commissionBillId: billId },
      );
    }
    if (unbilledAdCharges.length > 0) {
      await adChargeRepo.update(
        { id: In(unbilledAdCharges.map((row) => row.id)) },
        { commissionBillId: billId },
      );
    }
  }

  // ─── Create Razorpay order for commission payment ────────────
  async createCommissionPaymentOrder(shopId: string, billId: string) {
    const bill = await this.billRepo.findOne({
      where: { id: billId, shopId },
      relations: ['shop'],
    });

    if (!bill) throw new NotFoundException('Bill not found');
    if (bill.status === CommissionBillStatus.PAID) throw new BadRequestException('Bill already paid');

    const totalDue = commissionBillTotalDue(bill);
    const weekLabel = bill.weekStartDate
      ? formatWeekLabel(bill.weekStartDate, bill.billDate)
      : bill.billDate;

    if (bill.razorpayOrderId) {
      const ageMs = Date.now() - new Date(bill.updatedAt).getTime();
      if (ageMs < RAZORPAY_ORDER_TTL_MS) {
        return {
          razorpayOrderId: bill.razorpayOrderId,
          amount: Math.round(totalDue * 100),
          currency: 'INR',
          key: process.env.RAZORPAY_KEY_ID,
          billDetails: {
            billDate: bill.billDate,
            weekStartDate: bill.weekStartDate,
            weekLabel,
            orderCount: bill.orderCount,
            commissionAmount: bill.commissionAmount,
            videoUploadFees: bill.videoUploadFees,
            adCampaignFees: bill.adCampaignFees,
            fineAmount: bill.fineAmount,
            totalDue,
            daysOverdue: bill.daysOverdue,
          },
        };
      }
    }

    const amountPaise = Math.round(totalDue * 100);

    const rzpOrder = await razorpayInstance.orders.create({
      amount: amountPaise,
      currency: 'INR',
      receipt: razorpayReceipt('comm_', bill.id),
      payment_capture: true,
      notes: {
        type: 'commission',
        billId: bill.id,
        shopId,
        billDate: bill.billDate,
        weekStartDate: bill.weekStartDate ?? '',
        weekLabel,
      },
    });

    await this.billRepo.update(bill.id, { razorpayOrderId: (rzpOrder as any).id });

    return {
      razorpayOrderId: (rzpOrder as any).id,
      amount: (rzpOrder as any).amount,
      currency: (rzpOrder as any).currency,
      key: process.env.RAZORPAY_KEY_ID,
      billDetails: {
        billDate: bill.billDate,
        weekStartDate: bill.weekStartDate,
        weekLabel,
        orderCount: bill.orderCount,
        commissionAmount: bill.commissionAmount,
        videoUploadFees: bill.videoUploadFees,
        adCampaignFees: bill.adCampaignFees,
        fineAmount: bill.fineAmount,
        totalDue,
        daysOverdue: bill.daysOverdue,
      },
    };
  }

  // ─── Verify commission payment ────────────────────────────────
  async verifyCommissionPayment(
    shopId: string,
    billId: string,
    razorpayPaymentId: string,
    razorpayOrderId: string,
    razorpaySignature: string,
  ) {
    const bill = await this.billRepo.findOne({ where: { id: billId, shopId } });
    if (!bill) {
      throw new NotFoundException('Commission bill not found');
    }
    if (bill.status === CommissionBillStatus.PAID) {
      return { success: true, message: 'Commission payment already confirmed' };
    }

    if (!bill.razorpayOrderId || bill.razorpayOrderId !== razorpayOrderId) {
      throw new BadRequestException('Payment order does not match this commission bill');
    }
    const crypto = require('crypto');
    const expectedSig = crypto
      .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET!)
      .update(`${razorpayOrderId}|${razorpayPaymentId}`)
      .digest('hex');

    if (expectedSig !== razorpaySignature) {
      throw new BadRequestException('Invalid payment signature');
    }

    await this.billRepo.update(
      { id: billId, shopId, status: In([CommissionBillStatus.PENDING, CommissionBillStatus.OVERDUE]) },
      {
        status: CommissionBillStatus.PAID,
        razorpayPaymentId,
        paidAt: new Date(),
        fineAmount: 0,
        daysOverdue: 0,
      },
    );
    await this.reactivateCommissionSuspensionIfPaid(shopId);
    return { success: true, message: 'Commission payment confirmed' };
  }

  // ─── Get all bills for a shop (seller dashboard) ──────────────
  async getShopBills(shopId: string, page = 1, limit = 30) {
    const [bills, total] = await this.billRepo.findAndCount({
      where: { shopId },
      relations: ['shop'],
      order: { billDate: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });

    const enriched = bills.map((bill) => this.enrichBill(bill));

    const totalPending = enriched
      .filter((bill) => bill.status !== CommissionBillStatus.PAID)
      .reduce((sum, bill) => sum + bill.totalDue, 0);

    return { bills: enriched, total, totalPending, page, limit };
  }

  // ─── Admin: all overdue shops ─────────────────────────────────
  async getOverdueShops() {
    return this.getAtRiskCommissionBills();
  }

  async getAtRiskCommissionBills() {
    const today = toIstDateString();
    const bills = await this.billRepo.find({
      where: [
        { status: CommissionBillStatus.OVERDUE },
        { status: CommissionBillStatus.PENDING, billDate: LessThanOrEqual(today) },
      ],
      relations: ['shop', 'shop.owner'],
      order: { billDate: 'ASC', daysOverdue: 'DESC' },
    });
    return bills.map((bill) => {
      const enriched = this.enrichBill(bill);
      return {
        id: bill.id,
        shopId: bill.shopId,
        shopName: bill.shop?.name ?? '',
        sellerName: bill.shop?.owner?.name ?? '',
        sellerPhone: bill.shop?.owner?.phone ?? '',
        billDate: bill.billDate,
        weekLabel: bill.weekStartDate ? formatWeekLabel(bill.weekStartDate, bill.billDate) : bill.billDate,
        amount: enriched.totalDue,
        fineAmount: enriched.fineAmount,
        daysOverdue: enriched.daysOverdue,
        status: enriched.status,
      };
    });
  }

  // ─── Admin: paginated bills ───────────────────────────────────
  async getAdminBills(params: {
    status?: string;
    shopId?: string;
    week?: string;
    page?: number;
    limit?: number;
  }) {
    const page = params.page ?? 1;
    const limit = Math.min(Math.max(params.limit ?? 20, 1), 100);
    const where: {
      status?: CommissionBillStatus;
      shopId?: string;
      billDate?: string;
    } = {};

    if (params.status && params.status !== 'all') {
      if (!Object.values(CommissionBillStatus).includes(params.status as CommissionBillStatus)) {
        throw new BadRequestException(`Invalid bill status: ${params.status}`);
      }
      where.status = params.status as CommissionBillStatus;
    }
    if (params.shopId) {
      where.shopId = params.shopId;
    }
    if (params.week) {
      where.billDate = params.week;
    }

    const [bills, total] = await this.billRepo.findAndCount({
      where,
      relations: ['shop'],
      order: { billDate: 'DESC', createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });

    return {
      data: bills.map((b) => this.enrichBill(b)),
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) || 1 },
    };
  }

  // ─── Admin: platform summary ──────────────────────────────────
  async getAdminSummary() {
    const weekEndingFriday = getMostRecentFriday();
    const { start: weekStart } = getBillingWindowForBillDate(weekEndingFriday);
    const monthPrefix = toIstDateString().slice(0, 7);

    const outstandingRow = await this.billRepo
      .createQueryBuilder('bill')
      .select(
        'COALESCE(SUM(bill.commissionAmount + bill.fineAmount + bill."videoUploadFees" + bill."adCampaignFees"), 0)',
        'total',
      )
      .where('bill.status IN (:...statuses)', {
        statuses: [CommissionBillStatus.PENDING, CommissionBillStatus.OVERDUE],
      })
      .getRawOne();

    const overdueBillCount = await this.billRepo.count({
      where: { status: CommissionBillStatus.OVERDUE },
    });

    const overdueShopsRow = await this.billRepo
      .createQueryBuilder('bill')
      .select('COUNT(DISTINCT bill.shopId)', 'count')
      .where('bill.status = :status', { status: CommissionBillStatus.OVERDUE })
      .getRawOne();

    const collectedWeekRow = await this.billRepo
      .createQueryBuilder('bill')
      .select('COALESCE(SUM(bill.commissionAmount), 0)', 'total')
      .where('bill.status = :paid', { paid: CommissionBillStatus.PAID })
      .andWhere('bill.paidAt >= :weekStart', { weekStart })
      .getRawOne();

    const collectedMonthRow = await this.billRepo
      .createQueryBuilder('bill')
      .select('COALESCE(SUM(bill.commissionAmount), 0)', 'total')
      .where('bill.status = :paid', { paid: CommissionBillStatus.PAID })
      .andWhere("TO_CHAR(bill.paidAt AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM') = :month", {
        month: monthPrefix,
      })
      .getRawOne();

    const billsGeneratedThisWeek = await this.billRepo.count({
      where: { billDate: weekEndingFriday },
    });
    const [accruedBySeller, unpaidBills, atRiskBills, suspensionAudit] = await Promise.all([
      this.getAdminAccruedCommissionBySeller(),
      this.billRepo.find({ where: [
        { status: CommissionBillStatus.PENDING },
        { status: CommissionBillStatus.OVERDUE },
      ], relations: ['shop'] }),
      this.getAtRiskCommissionBills(),
      this.dataSource.getRepository(ShopSuspensionAudit).find({ order: { createdAt: 'DESC' }, take: 20 }),
    ]);
    const totalAccruedCommission = Number(accruedBySeller.reduce((sum, row) => sum + row.commissionAmount, 0).toFixed(2));
    const liveUnpaidBills = unpaidBills.map((bill) => this.enrichBill(bill));
    const unpaidBillAmount = Number(liveUnpaidBills.reduce((sum, bill) => sum + bill.totalDue, 0).toFixed(2));
    const overdueBills = liveUnpaidBills.filter((bill) => bill.daysOverdue > 0);
    const overdueAmount = Number(overdueBills.reduce((sum, bill) => sum + bill.commissionAmount + bill.videoUploadFees + bill.adCampaignFees, 0).toFixed(2));
    const overdueFineAmount = Number(overdueBills.reduce((sum, bill) => sum + bill.fineAmount, 0).toFixed(2));

    return {
      totalOutstanding: Number(outstandingRow?.total ?? 0),
      overdueBillCount,
      overdueShopCount: Number(overdueShopsRow?.count ?? 0),
      collectedThisWeek: Number(collectedWeekRow?.total ?? 0),
      collectedThisMonth: Number(collectedMonthRow?.total ?? 0),
      billsGeneratedThisWeek,
      currentWeekEndingFriday: weekEndingFriday,
      accruedBySeller,
      totalAccruedCommission,
      unpaidBillAmount,
      overdueAmount,
      overdueFineAmount,
      atRiskBills,
      suspensionAudit,
    };
  }

  // ─── Admin: per-shop bill history ─────────────────────────────
  async getAdminShopBills(shopId: string, page = 1, limit = 30) {
    const shop = await this.shopRepo.findOne({ where: { id: shopId } });
    if (!shop) {
      throw new NotFoundException('Shop not found');
    }

    const [bills, total] = await this.billRepo.findAndCount({
      where: { shopId },
      relations: ['shop'],
      order: { billDate: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });

    return {
      shop: { id: shop.id, name: shop.name },
      data: bills.map((b) => this.enrichBill(b)),
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) || 1 },
    };
  }

  async manualSuspendShop(shopId: string, adminId: string, reason: ShopSuspensionReason, note?: string) {
    const shop = await this.shopRepo.findOne({ where: { id: shopId } });
    if (!shop) throw new NotFoundException('Shop not found');
    if (![ShopSuspensionReason.COMMISSION_OVERDUE, ShopSuspensionReason.ADMIN].includes(reason)) {
      throw new BadRequestException('Choose a valid suspension reason');
    }
    const normalizedNote = note?.trim().slice(0, 240) || null;
    if (reason === ShopSuspensionReason.COMMISSION_OVERDUE) {
      const unpaid = await this.billRepo.find({ where: { shopId, status: In([CommissionBillStatus.PENDING, CommissionBillStatus.OVERDUE]) } });
      const hasAmountDue = unpaid.some((bill) => commissionBillTotalDue(bill) > 0);
      if (!hasAmountDue) throw new BadRequestException('There is nothing to pay for this shop. Choose “Other (admin must reopen)” instead.');
    }
    await this.setSuspension(shop, reason, adminId, new Date(), normalizedNote);
    return { success: true, shopId };
  }

  async manualReactivateShop(shopId: string, adminId: string) {
    const shop = await this.shopRepo.findOne({ where: { id: shopId } });
    if (!shop) throw new NotFoundException('Shop not found');
    if (shop.status !== ShopStatus.SUSPENDED) throw new BadRequestException('Only suspended shops can be reactivated');
    const reason = shop.suspensionReason ?? ShopSuspensionReason.ADMIN;
    shop.status = ShopStatus.APPROVED;
    shop.suspensionReason = null;
    shop.suspendedAt = null;
    const note = shop.suspensionNote ?? null;
    shop.suspensionNote = null;
    await this.shopRepo.save(shop);
    await this.recordSuspensionAudit(shop.id, adminId, reason, 'reactivated', note);
    return { success: true, shopId };
  }

  private async suspendShopForCommission(shop: Shop, adminId: string | null, suspendedAt = new Date()) {
    if (shop.status !== ShopStatus.APPROVED) return false;
    await this.setSuspension(shop, ShopSuspensionReason.COMMISSION_OVERDUE, adminId, suspendedAt);
    return true;
  }

  private async setSuspension(shop: Shop, reason: ShopSuspensionReason, adminId: string | null, suspendedAt = new Date(), note: string | null = null) {
    shop.status = ShopStatus.SUSPENDED;
    shop.suspensionReason = reason;
    shop.suspendedAt = suspendedAt;
    shop.suspensionNote = note;
    await this.shopRepo.save(shop);
    await this.recordSuspensionAudit(shop.id, adminId, reason, 'suspended', note);
    await this.cancelWaitingOrdersForSuspendedShop(shop.id);
  }

  private async recordSuspensionAudit(shopId: string, adminId: string | null, reason: ShopSuspensionReason, action: 'suspended' | 'reactivated', note: string | null = null) {
    await this.dataSource.getRepository(ShopSuspensionAudit).save({ shopId, adminId, reason, note, action });
  }

  private async cancelWaitingOrdersForSuspendedShop(shopId: string) {
    const waiting = await this.orderRepo.find({ where: { shopId, status: In([OrderStatus.WAITING_FOR_SELLER, OrderStatus.PENDING_OTP]) }, relations: ['items'] });
    for (const order of waiting) {
      await this.dataSource.transaction(async (manager) => {
        const repo = manager.getRepository(Order);
        const locked = await repo.findOne({ where: { id: order.id }, relations: ['items'], lock: { mode: 'pessimistic_write' } });
        if (!locked || ![OrderStatus.WAITING_FOR_SELLER, OrderStatus.PENDING_OTP].includes(locked.status)) return;
        locked.status = OrderStatus.CANCELLED;
        locked.cancellationReason = 'This shop is temporarily unavailable';
        locked.cancelledAt = new Date();
        if (!locked.stockRestoredAt) {
          if (locked.stockReservedAt || locked.paymentMethod === PaymentMethod.COD) {
            for (const item of locked.items ?? []) await manager.increment(Product, { id: item.productId }, 'stock', item.quantity);
          }
          locked.stockRestoredAt = new Date();
        }
        await repo.save(locked);
      });
    }
  }

  private async reactivateCommissionSuspensionIfPaid(shopId: string, adminId: string | null = null) {
    const overdue = await this.billRepo.count({ where: [
      { shopId, status: CommissionBillStatus.OVERDUE },
      { shopId, status: CommissionBillStatus.PENDING, billDate: LessThan(toIstDateString()) },
    ] });
    if (overdue > 0) return false;
    const shop = await this.shopRepo.findOne({ where: { id: shopId } });
    if (!shop || shop.status !== ShopStatus.SUSPENDED || shop.suspensionReason !== ShopSuspensionReason.COMMISSION_OVERDUE) return false;
    shop.status = ShopStatus.APPROVED;
    shop.suspensionReason = null;
    shop.suspendedAt = null;
    const note = shop.suspensionNote ?? null;
    shop.suspensionNote = null;
    await this.shopRepo.save(shop);
    await this.recordSuspensionAudit(shop.id, adminId, ShopSuspensionReason.COMMISSION_OVERDUE, 'reactivated', note);
    return true;
  }

  async handleCommissionWebhookPayment(payment: { id: string; order_id: string }) {
    const bill = await this.billRepo.findOne({ where: { razorpayOrderId: payment.order_id } });
    if (!bill) return false;
    if (bill.status !== CommissionBillStatus.PAID) {
      await this.billRepo.update({ id: bill.id, status: In([CommissionBillStatus.PENDING, CommissionBillStatus.OVERDUE]) }, {
        status: CommissionBillStatus.PAID, razorpayPaymentId: payment.id, paidAt: new Date(), fineAmount: 0, daysOverdue: 0,
      });
    }
    await this.reactivateCommissionSuspensionIfPaid(bill.shopId);
    return true;
  }

  // ─── Admin: manual mark paid ──────────────────────────────────
  async markBillPaidAdmin(billId: string, paymentRef?: string, note?: string, adminId: string | null = null) {
    const bill = await this.billRepo.findOne({
      where: { id: billId },
      relations: ['shop'],
    });
    if (!bill) {
      throw new NotFoundException('Bill not found');
    }
    if (bill.status === CommissionBillStatus.PAID) {
      throw new BadRequestException('Bill is already paid');
    }

    await this.billRepo.update({ id: billId, status: In([CommissionBillStatus.PENDING, CommissionBillStatus.OVERDUE]) }, {
      status: CommissionBillStatus.PAID,
      paidAt: new Date(),
      fineAmount: 0,
      daysOverdue: 0,
      adminPaymentRef: paymentRef?.trim() || null,
      adminNote: note?.trim() || null,
    });
    await this.reactivateCommissionSuspensionIfPaid(bill.shopId, adminId);

    const updated = await this.billRepo.findOne({
      where: { id: billId },
      relations: ['shop'],
    });

    return { success: true, bill: this.enrichBill(updated!) };
  }

  // ─── Admin: trigger fines job ─────────────────────────────────
  async applyFinesAdmin() {
    await this.applyDailyFines();
    const overdueBillCount = await this.billRepo.count({
      where: { status: CommissionBillStatus.OVERDUE },
    });
    return { success: true, overdueBillCount };
  }

  private enrichBill(bill: CommissionBill) {
    const commissionAmount = Number(bill.commissionAmount);
    const storedFineAmount = Number(bill.fineAmount || 0);
    const videoUploadFees = Number(bill.videoUploadFees ?? 0);
    const adCampaignFees = Number(bill.adCampaignFees ?? 0);
    const isPaid = bill.status === CommissionBillStatus.PAID;
    const isSuspended = bill.shop?.status === ShopStatus.SUSPENDED;
    const daysOverdue = isPaid ? 0 : isSuspended ? Number(bill.daysOverdue || 0) : Math.max(Number(bill.daysOverdue || 0), daysOverdueFromFridayDue(bill.billDate));
    const fineAmount = isPaid ? 0 : isSuspended ? storedFineAmount : Math.max(storedFineAmount, daysOverdue * FINE_PER_DAY);
    const status = isPaid ? CommissionBillStatus.PAID : daysOverdue > 0 ? CommissionBillStatus.OVERDUE : bill.status;

    return {
      id: bill.id,
      shopId: bill.shopId,
      shop: bill.shop ? { id: bill.shop.id, name: bill.shop.name } : null,
      billDate: bill.billDate,
      weekStartDate: bill.weekStartDate,
      weekLabel: bill.weekStartDate
        ? formatWeekLabel(bill.weekStartDate, bill.billDate)
        : bill.billDate,
      orderCount: bill.orderCount,
      totalOrderValue: Number(bill.totalOrderValue),
      commissionAmount,
      videoUploadFees,
      adCampaignFees,
      fineAmount,
      totalDue: isPaid ? 0 : commissionBillTotalDue({ commissionAmount, fineAmount, videoUploadFees, adCampaignFees }),
      daysOverdue,
      status,
      razorpayOrderId: bill.razorpayOrderId,
      razorpayPaymentId: bill.razorpayPaymentId,
      adminPaymentRef: bill.adminPaymentRef,
      adminNote: bill.adminNote,
      paidAt: bill.paidAt,
      createdAt: bill.createdAt,
      updatedAt: bill.updatedAt,
    };
  }
}
