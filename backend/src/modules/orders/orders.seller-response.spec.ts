import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { validateSync } from 'class-validator';
import { In, Not } from 'typeorm';
import { OrdersService } from './orders.service';
import { Order, OrderStatus, PaymentMethod, PaymentStatus } from '../../core/entities/order.entity';
import { OrderItem } from '../../core/entities/order-item.entity';
import { Product, ProductStatus } from '../../core/entities/product.entity';
import { Shop, ShopStatus, ManualOverride } from '../../core/entities/shop.entity';
import { User, UserRole } from '../../core/entities/user.entity';
import { OrderStateMachine } from './workflows/order-state-machine';
import { UpdateOrderStatusDto } from './dto/update-order-status.dto';
import { SellerOrderReasonCode, SELLER_REJECTION_REASONS, sellerResponseDeadline } from '../../core/constants/order-seller-response';
import { SellerResponseScheduler } from './seller-response.scheduler';

const ORDER_ID = '05e3815a-ffea-4dfa-9428-e86562276a80';
const CUSTOMER_ID = '2ef7befb-7fbb-46b4-807f-cd72ed34648a';
const SELLER_ID = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const SHOP_ID = '2ff0ecb9-9d67-4a9d-b113-df5506f24479';
const PRODUCT_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const OTHER_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-ffffffffffff';
const NOW = new Date('2026-12-15T10:00:00.000Z');
const address = { name: 'Customer', phone: '+919876543210', address: '1 Main Road', city: 'Kadapa', state: 'AP', pincode: '516001' };

const clone = <T>(value: T): T => value == null ? value : structuredClone(value);
const waiting = (overrides: Partial<Order> = {}): Order => ({
  id: ORDER_ID, orderNumber: 'LK123', customerId: CUSTOMER_ID, shopId: SHOP_ID,
  status: OrderStatus.WAITING_FOR_SELLER, paymentMethod: PaymentMethod.COD, paymentStatus: PaymentStatus.PENDING,
  sellerResponseDeadline: new Date(Date.now() + 20 * 60 * 1000), stockReservedAt: NOW, stockRestoredAt: null,
  sellerReasonCode: null, deliveryOtp: null, createdAt: NOW, totalAmount: 100,
  items: [{ id: 'item-1', orderId: ORDER_ID, productId: PRODUCT_ID, productName: 'Rice', quantity: 2 } as OrderItem],
  shop: { id: SHOP_ID, ownerId: SELLER_ID, name: 'Shop', status: ShopStatus.APPROVED, contactPhone: '+919876543210' } as Shop,
  customer: { id: CUSTOMER_ID, name: 'Customer', phone: '+919876543210', email: 'customer@example.test', password: 'private' } as User,
  ...overrides,
} as Order);

