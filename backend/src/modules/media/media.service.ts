import {
  Injectable,
  BadRequestException,
  Logger,
  ForbiddenException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectQueue } from '@nestjs/bull';
import { InjectRepository } from '@nestjs/typeorm';
import { Queue } from 'bull';
import { Repository, MoreThanOrEqual } from 'typeorm';
import { v4 as uuidv4 } from 'uuid';
import { getSignedUploadUrl, getSignedViewUrl, getPublicObjectUrl, putObjectBuffer } from '../../config/storage.config';
import { Shop } from '../../core/entities/shop.entity';
import { Product } from '../../core/entities/product.entity';
import { UserRole } from '../../core/entities/user.entity';
import { Subscription, SubscriptionPlan, SubscriptionStatus } from '../../core/entities/subscription.entity';
import { VideoUploadCharge } from '../../core/entities/video-upload-charge.entity';
import { generalUploadExtension } from './upload-file.util';
import { VIDEO_CHARGE_PER_UPLOAD } from '../../core/constants/video-upload-pricing';

// ✅ Plan limits
const VIDEO_PLAN_LIMITS: Record<SubscriptionPlan, number> = {
  [SubscriptionPlan.STARTER]:  0,  // No free videos
  [SubscriptionPlan.GROWTH]:   2,  // 2 free/month
  [SubscriptionPlan.BUSINESS]: 5,  // 5 free/month
};

/** JSONB `videos` column — use jsonb_array_length, not array_length. */
const PRODUCT_HAS_VIDEOS_SQL =
  "p.videos IS NOT NULL AND jsonb_typeof(p.videos) = 'array' AND jsonb_array_length(p.videos) > 0";

@Injectable()
export class MediaService {
  private readonly logger = new Logger(MediaService.name);

  constructor(
    @InjectQueue('media')
    private readonly mediaQueue: Queue,

    @InjectRepository(Shop)
    private readonly shopRepo: Repository<Shop>,

    @InjectRepository(Product)
    private readonly productRepo: Repository<Product>,

    @InjectRepository(Subscription)
    private readonly subscriptionRepo: Repository<Subscription>,

    @InjectRepository(VideoUploadCharge)
    private readonly videoUploadChargeRepo: Repository<VideoUploadCharge>,
  ) {}

  // ─── Image Upload ──────────────────────────────────────────────────────────

  async uploadFile(userId: string, file: Express.Multer.File, type?: string) {
    if (!file) throw new BadRequestException('No file provided');

    const extension = generalUploadExtension(file.originalname, file.mimetype);
    const folder    = type === 'avatar' ? 'avatars' : 'uploads';
    const key       = `${folder}/${userId}/${uuidv4()}.${extension}`;

    let uploadUrl: string;
    try {
      uploadUrl = await getSignedUploadUrl(key, file.mimetype);
    } catch {
      throw new ServiceUnavailableException('Could not prepare file storage. Please try again.');
    }

    return {
      uploadUrl,
      key,
      publicUrl: getPublicObjectUrl(key),
      fileType:  file.mimetype,
    };
  }

  // ─── Video Upload with plan allowance and charge logic ──────────────────────

  async uploadVideo(userId: string, file: Express.Multer.File, productId?: string | null) {
    if (!file) throw new BadRequestException('No video file provided');

    // Find seller's shop
    const shop = await this.shopRepo.findOne({
      where: { ownerId: userId },
    });

    if (!shop) {
      throw new ForbiddenException('Only sellers with a shop can upload videos');
    }

    // Get active subscription
    const subscription = await this.subscriptionRepo.findOne({
      where: {
        shopId: shop.id,
        status: SubscriptionStatus.ACTIVE,
        endDate: MoreThanOrEqual(new Date()),
      },
      order: { createdAt: 'DESC' },
    });

    const plan       = subscription?.plan || SubscriptionPlan.STARTER;
    const freeLimit  = VIDEO_PLAN_LIMITS[plan];

    // Count videos uploaded this month
    const startOfMonth = new Date();
    startOfMonth.setDate(1);
    startOfMonth.setHours(0, 0, 0, 0);

    // Count products with videos uploaded this month by this shop
    const monthlyVideoCount = await this.productRepo
      .createQueryBuilder('p')
      .where('p.shopId = :shopId', { shopId: shop.id })
      .andWhere('p.updatedAt >= :startOfMonth', { startOfMonth })
      .andWhere(PRODUCT_HAS_VIDEOS_SQL)
      .getCount();

    // Determine charge
    const isWithinFreeLimit = monthlyVideoCount < freeLimit;
    const chargeAmount       = isWithinFreeLimit ? 0 : VIDEO_CHARGE_PER_UPLOAD;

    this.logger.log(
      `Video upload: shopId=${shop.id}, plan=${plan}, ` +
      `monthlyCount=${monthlyVideoCount}, freeLimit=${freeLimit}, ` +
      `charge=₹${chargeAmount}`
    );

    // Generate upload key
    const extension = file.originalname.split('.').pop()?.toLowerCase() || 'mp4';
    const key       = `videos/${shop.id}/${uuidv4()}.${extension}`;
    const contentType = file.mimetype;

    let uploadUrl: string | undefined;
    let uploadedByServer = false;

    try {
      if (file.buffer?.length) {
        await putObjectBuffer(key, file.buffer, contentType);
        uploadedByServer = true;
      } else {
        uploadUrl = await getSignedUploadUrl(key, contentType);
      }
    } catch {
      throw new ServiceUnavailableException('Could not save the video to file storage. Please try again.');
    }

    if (chargeAmount > 0) {
      await this.videoUploadChargeRepo.save(
        this.videoUploadChargeRepo.create({
          shopId: shop.id,
          amount: chargeAmount,
          productId: productId ?? null,
          storageKey: key,
        }),
      );
    }

    let jobId: string | number | undefined;
    try {
      const job = await this.mediaQueue.add('transcode', {
        userId,
        shopId:       shop.id,
        key,
        originalName: file.originalname,
        mimeType:     contentType,
        size:         file.size,
        chargeAmount,
      }, {
        attempts: 3,
        backoff: { type: 'exponential', delay: 5000 },
      });
      jobId = job.id;
    } catch (queueError) {
      this.logger.warn(
        `Transcode queue unavailable (upload still saved): ${
          queueError instanceof Error ? queueError.message : String(queueError)
        }`,
      );
    }

    return {
      ...(uploadUrl ? { uploadUrl } : {}),
      uploadedByServer,
      key,
      jobId,
      status:       'pending',
      message:      uploadedByServer
        ? 'Video uploaded successfully.'
        : 'Video uploaded. Complete the storage upload from your browser.',
      publicUrl:    getPublicObjectUrl(key),
      fileType:     contentType,
      chargeAmount,
      plan,
      monthlyCount: monthlyVideoCount + 1,
      freeLimit,
      isWithinFreeLimit,
      chargeMessage: isWithinFreeLimit
        ? `✅ Free video (${monthlyVideoCount + 1}/${freeLimit} this month)`
        : `💳 Rs ${chargeAmount} will be charged for this video upload`,
    };
  }

