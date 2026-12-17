import { IsArray, IsEnum, IsOptional, IsString, IsUUID } from 'class-validator';
import { OrderStatus } from '../../../core/entities/order.entity';
import { SellerOrderReasonCode } from '../../../core/constants/order-seller-response';

export class UpdateOrderStatusDto {
  @IsEnum(OrderStatus)
  status: OrderStatus;

  @IsString()
  @IsOptional()
  notes?: string;

  @IsEnum(SellerOrderReasonCode)
  @IsOptional()
  reasonCode?: SellerOrderReasonCode;

  @IsArray()
  @IsUUID('4', { each: true })
  @IsOptional()
  outOfStockProductIds?: string[];
}
