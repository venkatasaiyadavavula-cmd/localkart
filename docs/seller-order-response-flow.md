# Seller order response flow

## Before and after

| Area | Before | After |
| --- | --- | --- |
| Buy Now / checkout | Checkout created `pending_otp`, generated an order-confirmation OTP and sent it by SMS; COD stock was decremented at creation, Razorpay stock only at payment. | Buy Now still opens the existing checkout; placing the order creates `waiting_for_seller`, reserves stock for COD and Razorpay, and does not generate/send an order-confirmation code. |
| Seller response | Seller/staff could enter the customer's OTP to move a pending order to `confirmed`; seller UI called the next processing action “Accept Order”. | Seller dashboard and orders prominently show **Accept** and **Reject**, a waiting/new-order badge, a countdown and opt-in sound. Accept is `confirmed`; rejection requires one fixed code. Staff with `orders:write` delegates to the same shop-scoped service. |
| Customer tracking | Pending OTP was hidden from some tracking actions; accepted/timeout messages were not explicit. | Waiting orders are trackable. Accepted: `Seller accepted your order. It's on the way.` Rejected: `Seller rejected your order: <label>. No payment was taken.` Timeout: `Seller did not respond in time.` |
| Delivery | A delivery OTP could be generated at checkout and/or dispatch; customer detail stripped it. | Only delivery uses a code. It is generated at out-for-delivery, shown to the owning customer in detail/list and authenticated tracking, and verified by customer, shop seller or scoped staff. UI says **Delivery Code**. |
| Stock / cancellation | COD stock was decremented at creation; cancellation incremented directly without an idempotency marker; seller generic cancellation did not restore stock. | Stock is reserved at creation for both methods. Reject, customer cancel, seller/admin cancellation and timeout restore once under an order row lock. Optional OUT_OF_STOCK marks the listing unavailable without undoing restoration. |
| Notifications | WhatsApp messages implied OTP confirmation; provider failures were inconsistently handled. | WhatsApp is optional and gated by `WHATSAPP_ENABLED=true`; failures are caught and never roll back order changes. A WhatsApp-dependent login-code action reports a clear error instead of success. |

## State and API flow

1. `POST /orders` validates the cart, shop approval/open status and seller self-dealing rule, then locks the customer row and counts waiting orders across all shops. A fourth live waiting order returns `400`: `You can have up to 3 orders waiting for sellers. Please wait for a seller to respond or cancel an existing order.` Expired waiting rows do not count; the scheduler still restores their stock.
2. The order is saved as `waiting_for_seller` with `sellerResponseDeadline = now + 20 minutes` and `stockReservedAt`. Product stock is decremented in the same transaction. The cart is cleared after commit; email/WhatsApp are best-effort and cannot fail checkout.
3. Seller/staff calls the existing `PUT /orders/seller/:id/status` (staff delegates through its existing scoped endpoint) with `{ "status": "confirmed" }` or `{ "status": "rejected", "reasonCode": "OUT_OF_STOCK", "outOfStockProductIds": ["<ordered-product-id>"] }`. The product IDs are optional and only valid for `OUT_OF_STOCK`. A reason is required and free text is not stored.
4. Accept sets `confirmed` and `confirmedAt`; it never generates a customer confirmation code. The customer receives the exact accepted text in order detail/list and live tracking. Razorpay payment is available only after acceptance; payment never changes the order status to accepted on behalf of the seller.
5. Reject sets `rejected`, stores only the fixed reason code, restores stock once and emits a tracking update. The customer can choose **Browse similar products**. `OTHER` displays `The seller could not fulfil this order.`
6. The scheduler runs on module startup and every minute. It rechecks each candidate under an order row lock; at/after the deadline it sets `cancelled`, `SELLER_NO_RESPONSE`, `cancelledAt`, restores stock once and emits the timeout update. Repeated ticks/restarts are safe. Seller responses after the deadline also trigger the same cancellation and return a clear error.
7. The customer can cancel while waiting via the existing `PUT /orders/:id/cancel`; repeat cancellation is idempotent. Seller/admin cancellation after acceptance retains the existing allowed transitions and uses the same stock restoration helper.
8. Out-for-delivery generates a six-digit Delivery Code if absent. The owning customer sees it in order detail/list and authenticated tracking; seller lists, staff/admin detail and the public order-number tracking endpoint do not expose it. The delivery person may ask for it only when the order is received. The existing verification endpoint is retained for compatibility but now only verifies `out_for_delivery` and marks delivered.

## Fixed reason codes and English labels

The frontend has one shared label map at `frontend/lib/order-seller-reasons.ts`; backend stores only enum codes. The eight seller-selectable codes are:

| Code | Customer/seller label |
| --- | --- |
| `OUT_OF_STOCK` | Out of stock |
| `PRODUCT_UNAVAILABLE` | Product unavailable |
| `VARIANT_UNAVAILABLE` | Variant unavailable |
| `SHOP_CLOSED` | Shop closed |
| `CANNOT_DELIVER_HERE` | Cannot deliver here |
| `PRICE_OR_LISTING_ERROR` | Price or listing error |
| `TOO_MANY_ORDERS` | Too many orders |
| `OTHER` | The seller could not fulfil this order. |

`SELLER_NO_RESPONSE` is a separate system code, not seller-selectable. The exact customer text is `Seller rejected your order: <label>. No payment was taken.` For `OTHER`, the label already ends with a period: `Seller rejected your order: The seller could not fulfil this order. No payment was taken.`

