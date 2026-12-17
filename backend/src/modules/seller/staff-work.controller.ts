import {
  Controller, Get, Post, Put, Param, Body, Query, UseGuards, Header, ForbiddenException,
} from '@nestjs/common';
import { StaffWorkService } from './staff-work.service';
import { JwtAuthGuard } from '../../core/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../core/guards/permissions.guard';
import { RequirePermissions } from '../../core/decorators/permissions.decorator';
import { CurrentUser } from '../../core/decorators/current-user.decorator';
import { CreateProductDto } from '../catalog/dto/create-product.dto';
import { UpdateProductDto } from '../catalog/dto/update-product.dto';
import { SearchQueryDto } from '../catalog/dto/search-query.dto';
import { UpdateOrderStatusDto } from '../orders/dto/update-order-status.dto';
import { UpdateDeliveryLocationDto } from '../orders/dto/update-delivery-location.dto';
import { ReadThrottle } from '../../core/decorators/read-throttle.decorator';
import { ChangePasswordDto } from '../auth/dto/change-password.dto';
import { StaffService } from './staff.service';
import { Throttle } from '@nestjs/throttler';

@Controller('staff/work')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class StaffWorkController {
  constructor(private readonly staffWorkService: StaffWorkService, private readonly staffService: StaffService) {}

  @ReadThrottle()
  @Get('me')
  getProfile(@CurrentUser() user: any) {
    return this.staffWorkService.getProfile(user);
  }

  @Throttle({ auth: { limit: 10, ttl: 60000 } })
  @Header('Cache-Control', 'no-store')
  @Header('Pragma', 'no-cache')
  @Post(['password', 'change-password'])
  changePassword(@CurrentUser() user: any, @Body() dto: ChangePasswordDto) {
    if (user.role !== 'staff') throw new ForbiddenException('Staff access required');
    return this.staffService.changePassword(user.id, dto);
  }

  @ReadThrottle()
  @Get('products')
  @RequirePermissions('products:read')
  getProducts(@CurrentUser() user: any, @Query() query: SearchQueryDto) {
    return this.staffWorkService.getProducts(user, query);
  }

  @Post('products')
  @RequirePermissions('products:write')
  createProduct(@CurrentUser() user: any, @Body() dto: CreateProductDto) {
    return this.staffWorkService.createProduct(user, dto);
  }

  @Put('products/:id')
  @RequirePermissions('products:write', 'inventory:write')
  updateProduct(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() dto: UpdateProductDto,
  ) {
    return this.staffWorkService.updateProduct(user, id, dto);
  }

  @ReadThrottle()
  @Get('orders')
  @RequirePermissions('orders:read')
  getOrders(
    @CurrentUser() user: any,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('status') status?: string,
  ) {
    return this.staffWorkService.getOrders(
      user,
      parseInt(page || '1', 10),
      parseInt(limit || '20', 10),
      status,
    );
  }

  @Put('orders/:id/status')
  @RequirePermissions('orders:write')
  updateOrderStatus(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() dto: UpdateOrderStatusDto,
  ) {
    return this.staffWorkService.updateOrderStatus(user, id, dto);
  }

  @Put('orders/:id/location')
  @RequirePermissions('orders:write')
  updateDeliveryLocation(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() dto: UpdateDeliveryLocationDto,
  ) {
    return this.staffWorkService.updateDeliveryLocation(user, id, dto);
  }

  @Post('orders/:id/verify-otp')
  @RequirePermissions('orders:write')
  verifyOrderOtp(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body('otp') otp: string,
  ) {
    return this.staffWorkService.verifyOrderOtp(user, id, otp);
  }
}
