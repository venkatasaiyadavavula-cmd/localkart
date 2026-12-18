import { BadRequestException } from '@nestjs/common';
import { Order, OrderStatus } from '../../core/entities/order.entity';
import { OrderStateMachine } from './workflows/order-state-machine';
import { OrdersService } from './orders.service';

const makeService = (status: OrderStatus) => {
  const order = { id: 'order-1', shopId: 'shop-1', status, shop: {}, customer: { phone: '', name: '' } } as Order;
  const saved: Order[] = [];
  const runner: any = {
    manager: {
      getRepository: () => ({ findOne: jest.fn(async () => order) }),
      save: jest.fn(async (value) => { saved.push({ ...value }); return value; }),
    },
    connect: jest.fn(), startTransaction: jest.fn(), commitTransaction: jest.fn(), rollbackTransaction: jest.fn(), release: jest.fn(),
  };
  const service: any = Object.create(OrdersService.prototype);
  Object.assign(service, {
    dataSource: { createQueryRunner: () => runner },
    stateMachine: new OrderStateMachine(),
    trackingGateway: { emitStatusUpdate: jest.fn(), emitLocationUpdate: jest.fn() },
    notificationsService: {},
    logger: { warn: jest.fn() },
  });
  service.emitStatus = jest.fn();
  service.notify = jest.fn();
  return { service, order, saved, runner };
};

describe('seller stage transitions', () => {
  it.each([OrderStatus.CONFIRMED, OrderStatus.PROCESSING, OrderStatus.READY_FOR_PICKUP])(
    'advances %s through only allowed transitions to out for delivery in one transaction', async (status) => {
      const { service, order, saved, runner } = makeService(status);
      const result = await service.moveOrderOutForDelivery(order.id, order.shopId);
      expect(result.status).toBe(OrderStatus.OUT_FOR_DELIVERY);
      expect(saved[0].deliveryOtp).toMatch(/^\d{6}$/);
      expect(result.deliveryOtp).toBeUndefined();
      expect(saved).toHaveLength(1);
      expect(runner.commitTransaction).toHaveBeenCalledTimes(1);
    },
  );

  it('rejects invalid jumps such as taking a waiting order directly out for delivery', async () => {
    const { service, order, saved, runner } = makeService(OrderStatus.WAITING_FOR_SELLER);
    await expect(service.moveOrderOutForDelivery(order.id, order.shopId)).rejects.toBeInstanceOf(BadRequestException);
    expect(saved).toHaveLength(0);
    expect(runner.rollbackTransaction).toHaveBeenCalledTimes(1);
  });

  it('keeps the delivery verification gate limited to the out-for-delivery state', () => {
    const machine = new OrderStateMachine();
    expect(machine.canTransition(OrderStatus.CONFIRMED, OrderStatus.OUT_FOR_DELIVERY)).toBe(false);
    expect(machine.canTransition(OrderStatus.CONFIRMED, OrderStatus.PROCESSING)).toBe(true);
    expect(machine.canTransition(OrderStatus.PROCESSING, OrderStatus.READY_FOR_PICKUP)).toBe(true);
    expect(machine.canTransition(OrderStatus.READY_FOR_PICKUP, OrderStatus.OUT_FOR_DELIVERY)).toBe(true);
    expect(machine.canTransition(OrderStatus.DELIVERED, OrderStatus.OUT_FOR_DELIVERY)).toBe(false);
  });
});
