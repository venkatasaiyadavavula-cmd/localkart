import {
  Injectable,
  BadRequestException,
  NotFoundException,
  ForbiddenException,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource, EntityManager, In, IsNull, LessThanOrEqual, MoreThan, Not } from 'typeorm';
import { Order, OrderStatus, PaymentMethod, PaymentStatus } from '../../core/entities/order.entity';
import { ReturnRequest } from '../../core/entities/return-request.entity';
import { OrderItem } from '../../core/entities/order-item.entity';
import { Product, ProductStatus } from '../../core/entities/product.entity';
import { Shop } from '../../core/entities/shop.entity';
import { User, UserRole } from '../../core/entities/user.entity';
import { SavedAddress, AddressType } from '../../core/entities/saved-address.entity';
import { Transaction, TransactionStatus, TransactionType } from '../../core/entities/transaction.entity';
import { CreateOrderDto } from './dto/create-order.dto';
import { UpdateOrderStatusDto } from './dto/update-order-status.dto';
import { UpdateDeliveryLocationDto } from './dto/update-delivery-location.dto';
import { OrderStateMachine } from './workflows/order-state-machine';
import { TrackingGateway } from './tracking.gateway';
import { CartService } from '../cart/cart.service';
import { NotificationsService } from '../notifications/notifications.service';
import { LocationService } from '../location/location.service';
import { CommissionRatesService } from '../catalog/commission-rates.service';
import { markOrderDelivered } from './order-delivery.util';
import { ProductCategoryType } from '../../core/entities/product.entity';
import { FALLBACK_COMMISSION_RATE } from '../../core/constants/commission-rates.constant';
import { generateOrderNumber, generateOtp } from '../../core/utils/helpers';
import { isShopCurrentlyOpen, getShopHoursStatus } from '../../core/utils/shop-hours.util';
import { isShopOrderableAndVisible, shopOrderableAndVisibleWhere } from '../../core/utils/shop-availability.util';
import { assertScopedResourceAccess } from '../../core/utils/scoped-access.util';
import {
  isSellerRejectionReason,
  MAX_WAITING_ORDERS_PER_CUSTOMER,
  SellerOrderReasonCode,
  sellerResponseDeadline,
} from '../../core/constants/order-seller-response';

