'use client';

import { useQuery } from '@tanstack/react-query';
import { apiClient } from '@/lib/api/client';
import { unwrapApiData } from '@/lib/utils/api';

interface VideoUploadPricing {
  chargePerVideo?: number;
}

export function useVideoUploadPricing() {
  const { data } = useQuery({
    queryKey: ['seller', 'video-upload-pricing'],
    queryFn: async () => {
      const { data } = await apiClient.get('/media/video-stats', { skipErrorToast: true });
      return unwrapApiData<VideoUploadPricing>(data);
    },
    retry: false,
  });

  const price = data?.chargePerVideo;
  return typeof price === 'number' && Number.isFinite(price) && price >= 0 ? price : undefined;
}
