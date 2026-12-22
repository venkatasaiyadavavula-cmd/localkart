import { Injectable, NotFoundException, BadRequestException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Brackets, In } from 'typeorm';
import { Shop, ShopStatus, ManualOverride, ShopSuspensionReason } from '../../core/entities/shop.entity';
import { CommissionBill, CommissionBillStatus } from '../../core/entities/commission-bill.entity';
import { commissionBillTotalDue } from '../payments/commission-bill-total.util';
import { ShopSuspensionAudit } from '../../core/entities/shop-suspension-audit.entity';
import { Product, ProductStatus } from '../../core/entities/product.entity';
import { NotificationsService } from '../notifications/notifications.service';

@Injectable()
export class ModerationService {
  constructor(
    @InjectRepository(Shop)
    private readonly shopRepository: Repository<Shop>,
    @InjectRepository(Product)
    private readonly productRepository: Repository<Product>,
    private readonly notificationsService: NotificationsService,
    @Optional() @InjectRepository(ShopSuspensionAudit)
    private readonly suspensionAuditRepository?: Repository<ShopSuspensionAudit>,
    @Optional() @InjectRepository(CommissionBill)
    private readonly commissionBillRepository?: Repository<CommissionBill>,
  ) {}

  async getPendingShops(page: number, limit: number, search?: string) {
    return this.getAllShops(page, limit, ShopStatus.PENDING, search);
  }

