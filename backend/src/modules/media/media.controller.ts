import {
  Controller,
  Post,
  Get,
  Query,
  Param,
  UseGuards,
  UseInterceptors,
  UploadedFile,
  BadRequestException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { MediaService } from './media.service';
import { JwtAuthGuard } from '../../core/guards/jwt-auth.guard';
import { CurrentUser } from '../../core/decorators/current-user.decorator';
import { Roles } from '../../core/decorators/roles.decorator';
import { RolesGuard } from '../../core/guards/roles.guard';
import { UserRole } from '../../core/entities/user.entity';
import { acceptVideoUpload } from './video-mime.util';
import { acceptGeneralUpload } from './upload-file.util';
import { GENERAL_UPLOAD_BYTES, VIDEO_UPLOAD_BYTES } from '../../core/utils/upload-limits';

@Controller('media')
@UseGuards(JwtAuthGuard, RolesGuard)
export class MediaController {
  constructor(private readonly mediaService: MediaService) {}

  // ─── Image Upload ──────────────────────────────────────────────────────────

  @Post('upload')
  @UseInterceptors(FileInterceptor('file', {
    limits: { fileSize: GENERAL_UPLOAD_BYTES },
    fileFilter: (req, file, cb) => acceptGeneralUpload(file, cb),
  }))
  async uploadFile(
    @CurrentUser() user: any,
    @UploadedFile() file: Express.Multer.File,
    @Query('type') type?: string,
  ) {
    if (!file) throw new BadRequestException('No file provided');
    if (file.size === 0) throw new BadRequestException('The selected file is empty. Choose another file.');
    return this.mediaService.uploadFile(user.id, file, type);
  }

  // ─── Video Upload (Sellers only) ──────────────────────────────────────────

  @Post('upload-video')
  @Roles(UserRole.SELLER)
  @UseInterceptors(FileInterceptor('file', {
    limits: { fileSize: VIDEO_UPLOAD_BYTES },
    fileFilter: (req, file, cb) => {
      acceptVideoUpload(file, (error, acceptFile) => {
        if (error) {
          return cb(
            new BadRequestException(error.message || 'Unsupported video format. Use MP4, M4V, MOV, AVI or WebM.'),
            false,
          );
        }
        cb(null, acceptFile);
      });
    },
  }))
  async uploadVideo(
    @CurrentUser() user: any,
    @UploadedFile() file: Express.Multer.File,
    @Query('productId') productId?: string,
  ) {
    if (!file) throw new BadRequestException('No video file provided');
    if (file.size === 0) throw new BadRequestException('The selected video is empty. Choose another file.');
    return this.mediaService.uploadVideo(user.id, file, productId);
  }

  // ─── Video Stats (how many uploads, charge info) ──────────────────────────

  @Get('video-stats')
  @Roles(UserRole.SELLER)
  async getVideoStats(@CurrentUser() user: any) {
    return this.mediaService.getVideoStats(user.id);
  }

  // ─── Signed URL for secure viewing ────────────────────────────────────────

  @Get('signed-url/:key')
  async getSignedUrl(@CurrentUser() user: any, @Param('key') key: string) {
    if (!key) throw new BadRequestException('Key is required');
    return this.mediaService.getSignedUrl(key, user);
  }

  // ─── Video processing status ──────────────────────────────────────────────

  @Get('video-status/:jobId')
  @Roles(UserRole.SELLER, UserRole.ADMIN)
  async getVideoProcessingStatus(@CurrentUser() user: any, @Param('jobId') jobId: string) {
    return this.mediaService.getVideoStatus(jobId, user);
  }
}
