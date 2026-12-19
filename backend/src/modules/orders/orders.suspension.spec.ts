import { BadRequestException } from '@nestjs/common';
import { OrdersService } from './orders.service';
import { Order, OrderStatus, PaymentMethod, PaymentStatus } from '../../core/entities/order.entity';
import { OrderItem } from '../../core/entities/order-item.entity';
import { Product } from '../../core/entities/product.entity';
import { Shop, ShopStatus } from '../../core/entities/shop.entity';
import { User, UserRole } from '../../core/entities/user.entity';
import { OrderStateMachine } from './workflows/order-state-machine';
import { SellerOrderReasonCode } from '../../core/constants/order-seller-response';

// This focused integration test reuses the real seller-response path and a locked in-memory transaction.
describe('seller order response after a shop suspension', () => {
  it('cancels a waiting request with the customer-visible reason and restores inventory exactly once', async () => {
    const productId = 'product-1';
    const row: any = {
      id: 'order-1', orderNumber: 'LK-1', customerId: 'customer-1', shopId: 'shop-1',
      status: OrderStatus.WAITING_FOR_SELLER, paymentMethod: PaymentMethod.COD, paymentStatus: PaymentStatus.PENDING,
      sellerResponseDeadline: new Date(Date.now() + 60_000), stockReservedAt: new Date(), stockRestoredAt: null,
      items: [{ id: 'item-1', orderId: 'order-1', productId, productName: 'Rice', quantity: 2 } as OrderItem],
      shop: { id: 'shop-1', ownerId: 'seller-1', status: ShopStatus.SUSPENDED } as Shop,
      customer: { id: 'customer-1', role: UserRole.CUSTOMER, name: 'Customer' } as User,
    } as Order;
    let stock = 0;
    let current = structuredClone(row);
    const orderRepo: any = { findOne: jest.fn(async () => structuredClone(current)) };
    const manager: any = {
      getRepository: jest.fn(() => orderRepo),
      save: jest.fn(async (value) => { current = structuredClone(value); return value; }),
      increment: jest.fn(async (_entity, _where, _field, qty) => { stock += qty; }),
      decrement: jest.fn(), update: jest.fn(),
    };
    const runner: any = { connect: jest.fn(), startTransaction: jest.fn(), commitTransaction: jest.fn(), rollbackTransaction: jest.fn(), release: jest.fn(), manager };
    const orderRepository: any = { findOne: jest.fn(async () => structuredClone(current)), save: jest.fn(async (value) => { current = structuredClone(value); return value; }) };
    const service = new OrdersService(
      orderRepository, {} as any, {} as any, { findOne: jest.fn().mockResolvedValue({ id: 'shop-1', ownerId: 'seller-1', status: ShopStatus.SUSPENDED }) } as any, {} as any, {} as any, {} as any, {} as any,
      { createQueryRunner: jest.fn(() => runner) } as any,
      new OrderStateMachine(), { sendOrderStatusWhatsApp: jest.fn() } as any, { emitStatusUpdate: jest.fn() } as any,
      {} as any, {} as any,
    );

    await expect(service.updateOrderStatusBySeller('order-1', 'seller-1', { status: OrderStatus.CONFIRMED } as any))
      .rejects.toThrow(new BadRequestException('This shop is temporarily unavailable. The order was cancelled.'));
    expect(current.status).toBe(OrderStatus.CANCELLED);
    expect(current.cancellationReason).toBe('This shop is temporarily unavailable');
    expect(stock).toBe(2);
    expect(runner.commitTransaction).toHaveBeenCalledTimes(1);
    expect(runner.rollbackTransaction).not.toHaveBeenCalled();
  });
});
