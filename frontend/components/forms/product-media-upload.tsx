'use client';

import { Image as ImageIcon, Video, X } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import { PRODUCT_IMAGE_ACCEPT, PRODUCT_VIDEO_ACCEPT } from '@/lib/utils/media';
import { VideoUploadFeeText } from '@/components/seller/video-upload-fee-text';

const MAX_IMAGES_DEFAULT = 5;
const MAX_VIDEOS_DEFAULT = 3;

type UploadSectionVariant = 'card' | 'plain';

interface ProductImagesUploadSectionProps {
  variant?: UploadSectionVariant;
  cardClassName?: string;
  existingUrls?: string[];
  newPreviewUrls: string[];
  onUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onRemoveExisting?: (index: number) => void;
  onRemoveNew: (index: number) => void;
  maxImages?: number;
  required?: boolean;
  disabled?: boolean;
  /** Grid style used on the seller “Add product” page */
  layout?: 'grid' | 'flex';
}

export function ProductImagesUploadSection({
  variant = 'plain',
  cardClassName,
  existingUrls = [],
  newPreviewUrls,
  onUpload,
  onRemoveExisting,
  onRemoveNew,
  maxImages = MAX_IMAGES_DEFAULT,
  required = false,
  disabled = false,
  layout = 'flex',
}: ProductImagesUploadSectionProps) {
  const total = existingUrls.length + newPreviewUrls.length;
  const canAddMore = total < maxImages && !disabled;

  const thumbnails = (
    <div
      className={cn(
        layout === 'grid' ? 'mb-3 grid grid-cols-4 gap-2' : 'flex flex-wrap gap-3',
      )}
    >
      {existingUrls.map((url, index) => (
        <div
          key={`img-existing-${index}`}
          className={cn(
            'relative overflow-hidden border',
            layout === 'grid'
              ? 'aspect-square rounded-xl border-gray-100'
              : 'h-24 w-24 rounded-lg',
          )}
        >
          <img src={url} alt="" className="h-full w-full object-cover" />
          {onRemoveExisting ? (
            <button
              type="button"
              disabled={disabled}
              aria-label={`Remove photo ${index + 1}`}
              onClick={() => onRemoveExisting(index)}
              className={cn(
                'absolute flex items-center justify-center text-white',
                layout === 'grid'
                  ? 'top-1 right-1 h-5 w-5 rounded-full bg-black/60'
                  : '-right-1 -top-1 rounded-full bg-destructive p-0.5',
              )}
            >
              <X className="h-3 w-3" />
            </button>
          ) : null}
        </div>
      ))}
      {newPreviewUrls.map((url, index) => (
        <div
          key={`img-new-${index}`}
          className={cn(
            'relative overflow-hidden border',
            layout === 'grid'
              ? 'aspect-square rounded-xl border-gray-100'
              : 'h-24 w-24 rounded-lg',
          )}
        >
          <img src={url} alt="" className="h-full w-full object-cover" />
          <button
            type="button"
            disabled={disabled}
            aria-label={`Remove new photo ${index + 1}`}
            onClick={() => onRemoveNew(index)}
            className={cn(
              'absolute flex items-center justify-center text-white',
              layout === 'grid'
                ? 'top-1 right-1 h-5 w-5 rounded-full bg-black/60'
                : '-right-1 -top-1 rounded-full bg-destructive p-0.5',
            )}
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      ))}
      {canAddMore ? (
        <label
          className={cn(
            'flex cursor-pointer flex-col items-center justify-center border-2 border-dashed transition-colors',
            layout === 'grid'
              ? 'aspect-square rounded-xl border-gray-200 hover:border-primary/40 hover:bg-primary/5'
              : 'h-24 w-24 rounded-lg border-muted-foreground/30 hover:border-primary',
          )}
        >
          <ImageIcon
            className={cn(
              'text-muted-foreground',
              layout === 'grid' ? 'mb-1 h-5 w-5 text-gray-300' : 'h-6 w-6',
            )}
          />
          <span
            className={cn(
              'text-muted-foreground',
              layout === 'grid' ? 'text-[10px] font-medium text-gray-400' : 'mt-1 text-xs',
            )}
          >
            {layout === 'grid' ? 'Add photo' : 'Upload'}
          </span>
          <input
            type="file"
            accept={PRODUCT_IMAGE_ACCEPT}
            aria-label="Add product photos"
            multiple
            disabled={disabled}
            className="hidden"
            onChange={onUpload}
          />
        </label>
      ) : null}
    </div>
  );

  const body = (
    <div className="space-y-3">
      {variant === 'plain' ? (
        <Label>
          Product Images{required ? ' *' : ''}{' '}
          <span className="text-muted-foreground font-normal">
            ({total}/{maxImages})
          </span>
        </Label>
      ) : null}
      {thumbnails}
      <p className="text-xs text-muted-foreground">JPG, PNG, WebP or GIF · max 50 MB per photo</p>
    </div>
  );

  if (variant === 'card') {
    return (
      <Card className={cn('border-gray-100 shadow-sm', cardClassName)}>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-extrabold text-gray-700">
            Product Images{required ? ' *' : ''}
            <span className="ml-2 text-xs font-semibold text-gray-400">
              ({total}/{maxImages})
            </span>
          </CardTitle>
          {required ? (
            <CardDescription className="text-xs">At least one photo is required</CardDescription>
          ) : null}
        </CardHeader>
        <CardContent className="space-y-2">{thumbnails}<p className="text-xs text-muted-foreground">JPG, PNG, WebP or GIF · max 50 MB per photo</p></CardContent>
      </Card>
    );
  }

  return body;
}