const WAITING_STATUSES = [OrderStatus.WAITING_FOR_SELLER, OrderStatus.PENDING_OTP];

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    @InjectRepository(Order)
    private readonly orderRepository: Repository<Order>,
    @InjectRepository(OrderItem)
    private readonly orderItemRepository: Repository<OrderItem>,
    @InjectRepository(Product)
    private readonly productRepository: Repository<Product>,
    @InjectRepository(Shop)
    private readonly shopRepository: Repository<Shop>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(Transaction)
    private readonly transactionRepository: Repository<Transaction>,
    @InjectRepository(ReturnRequest)
    private readonly returnRepository: Repository<ReturnRequest>,
    private readonly cartService: CartService,
    private readonly dataSource: DataSource,
    private readonly stateMachine: OrderStateMachine,
    private readonly notificationsService: NotificationsService,
    private readonly trackingGateway: TrackingGateway,
    private readonly locationService: LocationService,
    private readonly commissionRatesService: CommissionRatesService,
  ) {}

  private formatOrderResponse(order: Order) {
    if (!order) return order;
    const { deliveryAddress, ...rest } = order as Order & { shippingAddress?: unknown };
    return {
      ...rest,
      status: order.status === OrderStatus.PENDING_OTP ? OrderStatus.WAITING_FOR_SELLER : order.status,
      deliveryAddress,
      shippingAddress: deliveryAddress,
    };
  }

  private isWaiting(order: Pick<Order, 'status'>): boolean {
    return WAITING_STATUSES.includes(order.status);
  }

  private notify(action: string, send: () => Promise<unknown> | undefined) {
    try {
      const result = send();
      if (result) void Promise.resolve(result).then((value) => { if (value === false && process.env.WHATSAPP_ENABLED === 'true') this.logger.warn(action); }).catch(() => this.logger.warn(action));
    } catch {
      this.logger.warn(action);
    }
  }

  private statusPayload(order: Order) {
    return { status: order.status === OrderStatus.PENDING_OTP ? OrderStatus.WAITING_FOR_SELLER : order.status, sellerReasonCode: order.sellerReasonCode ?? null, sellerResponseDeadline: order.sellerResponseDeadline ?? null };
  }

  private emitStatus(orderId: string, order: Order) {
    try { this.trackingGateway.emitStatusUpdate(orderId, this.statusPayload(order)); } catch { this.logger.warn('Could not emit order status'); }
  }

  /** Lock only the order row: PostgreSQL cannot lock a nullable side of a relation join. */
  private async lockedOrder(manager: EntityManager, where: { id: string; shopId?: string; customerId?: string }, relations: string[] = []) {
    const repository = manager.getRepository(Order);
    const locked = await repository.findOne({ where, lock: { mode: 'pessimistic_write' } });
    if (!locked || !relations.length) return locked;
    const details = await repository.findOne({ where, relations });
    if (details) {
      for (const relation of relations) if (details[relation] !== undefined) locked[relation] = details[relation];
    }
    return locked;
  }

  private async restoreStockOnce(manager: EntityManager, order: Order) {
    if (order.stockRestoredAt) return;
    const legacyCodReservation = order.paymentMethod === PaymentMethod.COD;
    if (!order.stockReservedAt && !legacyCodReservation) return;
    for (const item of order.items ?? []) {
      await manager.increment(Product, { id: item.productId }, 'stock', item.quantity);
    }
    order.stockRestoredAt = new Date();
  }

  private async reserveLegacyStock(manager: EntityManager, order: Order) {
    if (order.stockReservedAt || order.status !== OrderStatus.PENDING_OTP) return;
    if (order.paymentMethod === PaymentMethod.COD) {
      // The old COD flow already decremented stock when it created the order.
      order.stockReservedAt = order.createdAt ?? new Date();
      return;
    }
    for (const item of order.items ?? []) {
      const product = await manager.getRepository(Product).findOne({ where: { id: item.productId }, lock: { mode: 'pessimistic_write' } });
      if (!product || product.stock < item.quantity) {
        throw new BadRequestException(`Product ${item.productName} is no longer available`);
      }
    }
    for (const item of order.items ?? []) {
      await manager.decrement(Product, { id: item.productId }, 'stock', item.quantity);
    }
    order.stockReservedAt = new Date();
  }

  private async markProductsOutOfStock(manager: EntityManager, order: Order, ids?: string[]) {
    if (!ids?.length) return;
    const selected = [...new Set(ids)];
    const ordered = new Set((order.items ?? []).map((item) => item.productId));
    if (selected.some((id) => !ordered.has(id))) throw new BadRequestException('Select only products from this order.');
    await manager.update(
      Product,
      { id: In(selected), status: Not(ProductStatus.ARCHIVED) },
      { status: ProductStatus.OUT_OF_STOCK },
    );
  }

  private assertSellerNotOrderingOwnShop(
    user: User,
    cartItems: { shopId: string }[],
    products: Product[],
  ) {
    if (user.role !== UserRole.SELLER) return;

    const shopIds = [...new Set(cartItems.map((item) => item.shopId))];
    for (const sid of shopIds) {
      const ownerId = products.find((p) => p.shopId === sid)?.shop?.ownerId;
      if (ownerId === user.id) {
        throw new BadRequestException('You cannot place an order from your own shop');
      }
    }
  }

  private normalizeAddressPart(value?: string) {
    return (value ?? '').normalize('NFKC').toLocaleLowerCase('en-IN').replace(/[.,]/g, ' ').replace(/\s+/g, ' ').trim();
  }

  private canonicalAddressText(parts: { address?: string; city?: string; state?: string; pincode?: string }) {
    const suffixes = [parts.city, parts.state, parts.pincode].filter(Boolean).map((part) => this.normalizeAddressPart(part));
    const line = (parts.address ?? '').split(',').map((part) => part.trim()).filter(Boolean);
    const cleanLine = line.filter((part) => !suffixes.includes(this.normalizeAddressPart(part)));
    return [...cleanLine, parts.city, parts.state, parts.pincode].filter(Boolean).map((part) => part!.trim()).filter((part, index, all) => all.findIndex((other) => this.normalizeAddressPart(other) === this.normalizeAddressPart(part)) === index).join(', ');
  }

  private async saveOrReuseAddress(manager: EntityManager, userId: string, shipping: any, requestedType?: string) {
    // Keep this safe even if address-saving is later called outside the checkout's user-row lock.
    await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [userId]);
    const repo = manager.getRepository(SavedAddress);
    const existing = await repo.find({ where: { userId } });
    const normalize = (value: string) => this.normalizeAddressPart(value);
    const targetLine = normalize(shipping.address);
    const targetPin = normalize(shipping.pincode);
    const targetName = normalize(shipping.name);
    const coordsMatch = (address: SavedAddress) => {
      if (shipping.latitude == null || shipping.longitude == null || address.latitude == null || address.longitude == null) return false;
      const lat1 = Number(shipping.latitude) * Math.PI / 180;
      const lat2 = Number(address.latitude) * Math.PI / 180;
      const dLat = lat2 - lat1;
      const dLon = (Number(address.longitude) - Number(shipping.longitude)) * Math.PI / 180;
      const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
      return 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) <= 5;
    };
    const duplicate = existing.find((address) => {
      const text = normalize(address.fullAddress);
      const sameStructured = normalize(address.label) === targetName && targetPin && normalize(address.pincode ?? '') === targetPin && text.includes(targetLine);
      return Boolean(sameStructured || coordsMatch(address));
    });
    if (duplicate) return duplicate;
    const type = (['home', 'work', 'other'].includes(requestedType ?? '') ? requestedType : 'home') as AddressType;
    return repo.save(repo.create({
      userId, type, label: shipping.name.trim(),
      fullAddress: this.canonicalAddressText(shipping), pincode: shipping.pincode.trim(),
      latitude: shipping.latitude, longitude: shipping.longitude, isDefault: existing.length === 0,
    }));
  }

  async createOrder(userId: string, createOrderDto: CreateOrderDto) {
    const { paymentMethod = PaymentMethod.COD, deliveryNotes } = createOrderDto;
    const rawAddress = createOrderDto.shippingAddress;
    const shippingAddress = { ...rawAddress, address: this.canonicalAddressText(rawAddress) };

    if (paymentMethod === PaymentMethod.RAZORPAY && process.env.PAYMENTS_ENABLED !== 'true') {
      throw new BadRequestException('Online payment is not available. Please use Cash on Delivery.');
    }

    const { cart, products } = await this.cartService.validateCartForCheckout(userId);
    if (cart.items.length === 0) {
      throw new BadRequestException('Cart is empty');
    }

    const shopId = cart.items[0].shopId;
    const shop = await this.shopRepository.findOne({
      where: { id: shopId, ...shopOrderableAndVisibleWhere() },
    });
    if (!shop || !isShopOrderableAndVisible(shop)) {
      throw new BadRequestException('This shop is temporarily unavailable');
    }

    const isOpen = isShopCurrentlyOpen(shop);
    const hoursStatus = getShopHoursStatus(shop);

    if (!isOpen) {
      throw new BadRequestException('Shop is currently closed');
    }

    const user = await this.userRepository.findOne({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    this.assertSellerNotOrderingOwnShop(user, cart.items, products);

    const subtotal = cart.items.reduce((sum, item) => sum + item.price * item.quantity, 0);
    const deliveryCharge = this.locationService.resolveDeliveryCharge(
      shop,
      shippingAddress?.latitude,
      shippingAddress?.longitude,
      subtotal,
    );
    const totalAmount = subtotal + deliveryCharge;

    const ratesMap = await this.commissionRatesService.getRatesMap();
    const commissionRate = this.calculateCommissionRate(products, ratesMap);
    const commissionAmount = (subtotal * commissionRate) / 100;

    const orderNumber = generateOrderNumber();

    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();
    let committed = false;

    try {
      // Serialize checkout attempts for this customer, including across different shops.
      await queryRunner.manager.getRepository(User).findOne({ where: { id: userId }, lock: { mode: 'pessimistic_write' } });
      const waitingCount = await queryRunner.manager.getRepository(Order).count({
        where: [
          { customerId: userId, status: In(WAITING_STATUSES), sellerResponseDeadline: IsNull() },
          { customerId: userId, status: In(WAITING_STATUSES), sellerResponseDeadline: MoreThan(new Date()) },
        ],
      });
      if (waitingCount >= MAX_WAITING_ORDERS_PER_CUSTOMER) {
        throw new BadRequestException(`You can have up to ${MAX_WAITING_ORDERS_PER_CUSTOMER} orders waiting for sellers. Please wait for a seller to respond or cancel an existing order.`);
      }

      const order = this.orderRepository.create({
        orderNumber,
        customerId: userId,
        shopId,
        subtotal,
        totalAmount,
        deliveryCharge,
        finalAmount: totalAmount,
        commissionPercent: commissionRate,
        commissionAmount,
        paymentMethod,
        paymentStatus: PaymentStatus.PENDING,
        status: OrderStatus.WAITING_FOR_SELLER,
        sellerResponseDeadline: sellerResponseDeadline(),
        deliveryAddress: shippingAddress,
        deliveryNotes,
      });

      const savedOrder = await queryRunner.manager.save(order);

      if (createOrderDto.saveAddress) {
        await this.saveOrReuseAddress(queryRunner.manager, userId, shippingAddress, createOrderDto.addressType);
      }

      for (const item of cart.items) {
        const lockedProduct = await queryRunner.manager
          .getRepository(Product)
          .createQueryBuilder('product')
          .setLock('pessimistic_write')
          .where('product.id = :id', { id: item.productId })
          .getOne();

        if (!lockedProduct || (lockedProduct.status && lockedProduct.status !== ProductStatus.APPROVED)) {
          throw new BadRequestException(`Product ${item.name} is no longer available`);
        }
        if (lockedProduct.stock < item.quantity) {
          throw new BadRequestException(
            `Only ${lockedProduct.stock} of ${item.name} available`,
          );
        }

        const itemCommissionRate = this.getProductCommissionRate(lockedProduct, ratesMap);
        const orderItem = this.orderItemRepository.create({
          orderId: savedOrder.id,
          productId: item.productId,
          productName: item.name,
          productImage: item.image,
          quantity: item.quantity,
          pricePerUnit: item.price,
          totalPrice: item.price * item.quantity,
          commissionRate: itemCommissionRate,
          commissionAmount: (item.price * item.quantity * itemCommissionRate) / 100,
        });
        await queryRunner.manager.save(orderItem);

        lockedProduct.stock -= item.quantity;
        if (paymentMethod === PaymentMethod.COD) lockedProduct.orderCount += 1;
        await queryRunner.manager.save(lockedProduct);
      }

      savedOrder.stockReservedAt = new Date();
      await queryRunner.manager.save(savedOrder);
      if (paymentMethod === PaymentMethod.COD) {
        shop.totalOrders += 1;
        await queryRunner.manager.save(shop);
      }
      await queryRunner.commitTransaction();
      committed = true;
      this.notify('Cart clear failed', () => this.cartService.clearCart(userId));

      let fullOrder = savedOrder;
      try {
        fullOrder = await this.orderRepository.findOne({ where: { id: savedOrder.id }, relations: ['items', 'shop', 'customer'] }) ?? savedOrder;
      } catch (error) {
        this.logger.warn('Could not reload placed order');
      }

      if (fullOrder.customer?.email) {
        this.notify('Order email failed', () => this.notificationsService.sendOrderConfirmationEmail(fullOrder.customer.email, {
          orderNumber: fullOrder.orderNumber,
          totalAmount: fullOrder.finalAmount,
        }));
      }

      delete fullOrder.deliveryOtp;
      if (fullOrder.customer) delete fullOrder.customer.password;

      if (fullOrder.customer?.phone) {
        this.notify('WhatsApp customer failed', () => this.notificationsService.sendOrderPlacedWhatsApp(
          fullOrder.customer.phone,
          fullOrder.customer.name,
          fullOrder.orderNumber,
          fullOrder.shop?.name ?? shop.name,
          fullOrder.totalAmount,
          fullOrder.paymentMethod as 'cod' | 'razorpay',
        ));
      }
      if (fullOrder.shop?.contactPhone || shop.contactPhone) {
        const items = fullOrder.items ?? [];
        const itemsSummary = items.slice(0, 2).map((i) => i.productName).join(', ') + (items.length > 2 ? ` +${items.length - 2} more` : '');
        this.notify('WhatsApp seller failed', () => this.notificationsService.sendNewOrderWhatsApp(
          fullOrder.shop?.contactPhone ?? shop.contactPhone,
          fullOrder.shop?.name ?? shop.name,
          fullOrder.orderNumber,
          itemsSummary,
          fullOrder.totalAmount,
        ));
      }

      return {
        ...this.formatOrderResponse(fullOrder),
        isShopOpen: isOpen,
        shopClosedMessage: null,
        shopStatusMessage: hoursStatus.statusMessage,
      };
    } catch (error) {
      if (!committed) await queryRunner.rollbackTransaction();
      if (error instanceof BadRequestException) throw error;
      this.logger.error(`Order creation failed: ${error.message}`, error.stack);
      throw new BadRequestException('Failed to create order: ' + error.message);
    } finally {
      await queryRunner.release();
    }
  }

  private calculateCommissionRate(
    products: Product[],
    ratesMap: Record<ProductCategoryType, number>,
  ): number {
    const rates = products.map((p) => this.getProductCommissionRate(p, ratesMap));
    return rates.length ? Math.max(...rates) : FALLBACK_COMMISSION_RATE;
  }

  private getProductCommissionRate(
    product: Product,
    ratesMap: Record<ProductCategoryType, number>,
  ): number {
    return ratesMap[product.categoryType] ?? FALLBACK_COMMISSION_RATE;
  }

  async verifyDeliveryOtp(orderId: string, otp: string, currentUser: any) {
    const order = await this.orderRepository.findOne({
      where: { id: orderId },
      relations: ['shop', 'customer'],
    });

    if (!order) throw new NotFoundException('Order not found');

    if (currentUser.role === UserRole.CUSTOMER && order.customerId !== currentUser.id) {
      throw new ForbiddenException('You can only verify the Delivery Code for your own orders');
    }
    if (currentUser.role === UserRole.SELLER) {
      const isBuyer = order.customerId === currentUser.id;
      const isShopOwner = order.shop?.ownerId === currentUser.id;
      if (!isBuyer && !isShopOwner) throw new ForbiddenException('You can only verify the Delivery Code for your orders or your shop orders');
    }
    if (currentUser.role === 'staff' && order.shopId !== currentUser.shopId) {
      throw new ForbiddenException('You can only verify the Delivery Code for your shop orders');
    }

    if (order.status !== OrderStatus.OUT_FOR_DELIVERY) {
      throw new BadRequestException('Delivery Code is available only when the order is out for delivery');
    }
    if (!otp || order.deliveryOtp !== otp) throw new BadRequestException('Invalid Delivery Code');

    markOrderDelivered(order);
    await this.orderRepository.save(order);
    this.emitStatus(orderId, order);

    if (order.customer) delete order.customer.password;
    return { message: 'Delivery Code verified successfully', order };
  }

  async getUserOrders(userId: string, page: number, limit: number, status?: string) {
    const skip = (page - 1) * limit;
    const where: any = { customerId: userId };
    if (status) where.status = status === OrderStatus.WAITING_FOR_SELLER ? In(WAITING_STATUSES) : status;

    const [orders, total] = await this.orderRepository.findAndCount({
      where,
      relations: ['items', 'shop'],
      order: { createdAt: 'DESC' },
      skip,
      take: limit,
    });

    orders.forEach((o) => {
      if (o.status !== OrderStatus.OUT_FOR_DELIVERY) delete o.deliveryOtp;
    });

    return {
      data: orders.map((order) => this.formatOrderResponse(order)),
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  async getOrderById(id: string, userId: string, role: UserRole | string, shopId?: string) {
    const uuidRe =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (!uuidRe.test(id)) {
      throw new NotFoundException('Order not found');
    }

    const order = await this.orderRepository.findOne({
      where: { id },
      relations: ['items', 'items.product', 'shop', 'customer'],
    });

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    assertScopedResourceAccess(
      {
        customerId: order.customerId,
        shopId: order.shopId,
        shopOwnerId: order.shop?.ownerId,
      },
      role,
      userId,
      { staffShopId: shopId },
    );

    const isCustomer = order.customerId === userId && (role === UserRole.CUSTOMER || role === UserRole.SELLER);
    if (!isCustomer || order.status !== OrderStatus.OUT_FOR_DELIVERY) delete order.deliveryOtp;
    if (order.customer) delete order.customer.password;

    const returnRequest = await this.returnRepository.findOne({
      where: { orderId: id },
      select: ['id', 'status', 'reason', 'createdAt'],
    });

    return this.formatOrderResponse({
      ...order,
      returnRequest: returnRequest ?? undefined,
    } as Order & { returnRequest?: ReturnRequest });
  }

  async cancelOrder(orderId: string, userId: string, reason?: string) {
    const order = await this.orderRepository.findOne({ where: { id: orderId, customerId: userId }, relations: ['items'] });
    if (!order) throw new NotFoundException('Order not found');
    if (order.status === OrderStatus.CANCELLED) {
      delete order.deliveryOtp;
      return { message: 'Order cancelled successfully', order: this.formatOrderResponse(order) };
    }
    if (order.status === OrderStatus.REJECTED) throw new BadRequestException('This order has already been rejected.');
    if (!this.stateMachine.canTransition(order.status, OrderStatus.CANCELLED)) {
      throw new BadRequestException(`Cannot cancel order in ${order.status} status`);
    }

    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();
    try {
      const manager = queryRunner.manager;
      const locked = await this.lockedOrder(manager, { id: orderId, customerId: userId }, ['items']);
      if (!locked) throw new NotFoundException('Order not found');
      if (locked.status === OrderStatus.CANCELLED) {
        await queryRunner.commitTransaction();
        delete locked.deliveryOtp;
        return { message: 'Order cancelled successfully', order: this.formatOrderResponse(locked) };
      }
      if (locked.status === OrderStatus.REJECTED || !this.stateMachine.canTransition(locked.status, OrderStatus.CANCELLED)) {
        throw new BadRequestException('This order can no longer be cancelled.');
      }
      if (this.isWaiting(locked) && locked.sellerResponseDeadline && new Date(locked.sellerResponseDeadline).getTime() <= Date.now()) {
        locked.status = OrderStatus.CANCELLED;
        locked.cancelledAt = new Date();
        locked.sellerReasonCode = SellerOrderReasonCode.SELLER_NO_RESPONSE;
      } else {
        locked.status = OrderStatus.CANCELLED;
        locked.cancelledAt = new Date();
        locked.cancellationReason = reason || 'Customer cancelled';
      }
      await this.restoreStockOnce(manager, locked);
      if (locked.paymentMethod === PaymentMethod.RAZORPAY && locked.paymentStatus === PaymentStatus.PAID) {
        locked.paymentStatus = PaymentStatus.PENDING;
      }
      locked.deliveryOtp = null;
      await manager.save(locked);
      await queryRunner.commitTransaction();
      this.emitStatus(orderId, locked);
      delete locked.deliveryOtp;
      return { message: 'Order cancelled successfully', order: this.formatOrderResponse(locked) };
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  }

  /** Safe on restart and concurrent ticks: each candidate is rechecked under a row lock. */
  async expireWaitingOrders(now = new Date()) {
    const candidates = await this.orderRepository.find({
      where: [
        { status: In(WAITING_STATUSES), sellerResponseDeadline: IsNull() },
        { status: In(WAITING_STATUSES), sellerResponseDeadline: LessThanOrEqual(now) },
      ],
      select: ['id'],
      order: { createdAt: 'ASC' },
      take: 200,
    });
    for (const candidate of candidates) {
      const queryRunner = this.dataSource.createQueryRunner();
      await queryRunner.connect();
      await queryRunner.startTransaction();
      try {
        const order = await this.lockedOrder(queryRunner.manager, { id: candidate.id }, ['items', 'customer']);
        if (!order || !this.isWaiting(order)) {
          await queryRunner.commitTransaction();
          continue;
        }
        if (!order.sellerResponseDeadline) {
          order.sellerResponseDeadline = sellerResponseDeadline(now);
          if (order.status === OrderStatus.PENDING_OTP && order.paymentMethod === PaymentMethod.COD && !order.stockReservedAt) order.stockReservedAt = order.createdAt ?? now;
          await queryRunner.manager.save(order);
          await queryRunner.commitTransaction();
          continue;
        }
        if (new Date(order.sellerResponseDeadline).getTime() > now.getTime()) {
          await queryRunner.commitTransaction();
          continue;
        }
        order.status = OrderStatus.CANCELLED;
        order.cancelledAt = now;
        order.sellerReasonCode = SellerOrderReasonCode.SELLER_NO_RESPONSE;
        order.deliveryOtp = null;
        await this.restoreStockOnce(queryRunner.manager, order);
        await queryRunner.manager.save(order);
        await queryRunner.commitTransaction();
        this.emitStatus(order.id, order);
        if (order.customer?.phone) this.notify('WhatsApp timeout update failed', () => this.notificationsService.sendOrderStatusWhatsApp(order.customer.phone, order.customer.name, order.orderNumber, 'seller_no_response'));
      } catch (error) {
        await queryRunner.rollbackTransaction();
        this.logger.warn(`Seller response scheduler failed for order ${candidate.id}`);
      } finally {
        await queryRunner.release();
      }
    }
  }

  async getSellerOrders(sellerId: string, page: number, limit: number, status?: string) {
    const shop = await this.shopRepository.findOne({ where: { ownerId: sellerId } });
    if (!shop) {
      throw new NotFoundException('Shop not found');
    }

    const skip = (page - 1) * limit;
    const where: any = { shopId: shop.id };
    if (status) where.status = status === OrderStatus.WAITING_FOR_SELLER ? In(WAITING_STATUSES) : status;

    const [orders, total] = await this.orderRepository.findAndCount({
      where,
      relations: ['items', 'customer'],
      order: { createdAt: 'DESC' },
      skip,
      take: limit,
    });

    orders.forEach((order) => {
      delete order.customer?.password;
      delete order.deliveryOtp;
    });

    return {
      data: orders.map((order) => this.formatOrderResponse(order)),
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  private async respondToWaitingOrder(orderId: string, shopId: string, dto: UpdateOrderStatusDto) {
    if (dto.status === OrderStatus.REJECTED && !isSellerRejectionReason(dto.reasonCode)) {
      throw new BadRequestException('Select one valid rejection reason.');
    }
    if (dto.outOfStockProductIds?.length && (dto.status !== OrderStatus.REJECTED || dto.reasonCode !== SellerOrderReasonCode.OUT_OF_STOCK)) {
      throw new BadRequestException('Products can only be marked out of stock for OUT_OF_STOCK.');
    }
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();
    let expired = false;
    let unavailable = false;
    let committed = false;
    try {
      const manager = queryRunner.manager;
      const order = await this.lockedOrder(manager, { id: orderId, shopId }, ['items', 'shop', 'customer']);
      if (!order) throw new NotFoundException('Order not found');
      if (order.status === OrderStatus.CONFIRMED && dto.status === OrderStatus.CONFIRMED) {
        await queryRunner.commitTransaction();
        committed = true;
        delete order.deliveryOtp;
        return this.formatOrderResponse(order);
      }
      if (order.status === OrderStatus.REJECTED && dto.status === OrderStatus.REJECTED && order.sellerReasonCode === dto.reasonCode) {
        await queryRunner.commitTransaction();
        committed = true;
        delete order.deliveryOtp;
        return this.formatOrderResponse(order);
      }
      if (!this.isWaiting(order)) throw new BadRequestException('This order is no longer waiting for a seller response.');
      const now = new Date();
      if (dto.status === OrderStatus.CONFIRMED && !isShopOrderableAndVisible(order.shop)) {
        order.status = OrderStatus.CANCELLED;
        order.cancellationReason = 'This shop is temporarily unavailable';
        order.cancelledAt = now;
        await this.restoreStockOnce(manager, order);
        unavailable = true;
      } else if (order.sellerResponseDeadline && new Date(order.sellerResponseDeadline).getTime() <= now.getTime()) {
        order.status = OrderStatus.CANCELLED;
        order.cancelledAt = now;
        order.sellerReasonCode = SellerOrderReasonCode.SELLER_NO_RESPONSE;
        await this.restoreStockOnce(manager, order);
        expired = true;
      } else if (dto.status === OrderStatus.CONFIRMED) {
        await this.reserveLegacyStock(manager, order);
        order.status = OrderStatus.CONFIRMED;
        order.confirmedAt = now;
        order.sellerReasonCode = null;
      } else if (dto.status === OrderStatus.REJECTED) {
        if (dto.outOfStockProductIds?.length) await this.markProductsOutOfStock(manager, order, dto.outOfStockProductIds);
        order.status = OrderStatus.REJECTED;
        order.cancelledAt = now;
        order.sellerReasonCode = dto.reasonCode;
        await this.restoreStockOnce(manager, order);
      } else {
        throw new BadRequestException('Use Reject and select a reason while an order is waiting.');
      }
      order.deliveryOtp = null;
      await manager.save(order);
      await queryRunner.commitTransaction();
      committed = true;
      this.emitStatus(orderId, order);
      if (order.customer?.phone) this.notify('WhatsApp order status failed', () => this.notificationsService.sendOrderStatusWhatsApp(order.customer.phone, order.customer.name, order.orderNumber, expired ? 'seller_no_response' : order.status));
      delete order.deliveryOtp;
      if (order.customer) delete order.customer.password;
      if (expired) throw new BadRequestException('The seller response window has ended. This order was cancelled.');
      if (unavailable) throw new BadRequestException('This shop is temporarily unavailable. The order was cancelled.');
      return this.formatOrderResponse(order);
    } catch (error) {
      if (!committed) await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  }

  private async moveOrderOutForDelivery(orderId: string, shopId: string) {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();
    let committed = false;
    try {
      const order = await this.lockedOrder(queryRunner.manager, { id: orderId, shopId }, ['shop', 'customer']);
      if (!order) throw new NotFoundException('Order not found');
      if (order.status === OrderStatus.OUT_FOR_DELIVERY) {
        await queryRunner.commitTransaction();
        committed = true;
        delete order.deliveryOtp;
        return this.formatOrderResponse(order);
      }

      const nextByStatus: Partial<Record<OrderStatus, OrderStatus>> = {
        [OrderStatus.CONFIRMED]: OrderStatus.PROCESSING,
        [OrderStatus.PROCESSING]: OrderStatus.READY_FOR_PICKUP,
        [OrderStatus.READY_FOR_PICKUP]: OrderStatus.OUT_FOR_DELIVERY,
      };
      let next = nextByStatus[order.status];
      if (!next) throw new BadRequestException(`Cannot transition from ${order.status} to ${OrderStatus.OUT_FOR_DELIVERY}`);
      while (true) {
        if (!next) throw new BadRequestException(`Cannot transition from ${order.status} to ${OrderStatus.OUT_FOR_DELIVERY}`);
        if (!this.stateMachine.canTransition(order.status, next)) {
          throw new BadRequestException(`Cannot transition from ${order.status} to ${next}`);
        }
        order.status = next;
        if (order.status === OrderStatus.OUT_FOR_DELIVERY) break;
        next = nextByStatus[order.status];
        if (!next) throw new BadRequestException(`Cannot transition from ${order.status} to ${OrderStatus.OUT_FOR_DELIVERY}`);
      }
      order.deliveryOtp = order.deliveryOtp || generateOtp();
      if (!order.deliveryLatitude && order.shop?.latitude) {
        order.deliveryLatitude = Number(order.shop.latitude);
        order.deliveryLongitude = Number(order.shop.longitude);
        order.locationUpdatedAt = new Date();
      }
      if (!order.deliveryStaffName) order.deliveryStaffName = 'Delivery Partner';
      await queryRunner.manager.save(order);
      await queryRunner.commitTransaction();
      committed = true;
      this.emitStatus(orderId, order);
      if (order.customer?.phone) {
        this.notify('WhatsApp status update failed', () => this.notificationsService.sendOrderStatusWhatsApp(order.customer.phone, order.customer.name, order.orderNumber, OrderStatus.OUT_FOR_DELIVERY));
        this.notify('Delivery Code SMS failed', () => this.notificationsService.sendDeliveryOtp(order.customer.phone, order.deliveryOtp));
      }
      delete order.deliveryOtp;
      if (order.customer) delete order.customer.password;
      return this.formatOrderResponse(order);
    } catch (error) {
      if (!committed) await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  }

  async updateOrderStatusBySeller(orderId: string, sellerId: string, updateDto: UpdateOrderStatusDto) {
    const shop = await this.shopRepository.findOne({ where: { ownerId: sellerId } });
    if (!shop) throw new NotFoundException('Shop not found');
    const order = await this.orderRepository.findOne({ where: { id: orderId, shopId: shop.id }, relations: ['shop'] });
    if (!order) throw new NotFoundException('Order not found');
    const { status, notes } = updateDto;

    if (this.isWaiting(order) && [OrderStatus.CONFIRMED, OrderStatus.REJECTED, OrderStatus.CANCELLED].includes(status)) {
      return this.respondToWaitingOrder(orderId, shop.id, updateDto);
    }
    if (order.status === OrderStatus.CONFIRMED && status === OrderStatus.CONFIRMED) { delete order.deliveryOtp; return this.formatOrderResponse(order); }
    if (order.status === OrderStatus.REJECTED && status === OrderStatus.REJECTED && order.sellerReasonCode === updateDto.reasonCode) { delete order.deliveryOtp; return this.formatOrderResponse(order); }
    if (status === OrderStatus.DELIVERED) throw new BadRequestException('Delivered status can only be set via Delivery Code verification. Ask the customer for their Delivery Code.');
    if (status === OrderStatus.REJECTED && !isSellerRejectionReason(updateDto.reasonCode)) throw new BadRequestException('Select one valid rejection reason.');
    if (status === OrderStatus.OUT_FOR_DELIVERY && [OrderStatus.CONFIRMED, OrderStatus.PROCESSING].includes(order.status)) {
      return this.moveOrderOutForDelivery(orderId, shop.id);
    }
    if (!this.stateMachine.canTransition(order.status, status)) throw new BadRequestException(`Cannot transition from ${order.status} to ${status}`);

    if (status === OrderStatus.CANCELLED) {
      return this.cancelBySeller(order, notes);
    }

    order.status = status;
    if (status === OrderStatus.OUT_FOR_DELIVERY) {
      order.deliveryOtp = order.deliveryOtp || generateOtp();
      if (!order.deliveryLatitude && order.shop?.latitude) {
        order.deliveryLatitude = Number(order.shop.latitude);
        order.deliveryLongitude = Number(order.shop.longitude);
        order.locationUpdatedAt = new Date();
      }
      if (!order.deliveryStaffName) order.deliveryStaffName = 'Delivery Partner';
    }
    if (notes) order.deliveryNotes = notes;
    await this.orderRepository.save(order);
    this.emitStatus(orderId, order);
    if (order.deliveryLatitude && order.deliveryLongitude) {
      this.trackingGateway.emitLocationUpdate(orderId, { latitude: Number(order.deliveryLatitude), longitude: Number(order.deliveryLongitude), updatedAt: new Date().toISOString(), staffName: order.deliveryStaffName ?? undefined });
    }
    let fullOrder: Order | null = order;
    try { fullOrder = await this.orderRepository.findOne({ where: { id: orderId }, relations: ['customer'] }); } catch { this.logger.warn('Could not reload order for notifications'); }
    if (fullOrder?.customer?.phone) {
      this.notify('WhatsApp status update failed', () => this.notificationsService.sendOrderStatusWhatsApp(fullOrder.customer.phone, fullOrder.customer.name, order.orderNumber, status));
      if (status === OrderStatus.OUT_FOR_DELIVERY) this.notify('Delivery Code SMS failed', () => this.notificationsService.sendDeliveryOtp(fullOrder.customer.phone, order.deliveryOtp));
    }
    delete order.deliveryOtp;
    return this.formatOrderResponse(order);
  }

  private async cancelBySeller(order: Order, notes?: string) {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();
    try {
      const locked = await this.lockedOrder(queryRunner.manager, { id: order.id }, ['items', 'customer']);
      if (!locked) throw new NotFoundException('Order not found');
      if (locked.status !== OrderStatus.CANCELLED) {
        if (!this.stateMachine.canTransition(locked.status, OrderStatus.CANCELLED)) throw new BadRequestException('This order can no longer be cancelled.');
        locked.status = OrderStatus.CANCELLED;
        locked.cancelledAt = new Date();
        locked.cancellationReason = notes || 'Seller cancelled';
        locked.deliveryOtp = null;
        await this.restoreStockOnce(queryRunner.manager, locked);
        await queryRunner.manager.save(locked);
      }
      await queryRunner.commitTransaction();
      this.emitStatus(order.id, locked);
      if (locked.customer?.phone) this.notify('WhatsApp status update failed', () => this.notificationsService.sendOrderStatusWhatsApp(locked.customer.phone, locked.customer.name, locked.orderNumber, locked.status));
      delete locked.deliveryOtp;
      return this.formatOrderResponse(locked);
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  }

  async updateDeliveryLocation(
    orderId: string,
    sellerId: string,
    dto: UpdateDeliveryLocationDto,
  ) {
    const shop = await this.shopRepository.findOne({ where: { ownerId: sellerId } });
    if (!shop) {
      throw new NotFoundException('Shop not found');
    }

    const order = await this.orderRepository.findOne({
      where: { id: orderId, shopId: shop.id },
    });
    if (!order) {
      throw new NotFoundException('Order not found');
    }

    if (order.status !== OrderStatus.OUT_FOR_DELIVERY) {
      throw new BadRequestException('Location updates allowed only during delivery');
    }

    order.deliveryLatitude = dto.latitude;
    order.deliveryLongitude = dto.longitude;
    order.locationUpdatedAt = new Date();
    if (dto.staffName) order.deliveryStaffName = dto.staffName;
    if (dto.staffPhone) order.deliveryStaffPhone = dto.staffPhone;

    await this.orderRepository.save(order);

    const payload = {
      latitude: dto.latitude,
      longitude: dto.longitude,
      updatedAt: new Date().toISOString(),
      staffName: order.deliveryStaffName ?? undefined,
    };
    this.trackingGateway.emitLocationUpdate(orderId, payload);

    return { message: 'Location updated', ...payload };
  }

  async adminUpdateOrderStatus(id: string, dto: UpdateOrderStatusDto) {
    const order = await this.orderRepository.findOne({ where: { id } });
    if (!order) throw new NotFoundException('Order not found');

    const status = dto.status;
    if (status === OrderStatus.DELIVERED) {
      throw new BadRequestException(
        'Delivered status can only be set via Delivery Code verification.',
      );
    }
    if (this.isWaiting(order) && [OrderStatus.CONFIRMED, OrderStatus.REJECTED].includes(status)) {
      throw new BadRequestException('Only the seller can accept or reject a waiting order.');
    }
    if (status === OrderStatus.CANCELLED && order.status !== OrderStatus.CANCELLED) return this.cancelBySeller(order, dto.notes);

    if (!this.stateMachine.canTransition(order.status, status)) {
      throw new BadRequestException(`Cannot transition from ${order.status} to ${status}`);
    }

    order.status = status;
    if (status === OrderStatus.OUT_FOR_DELIVERY) {
      order.deliveryOtp = order.deliveryOtp || generateOtp();
    }
    if (status === OrderStatus.CANCELLED) {
      order.cancelledAt = new Date();
    }
    if (dto.notes) {
      order.deliveryNotes = dto.notes;
    }
    const saved = await this.orderRepository.save(order);
    delete saved.deliveryOtp;
    return saved;
  }

  async getAllOrders(
    page: number,
    limit: number,
    filters: {
      status?: string;
      shopId?: string;
      customerId?: string;
      dateFrom?: string;
      dateTo?: string;
      shopSearch?: string;
      customerSearch?: string;
    } = {},
  ) {
    const skip = (page - 1) * limit;

    const qb = this.orderRepository
      .createQueryBuilder('order')
      .leftJoinAndSelect('order.shop', 'shop')
      .leftJoinAndSelect('order.customer', 'customer')
      .leftJoinAndSelect('order.items', 'items');

    if (filters.status) {
      if (filters.status === OrderStatus.WAITING_FOR_SELLER) {
        qb.andWhere('order.status IN (:...statuses)', { statuses: WAITING_STATUSES });
      } else {
        qb.andWhere('order.status = :status', { status: filters.status });
      }
    }
    if (filters.shopId) {
      qb.andWhere('order.shopId = :shopId', { shopId: filters.shopId });
    }
    if (filters.customerId) {
      qb.andWhere('order.customerId = :customerId', {
        customerId: filters.customerId,
      });
    }
    if (filters.dateFrom) {
      qb.andWhere('order.createdAt >= :dateFrom', {
        dateFrom: new Date(filters.dateFrom),
      });
    }
    if (filters.dateTo) {
      const end = new Date(filters.dateTo);
      end.setHours(23, 59, 59, 999);
      qb.andWhere('order.createdAt <= :dateTo', { dateTo: end });
    }
    if (filters.shopSearch?.trim()) {
      const term = `%${filters.shopSearch.trim()}%`;
      qb.andWhere(
        '(shop.name ILIKE :shopSearch OR shop.slug ILIKE :shopSearch)',
        { shopSearch: term },
      );
    }
    if (filters.customerSearch?.trim()) {
      const term = `%${filters.customerSearch.trim()}%`;
      qb.andWhere(
        '(customer.name ILIKE :customerSearch OR customer.phone ILIKE :customerSearch OR customer.email ILIKE :customerSearch)',
        { customerSearch: term },
      );
    }

    qb.orderBy('order.createdAt', 'DESC').skip(skip).take(limit);

    const [orders, total] = await qb.getManyAndCount();

    orders.forEach((o) => {
      delete o.customer?.password;
      delete o.deliveryOtp;
    });

    return {
      data: orders.map((order) => this.formatOrderResponse(order)),
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) || 0 },
    };
  }

  async trackOrderByNumber(orderNumber: string) {
    const order = await this.orderRepository.findOne({
      where: { orderNumber },
      relations: ['shop'],
    });

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    return {
      orderNumber: order.orderNumber,
      status: order.status === OrderStatus.PENDING_OTP ? OrderStatus.WAITING_FOR_SELLER : order.status,
      sellerReasonCode: order.sellerReasonCode ?? null,
      sellerResponseDeadline: order.sellerResponseDeadline ?? null,
      createdAt: order.createdAt,
      estimatedDelivery: order.status === OrderStatus.OUT_FOR_DELIVERY ? 'Today' : 'Processing',
      shop: {
        name: order.shop.name,
        phone: order.shop.contactPhone,
      },
    };
  }

  async confirmPaidOrder(internalOrderId: string, razorpayPaymentId: string) {
    const order = await this.orderRepository.findOne({ where: { id: internalOrderId }, relations: ['items', 'shop'] });
    if (!order) throw new NotFoundException('Order not found');
    if (order.paymentStatus === PaymentStatus.PAID) {
      delete order.deliveryOtp;
      delete order.customer?.password;
      return order;
    }

    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();
    try {
      const locked = await this.lockedOrder(queryRunner.manager, { id: internalOrderId }, ['items', 'shop', 'customer']);
      if (!locked) throw new NotFoundException('Order not found');
      if (locked.paymentStatus === PaymentStatus.PAID) {
        await queryRunner.commitTransaction();
        delete locked.deliveryOtp;
        if (locked.customer) delete locked.customer.password;
        return locked;
      }
      if (locked.status === OrderStatus.REJECTED || locked.status === OrderStatus.CANCELLED) throw new BadRequestException('This order is no longer available for payment.');
      if (locked.status === OrderStatus.PENDING_OTP && !locked.stockReservedAt) {
        await this.reserveLegacyStock(queryRunner.manager, locked);
      }
      if (locked.paymentMethod === PaymentMethod.RAZORPAY) {
        for (const item of locked.items ?? []) await queryRunner.manager.increment(Product, { id: item.productId }, 'orderCount', item.quantity);
        await queryRunner.manager.increment(Shop, { id: locked.shopId }, 'totalOrders', 1);
      }
      locked.paymentStatus = PaymentStatus.PAID;
      locked.razorpayPaymentId = razorpayPaymentId;
      // Payment never accepts an order on behalf of the seller.
      await queryRunner.manager.save(locked);
      await queryRunner.commitTransaction();
      this.notify('Cart clear failed', () => this.cartService.clearCart(locked.customerId));
      delete locked.deliveryOtp;
      if (locked.customer) delete locked.customer.password;
      return locked;
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  }

  async cancelAbandonedPayment(orderId: string) {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();
    try {
      const order = await this.lockedOrder(queryRunner.manager, { id: orderId }, ['items']);
      if (!order || order.status !== OrderStatus.CONFIRMED || order.paymentMethod !== PaymentMethod.RAZORPAY || order.paymentStatus !== PaymentStatus.PENDING) {
        await queryRunner.commitTransaction();
        return null;
      }
      order.status = OrderStatus.CANCELLED;
      order.paymentStatus = PaymentStatus.FAILED;
      order.cancelledAt = new Date();
      order.cancellationReason = 'Payment abandoned — auto-expired after 30 minutes';
      await this.restoreStockOnce(queryRunner.manager, order);
      await queryRunner.manager.save(order);
      await queryRunner.commitTransaction();
      this.emitStatus(orderId, order);
      return order;
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  }

  async updateRazorpayOrderId(internalOrderId: string, razorpayOrderId: string) {
    const order = await this.orderRepository.findOne({ where: { id: internalOrderId } });
    if (!order) {
      throw new NotFoundException('Order not found');
    }

    if (order.razorpayOrderId === razorpayOrderId) {
      const existingTxn = await this.transactionRepository.findOne({
        where: {
          orderId: internalOrderId,
          razorpayOrderId,
          status: TransactionStatus.PENDING,
        },
      });
      if (existingTxn) {
        return;
      }
    }

    await this.orderRepository.update(
      { id: internalOrderId },
      {
        paymentStatus: PaymentStatus.PENDING,
        razorpayOrderId,
      },
    );

    const transaction = this.transactionRepository.create({
      orderId: internalOrderId,
      razorpayOrderId,
      type: TransactionType.PAYMENT,
      status: TransactionStatus.PENDING,
      amount: order.totalAmount,
      currency: 'INR',
    });
    await this.transactionRepository.save(transaction);
  }
}
