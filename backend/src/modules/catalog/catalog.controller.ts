import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  HttpCode,
  HttpStatus,
  Res,
  UseInterceptors,
  UploadedFile,
  BadRequestException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Response } from 'express';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, MoreThan } from 'typeorm';
import { CatalogService } from './catalog.service';
import { SearchService } from './search.service';
import { BulkUploadService } from './bulk-upload.service';
import { FeaturedVideoService } from '../seller/featured-video.service';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { SearchQueryDto } from './dto/search-query.dto';
import { VisualSearchDto } from './dto/visual-search.dto';
import { JwtAuthGuard } from '../../core/guards/jwt-auth.guard';
import { RolesGuard } from '../../core/guards/roles.guard';
import { Roles } from '../../core/decorators/roles.decorator';
import { CurrentUser } from '../../core/decorators/current-user.decorator';
import { Public } from '../../core/decorators/public.decorator';
import { UserRole } from '../../core/entities/user.entity';
import { Product } from '../../core/entities/product.entity';
import { DailyOffer } from '../../core/entities/daily-offer.entity';
import { ReadThrottle } from '../../core/decorators/read-throttle.decorator';
import { ProductLikeService } from './product-like.service';
import { BULK_UPLOAD_BYTES } from '../../core/utils/upload-limits';

@Controller('catalog')
@UseGuards(JwtAuthGuard, RolesGuard)
export class CatalogController {
  constructor(
    private readonly catalogService: CatalogService,
    private readonly searchService: SearchService,
    private readonly bulkUploadService: BulkUploadService,
    @InjectRepository(Product)
    private productRepository: Repository<Product>,
    @InjectRepository(DailyOffer)
    private offerRepository: Repository<DailyOffer>,
    private readonly featuredVideoService: FeaturedVideoService,
    private readonly productLikeService: ProductLikeService,
  ) {}

  // ==================== PUBLIC ENDPOINTS ====================

  @Public()
  @ReadThrottle()
  @Get('products')
  async getProducts(@Query() query: SearchQueryDto) {
    return this.catalogService.getProducts(query);
  }

  @Public()
  @ReadThrottle()
  @Get('products/:slug')
  async getProductBySlug(@Param('slug') slug: string) {
    return this.catalogService.getProductBySlug(slug);
  }

  @Post('products/:id/like')
  async toggleProductLike(@CurrentUser() user: any, @Param('id') id: string) {
    return this.productLikeService.toggle(user.id, id);
  }

  @Get('likes/ids')
  async getLikedProductIds(@CurrentUser() user: any) {
    return this.productLikeService.getLikedProductIds(user.id);
  }

  @Public()
  @ReadThrottle()
  @Get('sponsored')
  async getSponsored(
    @Query('lat') lat?: string,
    @Query('lng') lng?: string,
  ) {
    return this.searchService.getSponsoredProducts(
      lat ? parseFloat(lat) : undefined,
      lng ? parseFloat(lng) : undefined,
    );
  }

  @Public()
  @ReadThrottle()
  @Get('categories')
  async getCategories() {
    return this.catalogService.getCategories();
  }

  @Public()
  @ReadThrottle()
  @Get('categories/:slug')
  async getCategoryBySlug(@Param('slug') slug: string) {
    return this.catalogService.getCategoryBySlug(slug);
  }

  @Public()
  @ReadThrottle()
  @Get('search')
  async search(@Query('q') q: string, @Query('lat') lat?: string, @Query('lng') lng?: string) {
    return this.searchService.searchProducts(
      q,
      lat ? parseFloat(lat) : undefined,
      lng ? parseFloat(lng) : undefined,
    );
  }

  @Public()
  @Post('visual-search')
  @HttpCode(HttpStatus.OK)
  async visualSearch(@Body() dto: VisualSearchDto) {
    return this.searchService.visualSearch(dto.categoryType, dto.limit);
  }

  @Public()
  @ReadThrottle()
  @Get('shop/:shopId/products')
  async getShopProducts(@Param('shopId') shopId: string, @Query() query: SearchQueryDto) {
    return this.catalogService.getShopProducts(shopId, query);
  }

