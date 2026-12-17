import { Injectable, Logger } from '@nestjs/common';
import axios from 'axios';
import { SELLER_RESPONSE_MINUTES } from '../../core/constants/order-seller-response';
 
@Injectable()
export class WhatsappService {
  private readonly logger = new Logger(WhatsappService.name);
  private readonly token   = process.env.WHATSAPP_TOKEN;
  private readonly phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;
 
  private get enabled() {
    return process.env.WHATSAPP_ENABLED === 'true' && !!(this.token && this.phoneId);
  }
 
  private async send(to: string, message: string): Promise<boolean> {
    if (process.env.WHATSAPP_ENABLED !== 'true') return false;
    if (!this.enabled) {
      this.logger.warn('WhatsApp is enabled but provider credentials are missing');
      return false;
    }
    if (!to) return false;
    const phone = to.startsWith('+') ? to.replace('+', '') : `91${to}`;
 
    try {
      await axios.post(
        `https://graph.facebook.com/v19.0/${this.phoneId}/messages`,
        {
          messaging_product: 'whatsapp',
          to: phone,
          type: 'text',
          text: { body: message },
        },
        {
          headers: {
            Authorization: `Bearer ${this.token}`,
            'Content-Type': 'application/json',
          },
        },
      );
      return true;
    } catch {
      this.logger.warn('WhatsApp send failed');
      return false;
    }
  }
 
  // ─── Order placed — customer ────────────────────────────────
  async sendOrderPlacedWithScamWarning(
    customerPhone: string,
    customerName: string,
    orderNumber: string,
    shopName: string,
    totalAmount: number,
    paymentMethod: 'cod' | 'razorpay',
  ): Promise<boolean> {
    const msg = [
      'LocalKart — Order placed',
      `Hello ${customerName},`,
      `Order #${orderNumber} at ${shopName} is waiting for the seller to respond.`,
      `Amount: ₹${totalAmount}.`,
      paymentMethod === 'cod' ? 'No payment has been taken. Pay only when you receive your order.' : 'Payment is available after the seller accepts your order.',
      'Track your order in LocalKart for live updates.',
    ].join('\n');
    return this.send(customerPhone, msg);
  }

  // ─── Order status update — customer ──────────────────────────
  async sendOrderStatusUpdate(customerPhone: string, customerName: string, orderNumber: string, status: string): Promise<boolean> {
    const messages: Record<string, string> = {
      waiting_for_seller: `Your order #${orderNumber} is waiting for the seller to respond.`,
      confirmed: `Seller accepted your order. It's on the way. Order #${orderNumber}.`,
      rejected: `Seller rejected your order. No payment was taken. Open LocalKart for the reason. Order #${orderNumber}.`,
      seller_no_response: `Seller did not respond in time. Order #${orderNumber} was cancelled.`,
      processing: `Your order #${orderNumber} is being prepared.`,
      ready_for_pickup: `Your order #${orderNumber} is ready for pickup.`,
      out_for_delivery: `Your order #${orderNumber} is out for delivery. Your Delivery Code is in your order screen. share this code with the delivery person only when you receive your order.`,
      delivered: `Your order #${orderNumber} has been delivered. Thank you for shopping with LocalKart.`,
      cancelled: `Your order #${orderNumber} was cancelled.`,
    };
    const text = messages[status];
    if (!text) return false;
    return this.send(customerPhone, `LocalKart Order Update\n\nHello ${customerName},\n\n${text}`);
  }

  // ─── Return / dispute resolution — customer ─────────────────
  async sendReturnStatusUpdate(
    customerPhone: string,
    customerName: string,
    orderNumber: string,
    event: 'approved' | 'rejected' | 'refunded',
    detail?: string,
  ): Promise<boolean> {
    const EVENT_MSG: Record<string, string> = {
      approved: `✅ Your return request for order *#${orderNumber}* has been *approved*. The shop will arrange pickup or follow-up steps.`,
      rejected: `❌ Your return request for order *#${orderNumber}* was *not approved*.${detail ? ` Reason: ${detail}` : ''}`,
      refunded: `💸 Refund of *₹${detail ?? 'your order amount'}* for order *#${orderNumber}* has been initiated. It may take 3–5 business days to reflect.`,
    };
    const text = EVENT_MSG[event];
    if (!text) return false;
    const msg = `🛒 *LocalKart Return Update*\n\nHello ${customerName},\n\n${text}`;
    return this.send(customerPhone, msg);
  }

