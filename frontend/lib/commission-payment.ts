export interface CommissionPaymentResult {
  razorpay_payment_id: string;
  razorpay_order_id: string;
  razorpay_signature: string;
}

export async function verifyCommissionPayment(api: { post: (url: string, body: unknown) => Promise<unknown> }, billId: string, result: CommissionPaymentResult) {
  return api.post(`/commission/verify/${billId}`, {
    razorpayPaymentId: result.razorpay_payment_id,
    razorpayOrderId: result.razorpay_order_id,
    razorpaySignature: result.razorpay_signature,
  });
}