  @Public()
  @ReadThrottle()
  @Get('today-offers')
  async getTodayOffers(@Query('lat') lat?: string, @Query('lng') lng?: string) {
    const now = new Date();
    const query = this.productRepository
      .createQueryBuilder('product')
      .innerJoin('daily_offers', 'offer', 'offer.productId = product.id')
      .leftJoinAndSelect('product.shop', 'shop')
      .where('offer.isActive = :isActive', { isActive: true })
      .andWhere('offer.expiresAt > :now', { now })
      .andWhere('product.status = :status', { status: 'approved' });

    if (lat && lng) {
      query
        .addSelect(
          `ST_Distance(shop.location, ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)::geography)`,
          'distance',
        )
        .setParameters({ lng, lat })
        .orderBy('distance', 'ASC');
    } else {
      query.orderBy('offer.createdAt', 'DESC');
    }

    query.limit(30);
    const products = await query.getMany();

    // Attach offer details to each product
    for (const product of products) {
      const offer = await this.offerRepository.findOne({
        where: { productId: product.id, isActive: true, expiresAt: MoreThan(now) },
      });
      (product as any).daily_offer = offer;
      (product as any).daily_offers = offer ? [offer] : [];
    }

    return { data: products };
  }

  @Public()
  @ReadThrottle()
  @Get('featured-videos')
  async getFeaturedVideos(@Query('limit') limit?: string) {
    const videos = await this.featuredVideoService.getActiveFeaturedVideos(
      limit ? parseInt(limit, 10) : 12,
    );
    return { data: videos };
  }

  // ==================== SELLER ENDPOINTS ====================

  @Post('seller/products')
  @Roles(UserRole.SELLER)
  async createProduct(@CurrentUser() user: any, @Body() createProductDto: CreateProductDto) {
    return this.catalogService.createProduct(user.id, createProductDto);
  }

  @Put('seller/products/:id')
  @Roles(UserRole.SELLER)
  async updateProduct(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() updateProductDto: UpdateProductDto,
  ) {
    return this.catalogService.updateProduct(user.id, id, updateProductDto);
  }

  @Delete('seller/products/:id')
  @Roles(UserRole.SELLER)
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteProduct(@CurrentUser() user: any, @Param('id') id: string) {
    await this.catalogService.deleteProduct(user.id, id);
  }

  @ReadThrottle()
  @Get('seller/products')
  @Roles(UserRole.SELLER)
  async getSellerProducts(@CurrentUser() user: any, @Query() query: SearchQueryDto) {
    return this.catalogService.getSellerProducts(user.id, query);
  }

  @ReadThrottle()
  @Get('seller/products/:id')
  @Roles(UserRole.SELLER)
  async getSellerProductById(@CurrentUser() user: any, @Param('id') id: string) {
    return this.catalogService.getSellerProductById(user.id, id);
  }

  @ReadThrottle()
  @Get('seller/product-limit')
  @Roles(UserRole.SELLER)
  async getSellerProductLimit(@CurrentUser() user: any) {
    return this.catalogService.getSellerProductLimit(user.id);
  }

  @ReadThrottle()
  @Get('seller/bulk-upload/template')
  @Roles(UserRole.SELLER)
  async downloadBulkTemplate(@Res() res: Response) {
    const buffer = this.bulkUploadService.generateTemplate();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename=localkart-products-template.xlsx');
    res.send(buffer);
  }

  @Post('seller/bulk-upload')
  @Roles(UserRole.SELLER)
  @UseInterceptors(FileInterceptor('file', {
    limits: { fileSize: BULK_UPLOAD_BYTES },
    fileFilter: (req, file, cb) => {
      const mime = (file.mimetype || '').toLowerCase().split(';', 1)[0].trim();
      const spreadsheet = /\.(xlsx|xls)$/i.test(file.originalname) || ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel'].includes(mime);
      cb(spreadsheet ? null : new BadRequestException('Only Excel files (.xlsx / .xls) are allowed.'), spreadsheet);
    },
  }))
  async bulkUpload(
    @CurrentUser() user: any,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return this.bulkUploadService.processUpload(user.id, file);
  }
}