interface ProductVideosUploadSectionProps {
  variant?: UploadSectionVariant;
  cardClassName?: string;
  existingUrls?: string[];
  newPreviewUrls: string[];
  onUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onRemoveExisting?: (index: number) => void;
  onRemoveNew: (index: number) => void;
  maxVideos?: number;
  layout?: 'grid' | 'flex';
  showUploadFeeNote?: boolean;
  disabled?: boolean;
}

function VideoThumbnail({
  previewUrl,
  layout,
  onRemove,
  disabled,
}: {
  previewUrl?: string;
  disabled?: boolean;
  layout: 'grid' | 'flex';
  onRemove: () => void;
}) {
  return (
    <div
      className={cn(
        'relative overflow-hidden border bg-muted',
        layout === 'grid'
          ? 'aspect-square rounded-xl border-violet-100 bg-violet-50/50'
          : 'h-24 w-24 rounded-lg',
      )}
    >
      {previewUrl ? (
        <video src={previewUrl} className="h-full w-full object-cover" muted playsInline />
      ) : (
        <div className="flex h-full items-center justify-center">
          <Video className="h-8 w-8 text-muted-foreground" />
        </div>
      )}
      <button
        type="button"
        disabled={disabled}
        aria-label="Remove video"
        onClick={onRemove}
        className={cn(
          'absolute flex items-center justify-center text-white',
          layout === 'grid'
            ? 'top-1 right-1 h-5 w-5 rounded-full bg-black/60'
            : '-right-1 -top-1 rounded-full bg-destructive p-0.5',
        )}
      >
        <X className="h-3 w-3" />
      </button>
    </div>
  );
}

export function ProductVideosUploadSection({
  variant = 'plain',
  cardClassName,
  existingUrls = [],
  newPreviewUrls,
  onUpload,
  onRemoveExisting,
  onRemoveNew,
  maxVideos = MAX_VIDEOS_DEFAULT,
  layout = 'flex',
  showUploadFeeNote = true,
  disabled = false,
}: ProductVideosUploadSectionProps) {
  const total = existingUrls.length + newPreviewUrls.length;
  const canAddMore = total < maxVideos && !disabled;

  const thumbnails = (
    <div
      className={cn(
        layout === 'grid' ? 'mb-3 grid grid-cols-4 gap-2' : 'flex flex-wrap gap-3',
      )}
    >
      {existingUrls.map((url, index) => (
        <VideoThumbnail
          key={`vid-existing-${index}`}
          previewUrl={url}
          layout={layout}
          disabled={disabled || !onRemoveExisting}
          onRemove={() => onRemoveExisting?.(index)}
        />
      ))}
      {newPreviewUrls.map((url, index) => (
        <VideoThumbnail
          key={`vid-new-${index}`}
          previewUrl={url}
          layout={layout}
          disabled={disabled}
          onRemove={() => onRemoveNew(index)}
        />
      ))}
      {canAddMore ? (
        <label
          className={cn(
            'flex cursor-pointer flex-col items-center justify-center border-2 border-dashed transition-colors',
            layout === 'grid'
              ? 'aspect-square rounded-xl border-violet-200 bg-violet-50/30 hover:border-violet-400 hover:bg-violet-50'
              : 'h-24 w-24 rounded-lg border-muted-foreground/30 hover:border-primary',
          )}
        >
          <Video
            className={cn(
              layout === 'grid' ? 'mb-1 h-5 w-5 text-violet-400' : 'h-6 w-6 text-muted-foreground',
            )}
          />
          <span
            className={cn(
              layout === 'grid'
                ? 'text-[10px] font-medium text-violet-500'
                : 'mt-1 text-xs text-muted-foreground',
            )}
          >
            {layout === 'grid' ? 'Add video' : 'Upload'}
          </span>
          <input
            type="file"
            accept={PRODUCT_VIDEO_ACCEPT}
            aria-label="Add product videos"
            multiple
            disabled={disabled}
            className="hidden"
            onChange={onUpload}
          />
        </label>
      ) : null}
    </div>
  );

  const feeNote = showUploadFeeNote ? (
    <p className="text-xs text-muted-foreground"><VideoUploadFeeText /></p>
  ) : null;

  if (variant === 'card') {
    return (
      <Card className={cn('border-violet-100 shadow-sm', cardClassName)}>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-extrabold text-gray-700">
            Product Videos{' '}
            <span className="text-xs font-semibold text-violet-600">(optional, max {maxVideos})</span>
          </CardTitle>
          <CardDescription className="text-xs">
            MP4, M4V, MOV, AVI or WebM · max 200 MB per video
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {thumbnails}
          {feeNote}
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-3">
      <Label>
        Product Videos{' '}
        <span className="text-muted-foreground font-normal">
          (optional, max {maxVideos}) — {total}/{maxVideos}
        </span>
      </Label>
      {thumbnails}
      <p className="text-xs text-muted-foreground">MP4, M4V, MOV, AVI or WebM · max 200 MB per video</p>
      {feeNote}
    </div>
  );
}

export { MAX_IMAGES_DEFAULT, MAX_VIDEOS_DEFAULT };