  // ─── Return / dispute resolution — seller (shop owner) ────────
  async sendReturnStatusUpdateToSeller(
    sellerPhone: string,
    shopName: string,
    orderNumber: string,
    event: 'approved' | 'rejected' | 'refunded',
    detail?: string,
  ): Promise<boolean> {
    const EVENT_MSG: Record<string, string> = {
      approved: `📋 Admin *approved* the return for order *#${orderNumber}* at *${shopName}*. Arrange pickup and update inventory when items are received. Commission may be adjusted on refund.`,
      rejected: `📋 Admin *rejected* the return for order *#${orderNumber}* at *${shopName}*. The order remains delivered — no refund.${detail ? ` Note: ${detail}` : ''}`,
      refunded: `💸 Admin processed a *refund of ₹${detail ?? '—'}* for order *#${orderNumber}* at *${shopName}*. Order is marked returned; check commission bills for settlement impact.`,
    };
    const text = EVENT_MSG[event];
    if (!text) return false;
    const msg = `🏪 *LocalKart Seller — Return Update*\n\n${text}\n\nOpen the seller app for details.`;
    return this.send(sellerPhone, msg);
  }

  // ─── New order alert — seller ─────────────────────────────────
  async sendNewOrderToSeller(
    sellerPhone:  string,
    shopName:     string,
    orderNumber:  string,
    itemsSummary: string,
    totalAmount:  number,
  ): Promise<boolean> {
    const msg = [
      `🔔 *New Order — ${shopName}*`,
      ``,
      `📋 Order: *#${orderNumber}*`,
      `🛍️ Items: ${itemsSummary}`,
      `💰 Total: *₹${totalAmount}*`,
      ``,
      `Open LocalKart Seller to accept or reject this order.`,
      ``,
      `⏰ Please respond within ${SELLER_RESPONSE_MINUTES} minutes.`,
    ].join('\n');
 
    return this.send(sellerPhone, msg);
  }
 
  // ─── Commission reminder — seller ────────────────────────────
  async sendCommissionReminder(
    sellerPhone:      string,
    shopName:         string,
    billDate:         string,
    commissionAmount: number,
    fineAmount:       number,
    daysOverdue:      number,
  ): Promise<boolean> {
    const total    = commissionAmount + fineAmount;
    const isOverdue = daysOverdue > 0;
 
    const msg = [
      isOverdue
        ? `⚠️ *LocalKart — Commission Overdue!*`
        : `💳 *LocalKart — Commission Due*`,
      ``,
      `Shop: *${shopName}*`,
      `Date: ${billDate}`,
      `Commission: ₹${commissionAmount.toFixed(2)}`,
      ...(fineAmount > 0 ? [`Late fine (${daysOverdue}d × ₹25): ₹${fineAmount}`] : []),
      ``,
      `*Total Due: ₹${total.toFixed(2)}*`,
      ``,
      `Pay now in LocalKart Seller app → Commission Bills`,
      ``,
      isOverdue
        ? `❗ Fine increases ₹25 every day until paid.`
        : `⏰ Pay by midnight to avoid ₹25/day fine.`,
    ].join('\n');
 
    return this.send(sellerPhone, msg);
  }
 
  // ─── Weekly earnings summary — seller ────────────────────────
  async sendWeeklyEarningsSummary(
    sellerPhone:  string,
    shopName:     string,
    weekLabel:    string,
    orderCount:   number,
    grossEarnings:number,
    commission:   number,
    netEarnings:  number,
  ): Promise<boolean> {
    const msg = [
      `📊 *LocalKart — Weekly Summary*`,
      ``,
      `Shop: *${shopName}*`,
      `Week: ${weekLabel}`,
      ``,
      `📦 Orders: *${orderCount}*`,
      `💰 Gross: ₹${grossEarnings.toFixed(2)}`,
      `📉 Commission: -₹${commission.toFixed(2)}`,
      `✅ *Net Earnings: ₹${netEarnings.toFixed(2)}*`,
      ``,
      `Keep it up! 🚀 View details in the seller app.`,
    ].join('\n');
 
    return this.send(sellerPhone, msg);
  }

  /** OTP for login / verification */
  async sendOtpMessage(phone: string, otp: string): Promise<boolean> {
    const msg = [
      `🔐 *LocalKart OTP Verification*`,
      ``,
      `Your OTP is: *${otp}*`,
      `Valid for 5 minutes. Do NOT share with anyone.`,
      ``,
    ].join('\n');
    return this.send(phone, msg);
  }
}