function harness(seed: Order[] = []) {
  const orders = new Map(seed.map((order) => [order.id, clone(order)]));
  const products = new Map<string, any>([[PRODUCT_ID, { id: PRODUCT_ID, shopId: SHOP_ID, name: 'Rice', stock: 8, orderCount: 0, status: ProductStatus.APPROVED, categoryType: 'groceries', shop: { id: SHOP_ID, ownerId: SELLER_ID, status: ShopStatus.APPROVED } }]]);
  const shop = { id: SHOP_ID, ownerId: SELLER_ID, name: 'Shop', status: ShopStatus.APPROVED, manualOverride: ManualOverride.FORCE_OPEN, contactPhone: '+919876543210', totalOrders: 0 };
  const user = { id: CUSTOMER_ID, role: UserRole.CUSTOMER, name: 'Customer', phone: '+919876543210', email: 'customer@example.test' };
  const getOrder = (id: string) => orders.has(id) ? clone(orders.get(id)) : null;
  const orderRepository = {
    create: jest.fn((data) => ({ ...data, id: 'new-order' })),
    findOne: jest.fn(async ({ where }) => getOrder(where.id)),
    find: jest.fn(async (options) => [...orders.values()].filter((order) => [OrderStatus.WAITING_FOR_SELLER, OrderStatus.PENDING_OTP].includes(order.status) && (!order.sellerResponseDeadline || new Date(order.sellerResponseDeadline).getTime() <= (options.where[1].sellerResponseDeadline.value as Date).getTime())).map((order) => ({ id: order.id }))),
    findAndCount: jest.fn(async () => [[...orders.values()].map(clone), orders.size]),
    save: jest.fn(async (order) => { orders.set(order.id, clone(order)); return order; }),
  };
  const orderItemRepository = { create: jest.fn((data) => ({ id: `item-${data.productId}`, ...data })) };
  const productRepository = {};
  const shopRepository = { findOne: jest.fn(async () => clone(shop)) };
  const userRepository = { findOne: jest.fn(async () => clone(user)) };
  const transactionRepository = {};
  const returnRepository = { findOne: jest.fn(async () => null) };
  const cart = { validateCartForCheckout: jest.fn(async () => ({ cart: { items: [{ productId: PRODUCT_ID, shopId: SHOP_ID, name: 'Rice', price: 50, quantity: 2 }] }, products: [clone(products.get(PRODUCT_ID))] })), clearCart: jest.fn(async () => undefined) };
  const notifications = {
    sendOrderConfirmationEmail: jest.fn(async () => true),
    sendOrderPlacedWhatsApp: jest.fn(async () => true),
    sendNewOrderWhatsApp: jest.fn(async () => true),
    sendOrderStatusWhatsApp: jest.fn(async () => true),
    sendDeliveryOtp: jest.fn(async () => true),
  };
  const tracking = { emitStatusUpdate: jest.fn(), emitLocationUpdate: jest.fn() };
  const getRepository = jest.fn((entity) => {
    if (entity === Order) return {
      findOne: jest.fn(async ({ where }) => getOrder(where.id)),
      count: jest.fn(async ({ where }) => [...orders.values()].filter((order) => order.customerId === where[0].customerId && [OrderStatus.WAITING_FOR_SELLER, OrderStatus.PENDING_OTP].includes(order.status) && (!order.sellerResponseDeadline || new Date(order.sellerResponseDeadline).getTime() > (where[1].sellerResponseDeadline.value as Date).getTime())).length),
    };
    if (entity === User) return { findOne: jest.fn(async () => clone(user)) };
    if (entity === Product) return {
      findOne: jest.fn(async ({ where }) => clone(products.get(where.id))),
      createQueryBuilder: jest.fn(() => ({ setLock: jest.fn().mockReturnThis(), where: jest.fn().mockReturnThis(), getOne: jest.fn(async () => clone(products.get(PRODUCT_ID))) })),
    };
    return {};
  });
  const manager = {
    getRepository,
    save: jest.fn(async (entity) => {
      if (entity.orderNumber) { const previous = orders.get(entity.id); orders.set(entity.id, clone({ ...previous, ...entity, items: entity.items ?? previous?.items ?? [] })); }
      else if (entity.orderId && entity.productId) { const order = orders.get(entity.orderId); if (order) order.items = [...(order.items ?? []), clone(entity)]; }
      else if (entity.stock !== undefined) { products.set(entity.id, clone(entity)); }
      return entity;
    }),
    increment: jest.fn(async (entity, where, field, quantity) => { if (entity === Product) { const product = products.get(where.id); if (product) product[field] = (product[field] ?? 0) + quantity; } }),
    decrement: jest.fn(async (entity, where, field, quantity) => { if (entity === Product) { const product = products.get(where.id); if (product) product[field] = (product[field] ?? 0) - quantity; } }),
    update: jest.fn(async (entity, where, data) => { if (entity === Product) for (const id of where.id.value) { const product = products.get(id); if (product) Object.assign(product, data); } }),
  };
  const runner = { connect: jest.fn(), startTransaction: jest.fn(), commitTransaction: jest.fn(), rollbackTransaction: jest.fn(), release: jest.fn(), manager };
  const locks = new Map<string, Promise<void>>();
  const managedOrder = getRepository(Order) as any;
  const findManagedOrder = managedOrder.findOne.getMockImplementation();
  managedOrder.findOne.mockImplementation(async (options) => {
    const value = await findManagedOrder(options);
    if (options.lock && value) {
      const previous = locks.get(value.id) ?? Promise.resolve();
      let release: () => void = () => {};
      const current = new Promise<void>((resolve) => { release = resolve; });
      locks.set(value.id, current);
      await previous;
      const data = getOrder(value.id);
      const originalCommit = runner.commitTransaction.getMockImplementation();
      const originalRollback = runner.rollbackTransaction.getMockImplementation();
      runner.commitTransaction.mockImplementationOnce(async () => { if (originalCommit) await originalCommit(); release(); });
      runner.rollbackTransaction.mockImplementationOnce(async () => { if (originalRollback) await originalRollback(); release(); });
      return data;
    }
    return value;
  });
  getRepository.mockImplementation((entity) => entity === Order ? managedOrder : entity === User ? { findOne: jest.fn(async () => clone(user)) } : entity === Product ? { findOne: jest.fn(async ({ where }) => clone(products.get(where.id))), createQueryBuilder: jest.fn(() => ({ setLock: jest.fn().mockReturnThis(), where: jest.fn().mockReturnThis(), getOne: jest.fn(async () => clone(products.get(PRODUCT_ID))) })) } : {});
  const dataSource = { createQueryRunner: jest.fn(() => runner) };
  const service = new OrdersService(orderRepository as any, orderItemRepository as any, productRepository as any, shopRepository as any, userRepository as any, transactionRepository as any, returnRepository as any, cart as any, dataSource as any, new OrderStateMachine(), notifications as any, tracking as any, { resolveDeliveryCharge: jest.fn(() => 0) } as any, { getRatesMap: jest.fn(async () => ({ groceries: 2 })) } as any);
  return { service, orders, products, orderRepository, manager, runner, cart, notifications, tracking, getRepository };
}

