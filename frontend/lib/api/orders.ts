import { apiClient } from './client';
import { unwrapApiData } from '@/lib/utils';

export interface CreateOrderData {
  paymentMethod: 'cod';
  shippingAddress: {
    name: string;
    phone: string;
    address: string;
    city: string;
    state: string;
    pincode: string;
    latitude?: number;
    longitude?: number;
  };
  deliveryNotes?: string;
  saveAddress?: boolean;
  addressType?: 'home' | 'work' | 'other';
}

export const ordersApi = {
  async createOrder(data: CreateOrderData) {
    const response = await apiClient.post('/orders', data, { skipErrorToast: true });
    return unwrapApiData<{ id: string; orderNumber?: string }>(response.data);
  },

  async getMyOrders(page = 1, limit = 20, status?: string) {
    const params = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (status) params.append('status', status);
    const response = await apiClient.get(`/orders?${params.toString()}`);
    return unwrapApiData(response.data);
  },

  async getOrderById(id: string) {
    const response = await apiClient.get(`/orders/${id}`);
    return unwrapApiData(response.data);
  },

  async cancelOrder(id: string, reason?: string) {
    const response = await apiClient.put(`/orders/${id}/cancel`, { reason });
    return unwrapApiData(response.data);
  },

  async verifyDeliveryOtp(orderId: string, otp: string) {
    const response = await apiClient.post(`/orders/${orderId}/verify-otp`, { otp });
    return unwrapApiData(response.data);
  },

  async trackOrder(orderNumber: string) {
    const response = await apiClient.get(`/orders/track/${orderNumber}`);
    return unwrapApiData(response.data);
  },

  // Seller order methods
  async getSellerOrders(page = 1, limit = 20, status?: string) {
    const params = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (status) params.append('status', status);
    const response = await apiClient.get(`/orders/seller/all?${params.toString()}`);
    return unwrapApiData(response.data);
  },

  async updateOrderStatus(orderId: string, status: string, options: { notes?: string; reasonCode?: string; outOfStockProductIds?: string[] } = {}) {
    const response = await apiClient.put(`/orders/seller/${orderId}/status`, { status, ...options }, { skipErrorToast: true });
    return unwrapApiData(response.data);
  },

  async updateDeliveryLocation(
    orderId: string,
    data: { latitude: number; longitude: number; staffName?: string; staffPhone?: string },
  ) {
    const response = await apiClient.put(`/orders/seller/${orderId}/location`, data);
    return unwrapApiData(response.data);
  },
};