  // ─── Get video upload status ───────────────────────────────────────────────

  async getVideoStatus(jobId: string, user: { id: string; role: string }) {
    const job = await this.mediaQueue.getJob(jobId);
    if (!job) throw new BadRequestException('Job not found');

    if (user.role !== UserRole.ADMIN && job.data?.userId !== user.id) {
      throw new ForbiddenException('You do not have access to this job');
    }

    const state    = await job.getState();
    const progress = job.progress();
    const result   = state === 'completed' ? job.returnvalue : null;

    return { jobId, state, progress, result };
  }

  // ─── Get seller video upload stats ────────────────────────────────────────

  async getVideoStats(userId: string) {
    const shop = await this.shopRepo.findOne({ where: { ownerId: userId } });
    if (!shop) throw new ForbiddenException('No shop found');

    const subscription = await this.subscriptionRepo.findOne({
      where: {
        shopId: shop.id,
        status: SubscriptionStatus.ACTIVE,
        endDate: MoreThanOrEqual(new Date()),
      },
      order: { createdAt: 'DESC' },
    });

    const plan      = subscription?.plan || SubscriptionPlan.STARTER;
    const freeLimit = VIDEO_PLAN_LIMITS[plan];

    const startOfMonth = new Date();
    startOfMonth.setDate(1);
    startOfMonth.setHours(0, 0, 0, 0);

    const monthlyCount = await this.productRepo
      .createQueryBuilder('p')
      .where('p.shopId = :shopId', { shopId: shop.id })
      .andWhere('p.updatedAt >= :startOfMonth', { startOfMonth })
      .andWhere(PRODUCT_HAS_VIDEOS_SQL)
      .getCount();

    const totalVideos = await this.productRepo
      .createQueryBuilder('p')
      .where('p.shopId = :shopId', { shopId: shop.id })
      .andWhere(PRODUCT_HAS_VIDEOS_SQL)
      .getCount();

    return {
      plan,
      freeLimit,
      monthlyCount,
      remaining:         Math.max(0, freeLimit - monthlyCount),
      totalVideos,
      chargePerVideo:    VIDEO_CHARGE_PER_UPLOAD,
      nextVideoIsFree:   monthlyCount < freeLimit,
      nextVideoCharge:   monthlyCount >= freeLimit ? VIDEO_CHARGE_PER_UPLOAD : 0,
    };
  }

  // ─── Signed URL for viewing ────────────────────────────────────────────────

  async getSignedUrl(key: string, user: { id: string; role: string; shopId?: string }) {
    await this.assertKeyAccess(key, user);
    return { url: await getSignedViewUrl(key) };
  }

  private async assertKeyAccess(
    key: string,
    user: { id: string; role: string; shopId?: string },
  ): Promise<void> {
    const normalized = decodeURIComponent(key).replace(/^\/+/, '');
    if (!normalized || normalized.includes('..')) {
      throw new BadRequestException('Invalid media key');
    }

    if (user.role === UserRole.ADMIN) {
      return;
    }

    if (normalized.startsWith(`avatars/${user.id}/`) || normalized.startsWith(`uploads/${user.id}/`)) {
      return;
    }

    if (user.role === UserRole.SELLER) {
      const shopPrefix = await this.shopVideoPrefixForOwner(user.id);
      if (shopPrefix && normalized.startsWith(shopPrefix)) {
        return;
      }
    }

    if (user.role === 'staff' && user.shopId && normalized.startsWith(`videos/${user.shopId}/`)) {
      return;
    }

    throw new ForbiddenException('You do not have access to this file');
  }

  private shopVideoPrefixCache = new Map<string, string | null>();

  private async shopVideoPrefixForOwner(ownerId: string): Promise<string | null> {
    if (this.shopVideoPrefixCache.has(ownerId)) {
      return this.shopVideoPrefixCache.get(ownerId) ?? null;
    }
    const shop = await this.shopRepo.findOne({ where: { ownerId }, select: ['id'] });
    const prefix = shop ? `videos/${shop.id}/` : null;
    this.shopVideoPrefixCache.set(ownerId, prefix);
    return prefix;
  }
}
