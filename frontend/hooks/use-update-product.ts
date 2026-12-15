import { useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/lib/api/client';
import { unwrapApiData } from '@/lib/utils/api';

export function useUpdateProduct() {
  const queryClient = useQueryClient();

  const mutation = useMutation({
    retry: false,
    mutationFn: async ({
      productId,
      formData,
      data,
    }: {
      productId: string;
      formData?: FormData;
      data?: Record<string, unknown>;
    }) => {
      let payload: Record<string, unknown> = data ?? {};

      if (formData) {
        formData.forEach((value, key) => {
          if (key.startsWith('existing') || key.startsWith('new')) return;
          const str = String(value);
          if (['price', 'mrp', 'stock'].includes(key)) {
            payload[key] = Number(str);
          } else {
            payload[key] = str;
          }
        });

        const existingImages = formData.get('existingImages');
        const existingVideos = formData.get('existingVideos');
        if (existingImages) {
          payload.images = JSON.parse(String(existingImages));
        }
        if (existingVideos) {
          payload.videos = JSON.parse(String(existingVideos));
        }
      }

      const { data: response } = await apiClient.put(`/catalog/seller/products/${productId}`, payload, { skipErrorToast: true });
      return unwrapApiData<{ status?: string }>(response);
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['seller', 'products'] });
      queryClient.invalidateQueries({ queryKey: ['seller-product', variables.productId] });
    },
  });

  return {
    updateProduct: mutation.mutateAsync,
    isLoading: mutation.isPending,
  };
}
