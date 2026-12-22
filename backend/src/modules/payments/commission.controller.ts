import {
  Controller, Get, Post, Param, Body,
  UseGuards, Request, Query, NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CommissionService } from './commission.service';
import { JwtAuthGuard } from '../../core/guards/jwt-auth.guard';
import { RolesGuard } from '../../core/guards/roles.guard';
import { Roles } from '../../core/decorators/roles.decorator';
import { UserRole } from '../../core/entities/user.entity';
import { Shop, ShopSuspensionReason } from '../../core/entities/shop.entity';
import { assertPaymentsEnabled } from './payments.config';
import { ReadThrottle } from '../../core/decorators/read-throttle.decorator';

@Controller('commission')
@UseGuards(JwtAuthGuard)
export class CommissionController {
  constructor(
    private readonly commissionService: CommissionService,
    @InjectRepository(Shop)
    private readonly shopRepository: Repository<Shop>,
  ) {}

  private async resolveShopId(user: { id: string; shopId?: string }): Promise<string> {
    if (user.shopId) return user.shopId;
    const shop = await this.shopRepository.findOne({ where: { ownerId: user.id } });
    if (!shop) throw new NotFoundException('Shop not found');
    return shop.id;
  }

  @ReadThrottle()
  @Get('my-suspension-status')
  @Roles(UserRole.SELLER)
  @UseGuards(RolesGuard)
  async getMySuspensionStatus(@Request() req: any) {
    const shopId = await this.resolveShopId(req.user);
    return this.commissionService.getSuspensionStatusForShop(shopId);
  }

  // Seller: accrued delivered-order commission not yet linked to any bill.
  @ReadThrottle()
  @Get('my-accrued')
  @Roles(UserRole.SELLER)
  @UseGuards(RolesGuard)
  async getMyAccruedCommission(@Request() req: any) {
    const shopId = await this.resolveShopId(req.user);
    return this.commissionService.getAccruedCommissionForShop(shopId);
  }

  // Seller: get my bills
  @ReadThrottle()
  @Get('my-bills')
  @Roles(UserRole.SELLER)
  @UseGuards(RolesGuard)
  async getMyBills(
    @Request() req: any,
    @Query('page') page = '1',
    @Query('limit') limit = '30',
  ) {
    const shopId = await this.resolveShopId(req.user);
    return this.commissionService.getShopBills(shopId, +page, +limit);
  }

  // Seller: initiate payment for a specific bill
  @Post('pay/:billId')
  @Roles(UserRole.SELLER)
  @UseGuards(RolesGuard)
  async initiatePayment(@Request() req: any, @Param('billId') billId: string) {
    assertPaymentsEnabled();
    const shopId = await this.resolveShopId(req.user);
    return this.commissionService.createCommissionPaymentOrder(shopId, billId);
  }

  // Seller: verify payment after Razorpay callback
  @Post('verify/:billId')
  @Roles(UserRole.SELLER)
  @UseGuards(RolesGuard)
  async verifyPayment(
    @Request() req: any,
    @Param('billId') billId: string,
    @Body() body: {
      razorpayPaymentId: string;
      razorpayOrderId:   string;
      razorpaySignature: string;
    },
  ) {
    assertPaymentsEnabled();
    const shopId = await this.resolveShopId(req.user);
    return this.commissionService.verifyCommissionPayment(
      shopId,
      billId,
      body.razorpayPaymentId,
      body.razorpayOrderId,
      body.razorpaySignature,
    );
  }

  // Admin: at-risk bills include due-today pending bills and overdue bills.
  @ReadThrottle()
  @Get('admin/overdue')
  @Roles(UserRole.ADMIN)
  @UseGuards(RolesGuard)
  async getOverdue() {
    return this.commissionService.getOverdueShops();
  }

  // Admin: paginated bills
  @ReadThrottle()
  @Get('admin/bills')
  @Roles(UserRole.ADMIN)
  @UseGuards(RolesGuard)
  async getAdminBills(
    @Query('status') status?: string,
    @Query('shopId') shopId?: string,
    @Query('week') week?: string,
    @Query('page') page = '1',
    @Query('limit') limit = '20',
  ) {
    return this.commissionService.getAdminBills({
      status,
      shopId,
      week,
      page: +page,
      limit: +limit,
    });
  }

  // Admin: platform summary
  @ReadThrottle()
  @Get('admin/summary')
  @Roles(UserRole.ADMIN)
  @UseGuards(RolesGuard)
  async getAdminSummary() {
    return this.commissionService.getAdminSummary();
  }

  // Admin: per-shop bill history
  @ReadThrottle()
  @Get('admin/shops/:shopId/bills')
  @Roles(UserRole.ADMIN)
  @UseGuards(RolesGuard)
  async getAdminShopBills(
    @Param('shopId') shopId: string,
    @Query('page') page = '1',
    @Query('limit') limit = '30',
  ) {
    return this.commissionService.getAdminShopBills(shopId, +page, +limit);
  }

  @Post('admin/shops/:shopId/suspend')
  @Roles(UserRole.ADMIN)
  @UseGuards(RolesGuard)
  async suspendShop(@Request() req: any, @Param('shopId') shopId: string, @Body() body: { reason: ShopSuspensionReason; note?: string }) {
    return this.commissionService.manualSuspendShop(shopId, req.user.id, body?.reason, body?.note);
  }

  @Post('admin/shops/:shopId/reactivate')
  @Roles(UserRole.ADMIN)
  @UseGuards(RolesGuard)
  async reactivateShop(@Request() req: any, @Param('shopId') shopId: string) {
    return this.commissionService.manualReactivateShop(shopId, req.user.id);
  }

  // Admin: manually mark bill paid
  @Post('admin/bills/:billId/mark-paid')
  @Roles(UserRole.ADMIN)
  @UseGuards(RolesGuard)
  async markBillPaid(
    @Request() req: any,
    @Param('billId') billId: string,
    @Body() body: { paymentRef?: string; note?: string },
  ) {
    return this.commissionService.markBillPaidAdmin(billId, body.paymentRef, body.note, req.user.id);
  }

  // Admin: trigger overdue fines job
  @Post('admin/apply-fines')
  @Roles(UserRole.ADMIN)
  @UseGuards(RolesGuard)
  async applyFines() {
    return this.commissionService.applyFinesAdmin();
  }

  // Admin: manually trigger weekly bill generation (for testing)
  @Post('admin/generate-today')
  @Roles(UserRole.ADMIN)
  @UseGuards(RolesGuard)
  async generateToday() {
    const { skippedReason } = await this.commissionService.generateWeeklyBills();
    if (skippedReason) return { success: false, message: skippedReason };
    return { success: true, message: 'Weekly commission bills generated for deliveries up to Thursday, including any not yet billed.' };
  }
}