const seller = (service: OrdersService, status: OrderStatus, reasonCode?: SellerOrderReasonCode, outOfStockProductIds?: string[]) => service.updateOrderStatusBySeller(ORDER_ID, SELLER_ID, { status, reasonCode, outOfStockProductIds });

describe('seller response order flow', () => {
  it('creates a waiting order without an order-confirmation code and reserves stock', async () => {
    const h = harness();
    const before = Date.now();
    const result = await h.service.createOrder(CUSTOMER_ID, { shippingAddress: address });
    expect(result.status).toBe(OrderStatus.WAITING_FOR_SELLER);
    expect(result.deliveryOtp).toBeUndefined();
    expect(result.sellerResponseDeadline.getTime()).toBeGreaterThanOrEqual(before + 20 * 60 * 1000);
    expect(result.sellerResponseDeadline.getTime()).toBeLessThanOrEqual(Date.now() + 20 * 60 * 1000);
    expect(h.products.get(PRODUCT_ID).stock).toBe(6);
    expect(new Date(h.orders.get('new-order').stockReservedAt).getTime()).toBeGreaterThan(0);
    expect(h.manager.save).toHaveBeenCalled();
    expect(h.getRepository).toHaveBeenCalledWith(User);
    expect(h.cart.clearCart).toHaveBeenCalledWith(CUSTOMER_ID);
    expect(h.notifications.sendDeliveryOtp).not.toHaveBeenCalled();
  });

  it('caps each customer at three live waiting orders across shops, including legacy pending_otp', async () => {
    const h = harness([
      waiting({ id: 'one', sellerResponseDeadline: new Date(Date.now() + 60000) }),
      waiting({ id: 'two', shopId: 'other-shop', sellerResponseDeadline: new Date(Date.now() + 60000) }),
      waiting({ id: 'three', status: OrderStatus.PENDING_OTP, sellerResponseDeadline: null }),
    ]);
    await expect(h.service.createOrder(CUSTOMER_ID, { shippingAddress: address })).rejects.toThrow(/up to 3 orders waiting/i);
    expect(h.products.get(PRODUCT_ID).stock).toBe(8);
    expect(h.runner.rollbackTransaction).toHaveBeenCalled();
  });

  it('does not count an expired waiting order against the cap', async () => {
    const h = harness([waiting({ id: 'one', sellerResponseDeadline: new Date(Date.now() - 1000) })]);
    const result = await h.service.createOrder(CUSTOMER_ID, { shippingAddress: address });
    expect(result.status).toBe(OrderStatus.WAITING_FOR_SELLER);
  });

  it('accepts once, clears any legacy code, and does not restore stock', async () => {
    const h = harness([waiting({ deliveryOtp: '654321' })]);
    const first = await seller(h.service, OrderStatus.CONFIRMED);
    const second = await seller(h.service, OrderStatus.CONFIRMED);
    expect(first.status).toBe(OrderStatus.CONFIRMED);
    expect(first.confirmedAt).toBeInstanceOf(Date);
    expect(first.deliveryOtp).toBeUndefined();
    expect(second.status).toBe(OrderStatus.CONFIRMED);
    expect(h.products.get(PRODUCT_ID).stock).toBe(8);
    expect(h.manager.increment).not.toHaveBeenCalled();
    expect(h.tracking.emitStatusUpdate).toHaveBeenCalledWith(ORDER_ID, expect.objectContaining({ status: 'confirmed' }));
  });

  it.each(SELLER_REJECTION_REASONS)('rejects with %s and restores stock exactly once', async (code) => {
    const h = harness([waiting()]);
    const result = await seller(h.service, OrderStatus.REJECTED, code);
    const repeat = await seller(h.service, OrderStatus.REJECTED, code);
    expect(result.status).toBe(OrderStatus.REJECTED);
    expect(result.sellerReasonCode).toBe(code);
    expect(repeat.sellerReasonCode).toBe(code);
    expect(new Date(h.orders.get(ORDER_ID).stockRestoredAt).getTime()).toBeGreaterThan(0);
    expect(h.products.get(PRODUCT_ID).stock).toBe(10);
    expect(h.manager.increment).toHaveBeenCalledTimes(1);
    expect(h.notifications.sendOrderStatusWhatsApp).toHaveBeenCalledTimes(1);
  });

  it('requires exactly one fixed rejection reason; free text is never stored', async () => {
    const h = harness([waiting()]);
    await expect(seller(h.service, OrderStatus.REJECTED)).rejects.toThrow(/select one valid rejection reason/i);
    await expect(seller(h.service, OrderStatus.REJECTED, SellerOrderReasonCode.SELLER_NO_RESPONSE)).rejects.toThrow(/select one valid rejection reason/i);
    const dto = Object.assign(new UpdateOrderStatusDto(), { status: OrderStatus.REJECTED, reasonCode: 'FREE_TEXT' });
    expect(validateSync(dto).some((error) => error.property === 'reasonCode')).toBe(true);
    expect(h.orders.get(ORDER_ID).sellerReasonCode).toBeNull();
  });

  it('optionally marks only ordered products out of stock for OUT_OF_STOCK', async () => {
    const h = harness([waiting()]);
    await seller(h.service, OrderStatus.REJECTED, SellerOrderReasonCode.OUT_OF_STOCK, [PRODUCT_ID]);
    expect(h.products.get(PRODUCT_ID).status).toBe(ProductStatus.OUT_OF_STOCK);
    expect(h.products.get(PRODUCT_ID).stock).toBe(10);
    const invalid = harness([waiting()]);
    await expect(seller(invalid.service, OrderStatus.REJECTED, SellerOrderReasonCode.OUT_OF_STOCK, [OTHER_ID])).rejects.toThrow(/only products from this order/i);
  });

  it('never turns an archived product back into an out-of-stock one', async () => {
    const h = harness([waiting()]);
    await seller(h.service, OrderStatus.REJECTED, SellerOrderReasonCode.OUT_OF_STOCK, [PRODUCT_ID]);
    expect(h.manager.update).toHaveBeenCalledWith(
      Product,
      { id: In([PRODUCT_ID]), status: Not(ProductStatus.ARCHIVED) },
      { status: ProductStatus.OUT_OF_STOCK },
    );
  });

  it('auto-cancels at the deadline and is safe on repeated scheduler runs', async () => {
    const h = harness([waiting({ sellerResponseDeadline: new Date(NOW.getTime() - 1) })]);
    await h.service.expireWaitingOrders(NOW);
    await h.service.expireWaitingOrders(NOW);
    expect(h.orders.get(ORDER_ID).status).toBe(OrderStatus.CANCELLED);
    expect(h.orders.get(ORDER_ID).sellerReasonCode).toBe(SellerOrderReasonCode.SELLER_NO_RESPONSE);
    expect(h.products.get(PRODUCT_ID).stock).toBe(10);
    expect(h.manager.increment).toHaveBeenCalledTimes(1);
    expect(h.notifications.sendOrderStatusWhatsApp).toHaveBeenCalledWith('+919876543210', 'Customer', 'LK123', 'seller_no_response');
  });

  it('initializes legacy pending_otp on startup and gives it a fresh 20-minute window', async () => {
    const h = harness([waiting({ status: OrderStatus.PENDING_OTP, sellerResponseDeadline: null, stockReservedAt: null })]);
    const scheduler = new SellerResponseScheduler({ expireWaitingOrders: (now?: Date) => h.service.expireWaitingOrders(now ?? NOW) } as any);
    await scheduler.onModuleInit();
    expect(new Date(h.orders.get(ORDER_ID).sellerResponseDeadline).getTime()).toBe(sellerResponseDeadline(NOW).getTime());
    expect(new Date(h.orders.get(ORDER_ID).stockReservedAt).getTime()).toBe(NOW.getTime());
    await h.service.expireWaitingOrders(new Date(NOW.getTime() + 20 * 60 * 1000));
    expect(h.orders.get(ORDER_ID).status).toBe(OrderStatus.CANCELLED);
    expect(h.products.get(PRODUCT_ID).stock).toBe(10);
  });

  it('customer can cancel while waiting; repeat cancellation does not restore twice', async () => {
    const h = harness([waiting()]);
    await h.service.cancelOrder(ORDER_ID, CUSTOMER_ID, 'Changed mind');
    await h.service.cancelOrder(ORDER_ID, CUSTOMER_ID);
    expect(h.orders.get(ORDER_ID).status).toBe(OrderStatus.CANCELLED);
    expect(h.orders.get(ORDER_ID).cancellationReason).toBe('Changed mind');
    expect(h.products.get(PRODUCT_ID).stock).toBe(10);
    expect(h.manager.increment).toHaveBeenCalledTimes(1);
  });

  it('rejects a seller response after the deadline and still restores stock once', async () => {
    const h = harness([waiting({ sellerResponseDeadline: new Date(Date.now() - 1000) })]);
    await expect(seller(h.service, OrderStatus.CONFIRMED)).rejects.toThrow(/response window has ended/i);
    expect(h.orders.get(ORDER_ID).status).toBe(OrderStatus.CANCELLED);
    expect(h.orders.get(ORDER_ID).sellerReasonCode).toBe(SellerOrderReasonCode.SELLER_NO_RESPONSE);
    expect(h.products.get(PRODUCT_ID).stock).toBe(10);
    expect(h.runner.rollbackTransaction).not.toHaveBeenCalled();
  });

  it('does not let WhatsApp failures break order creation or seller response', async () => {
    const h = harness();
    h.notifications.sendOrderPlacedWhatsApp.mockImplementation(() => { throw new Error('provider unavailable'); });
    h.notifications.sendNewOrderWhatsApp.mockRejectedValue(new Error('provider unavailable'));
    const result = await h.service.createOrder(CUSTOMER_ID, { shippingAddress: address });
    expect(result.status).toBe(OrderStatus.WAITING_FOR_SELLER);
    expect(h.runner.rollbackTransaction).not.toHaveBeenCalled();
    const second = harness([waiting()]);
    second.notifications.sendOrderStatusWhatsApp.mockRejectedValue(new Error('provider unavailable'));
    await expect(seller(second.service, OrderStatus.CONFIRMED)).resolves.toMatchObject({ status: OrderStatus.CONFIRMED });
  });

  it('shows Delivery Code only to the owning customer when out for delivery', async () => {
    const h = harness([waiting({ status: OrderStatus.OUT_FOR_DELIVERY, deliveryOtp: '654321' })]);
    const customer = await h.service.getOrderById(ORDER_ID, CUSTOMER_ID, UserRole.CUSTOMER);
    expect(customer.deliveryOtp).toBe('654321');
    const sellerView = await h.service.getOrderById(ORDER_ID, SELLER_ID, UserRole.SELLER);
    expect(sellerView.deliveryOtp).toBeUndefined();
    const staff = await h.service.getOrderById(ORDER_ID, 'staff', 'staff', SHOP_ID);
    expect(staff.deliveryOtp).toBeUndefined();
    await expect(h.service.getOrderById(ORDER_ID, OTHER_ID, UserRole.CUSTOMER)).rejects.toThrow(ForbiddenException);
    const list = await h.service.getUserOrders(CUSTOMER_ID, 1, 20);
    expect(list.data[0].deliveryOtp).toBe('654321');
  });

  it('does not accept a waiting order via Delivery Code; it only verifies delivery', async () => {
    const h = harness([waiting({ status: OrderStatus.PENDING_OTP, deliveryOtp: '654321' })]);
    await expect(h.service.verifyDeliveryOtp(ORDER_ID, '654321', { id: CUSTOMER_ID, role: UserRole.CUSTOMER })).rejects.toThrow(/only when the order is out for delivery/i);
    h.orders.set(ORDER_ID, waiting({ status: OrderStatus.OUT_FOR_DELIVERY, deliveryOtp: '654321' }));
    const result = await h.service.verifyDeliveryOtp(ORDER_ID, '654321', { id: CUSTOMER_ID, role: UserRole.CUSTOMER });
    expect(result.order.status).toBe(OrderStatus.DELIVERED);
    expect(result.order.deliveryOtp).toBeNull();
  });

  it('expiry and seller accept serialize to one outcome and never restore stock twice', async () => {
    const h = harness([waiting({ sellerResponseDeadline: new Date(Date.now() - 1000) })]);
    const results = await Promise.allSettled([seller(h.service, OrderStatus.CONFIRMED), h.service.expireWaitingOrders(new Date())]);
    expect(results.some((result) => result.status === 'rejected')).toBe(true);
    expect(h.orders.get(ORDER_ID).status).toBe(OrderStatus.CANCELLED);
    expect(h.products.get(PRODUCT_ID).stock).toBe(10);
    expect(h.manager.increment).toHaveBeenCalledTimes(1);
  });

  it('Razorpay creation reserves stock without recording order metrics until paid', async () => {
    const h = harness();
    process.env.PAYMENTS_ENABLED = 'true';
    const order = await h.service.createOrder(CUSTOMER_ID, { shippingAddress: address, paymentMethod: PaymentMethod.RAZORPAY });
    expect(order.paymentMethod).toBe(PaymentMethod.RAZORPAY);
    expect(h.products.get(PRODUCT_ID).stock).toBe(6);
    expect(h.products.get(PRODUCT_ID).orderCount).toBe(0);
    await h.service.confirmPaidOrder(order.id, 'pay_first');
    await h.service.confirmPaidOrder(order.id, 'pay_first');
    expect(h.products.get(PRODUCT_ID).orderCount).toBe(2);
    expect(h.products.get(PRODUCT_ID).stock).toBe(6);
    delete process.env.PAYMENTS_ENABLED;
  });

  it('payment does not accept a waiting order or decrement reserved stock twice', async () => {
    const h = harness([waiting({ paymentMethod: PaymentMethod.RAZORPAY })]);
    const first = await h.service.confirmPaidOrder(ORDER_ID, 'pay_1');
    const second = await h.service.confirmPaidOrder(ORDER_ID, 'pay_1');
    expect(first.status).toBe(OrderStatus.WAITING_FOR_SELLER);
    expect(first.paymentStatus).toBe(PaymentStatus.PAID);
    expect(second.paymentStatus).toBe(PaymentStatus.PAID);
    expect(h.products.get(PRODUCT_ID).stock).toBe(8);
    expect(h.manager.decrement).not.toHaveBeenCalled();
  });
});
