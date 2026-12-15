'use client';

import { useMemo, useState } from 'react';
import { Loader2, Video } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  MAX_VIDEOS_DEFAULT,
  ProductVideosUploadSection,
} from '@/components/forms/product-media-upload';
import { ErrorState } from '@/components/ui/error-state';
import { useSellerProducts } from '@/hooks/use-seller-products';
import { useUpdateProduct } from '@/hooks/use-update-product';
import { cn } from '@/lib/utils';
import { selectMediaFiles } from '@/lib/utils/media';
import { useMediaUpload } from '@/hooks/use-media-upload';
import { MediaUploadProgress } from '@/components/forms/media-upload-progress';
import { getApiErrorMessage } from '@/lib/api/errors';
import type { Product } from '@/types/product';

export function SellerProductVideosPanel({
  className,
  onSavedSuccessfully,
}: {
  className?: string;
  /** e.g. navigate to Products list after save on the standalone Videos page */
  onSavedSuccessfully?: () => void;
}) {
  const [productId, setProductId] = useState('');
  const [existingVideos, setExistingVideos] = useState<string[]>([]);
  const [newVideos, setNewVideos] = useState<File[]>([]);
  const [newVideoUrls, setNewVideoUrls] = useState<string[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const { updateProduct } = useUpdateProduct();
  const videoUpload = useMediaUpload('video');
  const {
    data: products = [],
    isLoading: productsLoading,
    isError: productsError,
    error: productsLoadError,
    refetch: refetchProducts,
  } = useSellerProducts({ limit: 100 });

  const approvedProducts = useMemo(
    () => products.filter((p) => p.status === 'approved'),
    [products],
  );

  const selectedProduct = approvedProducts.find((p) => p.id === productId);

  const resetNewUploads = () => {
    newVideoUrls.forEach((url) => URL.revokeObjectURL(url));
    newVideos.forEach(videoUpload.forget);
    setNewVideos([]);
    setNewVideoUrls([]);
  };

  const onSelectProduct = (id: string) => {
    setProductId(id);
    const product = approvedProducts.find((p) => p.id === id);
    setExistingVideos(product?.videos ?? []);
    resetNewUploads();
  };

  const handleVideoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selection = selectMediaFiles(Array.from(e.target.files || []), 'video');
    e.target.value = '';
    if (selection.errors.length) toast.error(selection.errors.join('; '));
    const files = selection.files;
    const total = existingVideos.length + newVideos.length + files.length;
    if (total > MAX_VIDEOS_DEFAULT) {
      toast.error(`Maximum ${MAX_VIDEOS_DEFAULT} videos allowed`);
      return;
    }
    setNewVideos((prev) => [...prev, ...files]);
    setNewVideoUrls((prev) => [...prev, ...files.map((f) => URL.createObjectURL(f))]);
  };

  const removeExistingVideo = (index: number) => {
    setExistingVideos((prev) => prev.filter((_, i) => i !== index));
  };

  const removeNewVideo = (index: number) => {
    URL.revokeObjectURL(newVideoUrls[index]);
    videoUpload.forget(newVideos[index]);
    setNewVideos((prev) => prev.filter((_, i) => i !== index));
    setNewVideoUrls((prev) => prev.filter((_, i) => i !== index));
  };

  const hasChanges =
    newVideos.length > 0 ||
    (!!selectedProduct &&
      JSON.stringify(existingVideos) !== JSON.stringify(selectedProduct.videos ?? []));

  const handleSave = async () => {
    if (!productId) {
      toast.error('Select a product first');
      return;
    }

    if (isSaving || videoUpload.isUploading) return;
    setIsSaving(true);
    try {
      let uploaded: string[] = [];
      if (newVideos.length > 0) {
        uploaded = await videoUpload.upload(newVideos);
      }

      const allVideos = [...existingVideos, ...uploaded];
      await updateProduct({
        productId,
        data: { videos: allVideos },
      });

      toast.success('Product videos saved');
      setExistingVideos(allVideos);
      resetNewUploads();
      onSavedSuccessfully?.();
    } catch (error) {
      toast.error(getApiErrorMessage(error, 'Could not save product videos. Please try again.'));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Card className={cn('border-violet-200 shadow-sm', className)}>
      <CardHeader className="pb-3">
        <CardTitle className="text-sm font-extrabold text-gray-900 flex items-center gap-2">
          <Video className="h-4 w-4 text-violet-600" />
          Product Videos
          <span className="text-xs font-semibold text-violet-600">(optional, max {MAX_VIDEOS_DEFAULT})</span>
        </CardTitle>
        <CardDescription className="text-xs">
          Add short product clips here or from Add Product — videos show on the product page and Videos feed
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {productsError ? (
          <ErrorState title="Could not load products" message={getApiErrorMessage(productsLoadError, 'Please retry loading your products.')} onRetry={() => refetchProducts()} />
        ) : productsLoading ? (
          <div className="flex items-center justify-center py-8 text-muted-foreground">
            <Loader2 className="mr-2 h-5 w-5 animate-spin" />
            Loading products…
          </div>
        ) : (
          <>
            <Select value={productId} onValueChange={onSelectProduct} disabled={isSaving || videoUpload.isUploading}>
              <SelectTrigger className="rounded-xl">
                <SelectValue placeholder="Select approved product..." />
              </SelectTrigger>
              <SelectContent>
                {approvedProducts.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {productId ? (
              <>
                <ProductVideosUploadSection
                  variant="plain"
                  layout="grid"
                  existingUrls={existingVideos}
                  newPreviewUrls={newVideoUrls}
                  onUpload={handleVideoUpload}
                  onRemoveExisting={removeExistingVideo}
                  onRemoveNew={removeNewVideo}
                  disabled={isSaving || videoUpload.isUploading}
                />
                <MediaUploadProgress progress={videoUpload.progress} error={videoUpload.error} label="Videos" />
                <Button
                  type="button"
                  onClick={handleSave}
                  disabled={!hasChanges || isSaving || videoUpload.isUploading}
                  className="w-full rounded-xl bg-violet-600 font-bold hover:bg-violet-700"
                >
                  {isSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                  {videoUpload.isUploading ? 'Uploading videos…' : 'Save videos to product'}
                </Button>
              </>
            ) : (
              <p className="py-6 text-center text-xs text-muted-foreground">
                {approvedProducts.length === 0
                  ? 'No approved products yet — list a product and wait for approval.'
                  : 'Pick a product to upload or manage videos'}
              </p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
