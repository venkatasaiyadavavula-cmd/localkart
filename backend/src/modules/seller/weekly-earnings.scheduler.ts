import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Between } from 'typeorm';
import { Cron } from '@nestjs/schedule';
import { Order, OrderStatus } from '../../core/entities/order.entity';
import { Shop } from '../../core/entities/shop.entity';
import { CommissionBill } from '../../core/entities/commission-bill.entity';
import { WhatsappService } from '../notifications/whatsapp.service';
import { WEEKLY_BILL_CRON, COMMISSION_TIME_ZONE } from '../payments/commission.constants';
import { formatWeekLabel, getBillingWindowForBillDate, getMostRecentFriday } from '../payments/commission-week.util';
 
@Injectable()
export class WeeklyEarningsScheduler {
  private readonly logger = new Logger(WeeklyEarningsScheduler.name);
 
  constructor(
    @InjectRepository(Order)
    private readonly orderRepo: Repository<Order>,
    @InjectRepository(Shop)
    private readonly shopRepo: Repository<Shop>,
    @InjectRepository(CommissionBill)
    private readonly billRepo: Repository<CommissionBill>,
    private readonly whatsappService: WhatsappService,
  ) {}
 
  // Same Friday 00:00 IST cutoff as commission billing: previous Friday through Thursday.
  @Cron(WEEKLY_BILL_CRON, { timeZone: COMMISSION_TIME_ZONE })
  async sendWeeklyEarnings() {
    this.logger.log('Weekly earnings notifications: processing');
 
    const billDate = getMostRecentFriday(new Date());
    const { start, end, weekStartDate } = getBillingWindowForBillDate(billDate);
    const weekLabel = formatWeekLabel(weekStartDate, billDate);
 
    const shops = await this.shopRepo.find({ where: { status: 'approved' as any } });
 
    let sent = 0;
    let notSent = 0;
    for (const shop of shops) {
      if (!shop.contactPhone) continue;
 
      const orders = await this.orderRepo.find({
        where: {
          shopId:    shop.id,
          status:    OrderStatus.DELIVERED,
          deliveredAt: Between(start, end),
        },
      });
 
      if (orders.length === 0) continue;
 
      const grossEarnings = orders.reduce((s, o) => s + Number(o.totalAmount), 0);
      const commission    = orders.reduce((s, o) => s + Number(o.commissionAmount ?? 0), 0);
      const netEarnings   = grossEarnings - commission;
 
      try {
        const delivered = await this.whatsappService.sendWeeklyEarningsSummary(
          shop.contactPhone, shop.name, weekLabel, orders.length, grossEarnings, commission, netEarnings,
        );
        if (delivered === true) sent++; else notSent++;
      } catch {
        notSent++;
      }
    }
 
    this.logger.log(`Weekly earnings notifications: ${sent} sent, ${notSent} not sent`);
  }
 
  // API: get earnings data for seller dashboard
  async getWeeklyEarningsData(shopId: string) {
    const weeks = [];
 
    for (let w = 0; w < 8; w++) {
      const monday = new Date();
      monday.setDate(monday.getDate() - monday.getDay() - 6 - w * 7 + 1);
      monday.setHours(0, 0, 0, 0);
      const sunday = new Date(monday);
      sunday.setDate(monday.getDate() + 6);
      sunday.setHours(23, 59, 59, 999);
 
      const orders = await this.orderRepo.find({
        where: {
          shopId,
          status:    OrderStatus.DELIVERED,
          createdAt: Between(monday, sunday),
        },
      });
 
      const gross      = orders.reduce((s, o) => s + Number(o.totalAmount), 0);
      const commission = orders.reduce((s, o) => s + Number(o.commissionAmount ?? 0), 0);
 
      weeks.unshift({
        weekLabel:   `${monday.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`,
        orderCount:  orders.length,
        gross:       parseFloat(gross.toFixed(2)),
        commission:  parseFloat(commission.toFixed(2)),
        net:         parseFloat((gross - commission).toFixed(2)),
      });
    }
 
    const currentWeek = weeks[weeks.length - 1];
    const lastWeek    = weeks[weeks.length - 2];
    const growth      = lastWeek?.net > 0
      ? parseFloat((((currentWeek.net - lastWeek.net) / lastWeek.net) * 100).toFixed(1))
      : 0;
 
    return { weeks, growth, currentWeek };
  }
}
