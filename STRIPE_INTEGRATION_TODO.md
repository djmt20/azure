# Stripe Checkout (Embedded form) — Integration TODO

## Values to Replace

No placeholder values remain. The existing Checkout Session call already used real values for every `sample_only` parameter, and those were kept:

**Files containing these values:**
- [api/src/functions/checkout.ts](api/src/functions/checkout.ts)

| Field | Current Value | Notes |
|-------|--------------|-------|
| mode | `payment` | Correct for one-time cart purchases. Switch to `subscription` only if you sell recurring products. |
| return_url | `${PUBLIC_APP_URL}/checkout/success?session_id={CHECKOUT_SESSION_ID}` | Reused from the previous hosted `success_url`. It is served by `CheckoutPage`. |
| line_items | Built from the cart (`price_data` per product, plus shipping and tax lines) | Inline prices, so no Price IDs are needed. |

## Configured Parameters

These parameters were configured in Checkout Studio and are already set correctly.

**Files containing these parameters:**
- [api/src/functions/checkout.ts](api/src/functions/checkout.ts)

| Parameter | Value |
|-----------|-------|
| ui_mode | `form` |
| billing_address_collection | `auto` |
| phone_number_collection | `{ enabled: false }` |
| automatic_tax | `{ enabled: false }` |
| submit_type | `auto` |
| integration_identifier | `custom_embedded_web_0001` |
| payment_method_collection | Not sent: only valid when `mode` is `subscription` (Studio value: `always`) |

The client appearance (theme `stripe`, spaced inputs, `#0570de` primary and so on) is in [web/src/pages/CheckoutPage.tsx](web/src/pages/CheckoutPage.tsx).

## Setup

1. **API keys** (https://dashboard.stripe.com/test/apikeys)
   - Server: `STRIPE_SECRET_KEY` in `api/local.settings.json` (local) and in the Function App settings (Azure). It is already referenced by `api/src/services/payments.ts`.
   - Browser: `VITE_STRIPE_PUBLISHABLE_KEY`. Put it in `web/.env.local` for local dev, and set it in the environment of every `vite build` (Static Web App build / CI, `web/Dockerfile` build). Vite inlines it at build time, so it must be present when building. Do **not** prefix the secret key with `VITE_`.
2. **Webhook:** `STRIPE_WEBHOOK_SECRET` is already used by `api/src/functions/stripeWebhook.ts`. For local testing, run `stripe listen --forward-to localhost:7071/api/<your webhook route>`.
3. **`PUBLIC_APP_URL`** must be the public origin of the web app (for example `http://localhost:5173` locally). It builds `return_url`.
4. **API version / SDK:** the server uses `stripe@23.2.0` with API version `2026-11-18.endive` (newer than Dahlia), so no preview header is needed. Stripe.js is loaded from `https://js.stripe.com/dahlia/stripe.js` in `web/index.html`. Never bundle or self-host it.

## Files changed (no new source files)

- `api/src/functions/checkout.ts`: Checkout Session parameters; the response now returns `client_secret` instead of `url`.
- `web/index.html`: loads Stripe.js (Dahlia).
- `web/src/api/types.ts`: `CheckoutSessionResult.url` became `client_secret`.
- `web/src/pages/CheckoutPage.tsx`: mounts the embedded payment form.

## How it works

1. The shopper enters delivery details on `/checkout` and clicks **Continue to secure payment**.
2. `POST /api/checkout` validates the cart, records a local checkout session and creates a Stripe Checkout Session (`ui_mode: 'form'`). It returns `{ client_secret, checkoutSessionId, platformFeeRate }`.
3. The page calls `stripe.initCheckoutFormSdk({ clientSecret, appearance })` and mounts the form into `#checkout-form`. The delivery fields are locked from then on.
4. On the form's `confirm` event, `actions.confirm({ formConfirmEvent })` runs. On success, Stripe redirects to `/checkout/success?session_id=...`.
5. The `checkout.session.completed` webhook (existing `stripeWebhook.ts`) fulfills the order.

## Testing

Use test-mode keys (`pk_test_…` and `sk_test_…`).

| Card | Result |
|------|--------|
| 4242 4242 4242 4242 | Succeeds |
| 4000 0025 0000 3155 | Requires 3D Secure authentication |
| 4000 0000 0000 9995 | Declined (insufficient funds) |

Use any future expiry date, any CVC and any postal code. More cards: https://docs.stripe.com/testing

## Next steps

- Decide what to do about the cancelled-checkout path. The hosted flow used `cancel_url` (`/cart?checkout=cancelled`), which doesn't exist for embedded forms. Shoppers now simply stay on `/checkout`.
- Optional cleanup: `integrationIdentifier()` and the `randomBytes` import in `checkout.ts` are now unused.
- Confirm that fulfillment and order tracking in `stripeWebhook.ts` behave correctly with embedded sessions.
- Switch to live keys and register the production webhook endpoint before launch.

## Resources

- https://support.stripe.com
- https://docs.stripe.com/mcp
