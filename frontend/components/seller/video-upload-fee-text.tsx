'use client';

import { useVideoUploadPricing } from '@/hooks/use-video-upload-pricing';

export function VideoUploadFeeText() {
  const price = useVideoUploadPricing();

  if (price === undefined) return <span>Video uploads are charged after your plan’s free allowance</span>;
  return <span>Rs {price} per video after your plan’s free allowance</span>;
}
