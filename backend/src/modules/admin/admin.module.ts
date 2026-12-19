import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';
import { ModerationService } from './moderation.service';
import { CommissionService } from './commission.service';
import { FraudDetectionService } from './fraud-detection.service';
import { Shop, ShopStatus } from '../../core/entities/shop.entity';
import { Product, ProductStatus } from '../../core/entities/product.entity';
import { Order } from '../../core/entities/order.entity';
import { User } from '../../core/entities/user.entity';
import { Transaction } from '../../core/entities/transaction.entity';
import { ReturnRequest } from '../../core/entities/return-request.entity';
import { Subscription } from '../../core/entities/subscription.entity';
import { Category } from '../../core/entities/category.entity';
import { NotificationsModule } from '../notifications/notifications.module';
import { CommissionRatesModule } from '../catalog/commission-rates.module';
import { SellerModule } from '../seller/seller.module';
import { AdCampaignService } from '../seller/ad-campaign.service';
import { StaffMember } from '../../core/entities/staff-member.entity';
import { AdminPasswordResetAudit } from '../../core/entities/admin-password-reset-audit.entity';
import { ShopSuspensionAudit } from '../../core/entities/shop-suspension-audit.entity';
import { CommissionBill } from '../../core/entities/commission-bill.entity';
import { AdminPasswordResetService } from './admin-password-reset.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Shop,
      Product,
      Order,
      User,
      Transaction,
      ReturnRequest,
      Subscription,
      Category,
      StaffMember,
      AdminPasswordResetAudit,
      ShopSuspensionAudit,
      CommissionBill,
    ]),
    NotificationsModule,
    CommissionRatesModule,
    SellerModule,
  ],
  controllers: [AdminController],
  providers: [AdminService, ModerationService, CommissionService, FraudDetectionService, AdminPasswordResetService],
  exports: [AdminService],
})
export class AdminModule {}