  async getAllShops(page: number, limit: number, status?: string, search?: string) {
    const skip = (page - 1) * limit;
    const qb = this.shopRepository
      .createQueryBuilder('shop')
      .leftJoinAndSelect('shop.owner', 'owner')
      .orderBy('shop.createdAt', status === ShopStatus.PENDING ? 'ASC' : 'DESC')
      .skip(skip)
      .take(limit);

    if (status) {
      qb.andWhere('shop.status = :status', { status });
    }

    const term = search?.trim();
    if (term) {
      const q = `%${term}%`;
      qb.andWhere(
        new Brackets((w) => {
          w.where('shop.name ILIKE :q', { q })
            .orWhere('owner.phone ILIKE :q', { q });
        }),
      );
    }

    const [shops, total] = await qb.getManyAndCount();

    shops.forEach((s) => delete s.owner?.password);
    return {
      data: shops,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) || 1 },
    };
  }

  async approveShop(id: string) {
    const shop = await this.shopRepository.findOne({
      where: { id },
      relations: ['owner'],
    });

    if (!shop) {
      throw new NotFoundException('Shop not found');
    }

    shop.status = ShopStatus.APPROVED;
    shop.manualOverride = ManualOverride.NONE;
    shop.manualOverrideSetAt = null;
    await this.shopRepository.save(shop);

    await this.notificationsService.sendSellerNotification(
      shop.ownerId,
      'Shop Approved',
      'Congratulations! Your shop has been approved and is now live on LocalKart.',
    );

    delete shop.owner?.password;
    return shop;
  }

  async rejectShop(id: string, reason: string) {
    const shop = await this.shopRepository.findOne({
      where: { id },
      relations: ['owner'],
    });

    if (!shop) {
      throw new NotFoundException('Shop not found');
    }

    shop.status = ShopStatus.REJECTED;
    await this.shopRepository.save(shop);

    await this.notificationsService.sendSellerNotification(
      shop.ownerId,
      'Shop Rejected',
      `Your shop registration was rejected. Reason: ${reason}`,
    );

    delete shop.owner?.password;
    return shop;
  }

  async suspendShop(id: string, reason: ShopSuspensionReason, adminId?: string, note?: string) {
    const shop = await this.shopRepository.findOne({
      where: { id },
      relations: ['owner'],
    });

    if (!shop) {
      throw new NotFoundException('Shop not found');
    }
    if (![ShopSuspensionReason.COMMISSION_OVERDUE, ShopSuspensionReason.ADMIN].includes(reason)) {
      throw new BadRequestException('Choose a valid suspension reason');
    }
    if (reason === ShopSuspensionReason.COMMISSION_OVERDUE) {
      const bills = await this.commissionBillRepository?.find({ where: { shopId: id, status: In([CommissionBillStatus.PENDING, CommissionBillStatus.OVERDUE]) } }) ?? [];
      if (!bills.some((bill) => commissionBillTotalDue(bill) > 0)) {
        throw new BadRequestException('There is nothing to pay for this shop. Choose “Other (admin must reopen)” instead.');
      }
    }
    const safeNote = note?.trim().slice(0, 240) || null;
    shop.status = ShopStatus.SUSPENDED;
    shop.suspensionReason = reason;
    shop.suspensionNote = safeNote;
    shop.suspendedAt = new Date();
    await this.shopRepository.save(shop);
    await this.suspensionAuditRepository?.save({ shopId: shop.id, adminId: adminId ?? null, reason, note: safeNote, action: 'suspended' });

    const sellerReason = reason === ShopSuspensionReason.COMMISSION_OVERDUE
      ? 'Unpaid commission. You can pay the amount due to reopen your shop.'
      : 'An administrator has suspended your shop. An administrator must reopen it.';
    await this.notificationsService.sendSellerNotification(
      shop.ownerId,
      'Shop Suspended',
      `${sellerReason}${safeNote ? ` Note from admin: ${safeNote}` : ''}`,
    );

    delete shop.owner?.password;
    return shop;
  }

  async unsuspendShop(id: string, adminId?: string) {
    const shop = await this.shopRepository.findOne({
      where: { id },
      relations: ['owner'],
    });

    if (!shop) {
      throw new NotFoundException('Shop not found');
    }

    if (shop.status !== ShopStatus.SUSPENDED) {
      throw new BadRequestException('Only suspended shops can be unsuspended');
    }

    const suspensionReason = shop.suspensionReason ?? ShopSuspensionReason.ADMIN;
    const note = shop.suspensionNote ?? null;
    shop.status = ShopStatus.APPROVED;
    shop.suspensionReason = null;
    shop.suspensionNote = null;
    shop.suspendedAt = null;
    await this.shopRepository.save(shop);
    await this.suspensionAuditRepository?.save({ shopId: shop.id, adminId: adminId ?? null, reason: suspensionReason, note, action: 'reactivated' });

    await this.notificationsService.sendSellerNotification(
      shop.ownerId,
      'Shop Restored',
      'Your shop has been reactivated and is live on LocalKart again.',
    );

    delete shop.owner?.password;
    return shop;
  }

  async getPendingProducts(page: number, limit: number, search?: string) {
    return this.getAllProducts(page, limit, ProductStatus.PENDING, search);
  }

  async getAllProducts(page: number, limit: number, status: string = 'all', search?: string) {
    const skip = (page - 1) * limit;
    const qb = this.productRepository
      .createQueryBuilder('product')
      .leftJoinAndSelect('product.shop', 'shop')
      .orderBy('product.createdAt', status === ProductStatus.PENDING ? 'ASC' : 'DESC')
      .skip(skip)
      .take(limit);

    if (status && status !== 'all') {
      const validStatuses = Object.values(ProductStatus);
      if (!validStatuses.includes(status as ProductStatus)) {
        throw new BadRequestException(`Invalid product status: ${status}`);
      }
      qb.andWhere('product.status = :status', { status });
    }

    const term = search?.trim();
    if (term) {
      const q = `%${term}%`;
      qb.andWhere(
        new Brackets((w) => {
          w.where('product.name ILIKE :q', { q }).orWhere('product.sku ILIKE :q', { q });
        }),
      );
    }

    const [products, total] = await qb.getManyAndCount();

    return {
      data: products,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) || 1 },
    };
  }

  private assertProductNotArchived(product: Product) {
    if (product.status === ProductStatus.ARCHIVED) {
      throw new BadRequestException(
        'This product was removed by the seller and can no longer be moderated.',
      );
    }
  }

  async approveProduct(id: string) {
    const product = await this.productRepository.findOne({
      where: { id },
      relations: ['shop'],
    });

    if (!product) {
      throw new NotFoundException('Product not found');
    }
    this.assertProductNotArchived(product);

    product.status = ProductStatus.APPROVED;
    await this.productRepository.save(product);

    // Increment shop product count
    await this.shopRepository.increment({ id: product.shopId }, 'totalProducts', 1);

    await this.notificationsService.sendSellerNotification(
      product.shop.ownerId,
      'Product Approved',
      `Your product "${product.name}" has been approved.`,
    );

    return product;
  }

  async rejectProduct(id: string, reason: string) {
    const product = await this.productRepository.findOne({
      where: { id },
      relations: ['shop'],
    });

    if (!product) {
      throw new NotFoundException('Product not found');
    }
    this.assertProductNotArchived(product);

    product.status = ProductStatus.REJECTED;
    product.rejectionReason = reason;
    await this.productRepository.save(product);

    await this.notificationsService.sendSellerNotification(
      product.shop.ownerId,
      'Product Rejected',
      `Your product "${product.name}" was rejected. Reason: ${reason}`,
    );

    return product;
  }
}