## Existing `pending_otp` rows

- The legacy value remains in the database and state machine. API responses normalize it to `waiting_for_seller`; seller/customer filters include both values. Existing orders are not stuck behind a customer OTP.
- On startup (and on the next cron tick), legacy waiting rows with no deadline are assigned a fresh 20-minute window from that first scheduler run. This is intentionally not a data migration: the forward SQL only adds nullable columns/enum values. The scheduler processes batches and can resume after restart.
- Legacy COD stock was already decremented at creation; the scheduler/accept path records `stockReservedAt = createdAt` without decrementing again. Legacy Razorpay waiting rows were not reserved by the old flow; rejection/timeout does not add stock that was never removed. If a legacy Razorpay waiting order is accepted, it reserves stock at acceptance if still available.
- Legacy confirmation codes cannot accept an order anymore. An existing code on an out-for-delivery order remains valid for delivery; no code is generated for waiting orders.

## Exact forward migration SQL

Migration: `backend/src/migrations/029_seller_order_response.ts` (`SellerOrderResponse0291700000000029`). The initial migration defines `orders.status` as `varchar`; the conditional block also supports installations where it is a PostgreSQL enum. No existing columns/defaults are altered.

```sql
DO $$
DECLARE status_type regtype;
BEGIN
  SELECT atttypid::regtype INTO status_type
  FROM pg_attribute
  WHERE attrelid = 'orders'::regclass AND attname = 'status' AND NOT attisdropped;
  IF EXISTS (SELECT 1 FROM pg_type WHERE oid = status_type AND typtype = 'e') THEN
    IF NOT EXISTS (SELECT 1 FROM pg_enum WHERE enumtypid = status_type AND enumlabel = 'waiting_for_seller') THEN
      EXECUTE format('ALTER TYPE %s ADD VALUE %L', status_type, 'waiting_for_seller');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_enum WHERE enumtypid = status_type AND enumlabel = 'rejected') THEN
      EXECUTE format('ALTER TYPE %s ADD VALUE %L', status_type, 'rejected');
    END IF;
  END IF;
END $$;

ALTER TABLE "orders"
  ADD COLUMN IF NOT EXISTS "sellerResponseDeadline" timestamptz,
  ADD COLUMN IF NOT EXISTS "sellerReasonCode" varchar(40),
  ADD COLUMN IF NOT EXISTS "stockReservedAt" timestamptz,
  ADD COLUMN IF NOT EXISTS "stockRestoredAt" timestamptz;
```

## Exact rollback SQL

```sql
SELECT 1;
```

Rollback is deliberately a no-op: PostgreSQL enum values cannot safely be dropped without replacing the type, and dropping columns would violate the additive production constraint. Roll back/stop the application first; the nullable columns and enum values can remain harmlessly. TypeORM records the migration revert normally. Do not manually drop or rename anything.

## Files changed

- Backend: `backend/src/core/constants/order-seller-response.ts`, `backend/src/core/entities/order.entity.ts`, `backend/src/migrations/029_seller_order_response.ts`, `backend/src/modules/orders/{orders.service.ts,orders.module.ts,tracking.gateway.ts,workflows/order-state-machine.ts,dto/update-order-status.dto.ts,seller-response.scheduler.ts}` (the existing controller routes are reused unchanged).
- Stock/payment/notifications: `backend/src/modules/cart/cart.service.ts`, `backend/src/modules/payments/{payments.service.ts,payments.audit.spec.ts}`, `backend/src/modules/notifications/{notifications.service.ts,whatsapp.service.ts,sms.service.ts}`, `backend/src/modules/auth/auth.service.ts`, `backend/src/modules/seller/seller.service.ts`.
- Customer UI: checkout, order list/detail/tracking, Buy Now welcome, shared customer status/Delivery Code and tracking progress.
- Seller/staff/admin UI: seller dashboard and orders, staff orders, admin status labels, shared seller response/countdown/sound controls, API hooks and types.
- Tests: `backend/src/modules/orders/{orders.seller-response.spec.ts,orders.service.spec.ts}`, `backend/src/modules/notifications/whatsapp.service.spec.ts`, `backend/test/migrations/029_seller_order_response.spec.ts`, `e2e/tests/seller-order-response.spec.ts`.

## How to test

```bash
cd backend
npm test -- --runInBand --forceExit
npm run build

cd ../frontend
npm run type-check
```

Mocked browser tests (no real provider or production API):

```bash
# Terminal 1
cd frontend
NEXT_PUBLIC_API_URL=/api/v1 npm run dev -- --hostname 0.0.0.0 --port 3100

# Terminal 2
cd e2e
SITE_URL=http://127.0.0.1:3100 npx playwright test --config=playwright.local.config.ts tests/seller-order-response.spec.ts
```

If Chromium is provided outside Playwright's default path, set `CHROMIUM_PATH`; in this sandbox the working command also sets `LD_LIBRARY_PATH=/tmp/al2023/lib`. Tests mock all order/provider calls and do not send WhatsApp/SMS.

## App build / deployment

No new mobile/native app build is needed; `mobile/` is unchanged. The existing web frontend and backend need their normal deployment, and the additive migration must be applied before starting the new backend. No `.env` or Deploy/CI workflow was changed; no workflow was dispatched. WhatsApp is opt-in via the existing `WHATSAPP_ENABLED` environment setting.
