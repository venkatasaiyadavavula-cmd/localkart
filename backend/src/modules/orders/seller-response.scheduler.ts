import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { OrdersService } from './orders.service';

@Injectable()
export class SellerResponseScheduler implements OnModuleInit {
  private readonly logger = new Logger(SellerResponseScheduler.name);

  constructor(private readonly orders: OrdersService) {}

  async onModuleInit() {
    await this.run();
  }

  @Cron('*/1 * * * *')
  async run() {
    try {
      await this.orders.expireWaitingOrders();
    } catch (error) {
      this.logger.warn('Seller response scheduler will retry on the next run');
    }
  }
}
