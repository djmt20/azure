# Azure Marketplace

A headless marketplace application deployed on Azure. The project includes a React frontend, an Azure Functions API, a PostgreSQL database, Stripe payments, Azure Blob Storage, and Bicep infrastructure definitions.

## Architecture

- `web/`: React and Vite storefront, in English and French
- `api/`: TypeScript Azure Functions API
- `shared/`: Shared TypeScript types and validation schemas
- `api/migrations/`: Versioned PostgreSQL schema migrations
- `infra/`: Azure Bicep infrastructure
- `docker-compose.yml`: Local PostgreSQL and Azurite services

## Prerequisites

- Node.js 20 or later
- npm
- Docker Desktop
- Azure Functions Core Tools
- PostgreSQL client access for hosted environments

## Local Setup

Install dependencies from the repository root:

```bash
npm install
```

Start PostgreSQL and Azurite:

```bash
docker compose up -d
```

Create `api/local.settings.json` from the local values below. This file is ignored by Git because it can contain secrets.

```json
{
  "IsEncrypted": false,
  "Values": {
    "AzureWebJobsStorage": "UseDevelopmentStorage=true",
    "FUNCTIONS_WORKER_RUNTIME": "node",
    "AZURE_FUNCTIONS_ENVIRONMENT": "Development",
    "NODE_ENV": "development",
    "DATABASE_URL": "postgresql://marketplace:marketplace@localhost:5432/marketplace",
    "STORAGE_CONNECTION_STRING": "UseDevelopmentStorage=true",
    "AUTH_ISSUER": "marketplace-api",
    "AUTH_AUDIENCE": "marketplace",
    "AUTH_JWT_SECRET": "replace-with-a-long-random-local-secret",
    "STRIPE_SECRET_KEY": "",
    "STRIPE_WEBHOOK_SECRET": "",
    "STRIPE_CONNECT_WEBHOOK_SECRET": "",
    "STRIPE_PLATFORM_FEE_RATE": "0.10",
    "PUBLIC_APP_URL": "http://localhost:5174"
  },
  "Host": {
    "CORS": "*"
  }
}
```

Apply the database schema:

```bash
npm run migrate --workspace @marketplace/api
```

Build all workspaces:

```bash
npm run build
```

Run the API:

```bash
  npm run start --workspace @marketplace/api
```

Run the frontend in another terminal:

```bash
npm run dev --workspace web

```

## Languages

The website's text is in `web/src/i18n/en.ts` and `fr.ts`; the build fails if French is missing a phrase. API error messages stay in English and get their French in `web/src/i18n/apiErrors.ts`; when you change one in the API, change it there too (a test checks). The site starts in the browser's language and remembers the reader's choice.

Product names and categories are shown as the seller wrote them. Each product has a short description, shown below the price, and a long one, shown in the product page's Details tab. Both are optional, and both are also translated into Canadian French by an Azure AI model (`api/src/services/translation.ts`) when a seller saves a product. An hourly job translates any that are missing. Until a translation exists, French pages show the original. Set `TRANSLATION_ENDPOINT` to the Azure AI resource's address (`https://<name>.openai.azure.com`) and `TRANSLATION_DEPLOYMENT` to the model's deployment name to turn this on. The API signs in with its own identity, which needs the Cognitive Services OpenAI User role. The current model, GPT-4.1 mini, retires on April 14, 2027; to change models, deploy a new one, update the setting, and read a few translations. Reasoning models may also need the `temperature` setting removed from the code.

Emails go out in the language each person last used on the website, which it saves to their account when they sign in or switch. Their text is in `api/src/services/emailText.ts`.

## Product Variants

A seller can give a product up to 3 variants, such as Size and Colour, each with its own values. Every combination (Small Red, Small Blue…) has its own price and stock, up to 100 per product. Shoppers choose each variant on the product page; a sold-out combination shows **Out of Stock**. A product's `price` and `inventory` hold the lowest price and the total stock, which lists and search use. Variant names and values are shown as the seller wrote them, in both languages.

Variants live in `product_variants`. Cart, checkout and order lines keep the `variant_id`; orders also keep the label, such as "Size: M, Colour: Red", so it never changes after a sale. A removed combination is switched off rather than deleted, so past orders still find it, and it leaves every cart. Payment takes stock from the combination and refunds put it back. The rules are in `api/src/services/variants.ts` and `shared/variants.ts`.

## Currencies

Each seller prices in US or Canadian dollars. It starts as their Stripe account's default currency when they connect Stripe (CAD for a Canadian account, USD for a US one), and they can change it under **Your listings** in their dashboard (`sellers.currency`, `PUT /api/seller/currency`). Buyers see and pay that exact amount, and the US$6 shipping and US$50 free-shipping threshold are CA$6 and CA$50 for a seller in Canadian dollars. Changing currency keeps each price's number, so 20.00 stays 20.00. Orders keep the currency they were paid in.

One Stripe payment charges one currency, so a cart with both is paid in two checkouts, one after the other. The checkout page pays for the first currency in the cart. After Stripe, the shopper is offered the rest, with their delivery address remembered in that browser tab. Sellers are paid from the charge in the currency it settled in, using Stripe's exchange rate, as before.

## Search Engines and AI Tools

Many crawlers do not run JavaScript, so the pages worth finding arrive with their text, title, description, and [structured data](https://schema.org/Product) already in place:

- `/` and `/fr` are written when the website is built (`web/homePages.ts`), as is `robots.txt`. Set `SITE_URL` for that build to the site's public address; it must match the API's `PUBLIC_APP_URL`.
- `/products`, `/products/{slug}`, their `/fr` versions, `/sitemap.xml`, and `/llms.txt` come from the API (`api/src/functions/sitePages.ts`), which fills in the website's empty page, `app.html`. `web/public/staticwebapp.config.json` and `web/nginx.conf` send those addresses there. Set `SITE_TEMPLATE_URL` if the API cannot reach the website at `PUBLIC_APP_URL`.
- Everything else, such as the cart, is served `app.html`, which asks not to be indexed.

A product is offered to search engines once its descriptions have at least 50 characters between them and neither its name nor its store name contains an email address. Others still work, but are marked `noindex` and left out of the sitemap, product list, and `llms.txt`.

Release the API before the website, because the website sends pages to it.

## Stripe Connect Setup

Use a Stripe sandbox and set `STRIPE_SECRET_KEY` to a server-side key with the required permissions. Set `PUBLIC_APP_URL` to the frontend origin and `STRIPE_PLATFORM_FEE_RATE` to the platform's share of each product subtotal (the sample defaults to 10%). An admin can give a seller their own rate from **Sellers** in the dashboard (`sellers.fee_rate`, `PUT /api/manage/sellers/{id}/fee`); empty means the default. Each checkout line keeps its seller's rate at the moment the buyer checks out (`checkout_session_items.fee_rate`), so a change never alters an order already placed. The platform also pays Stripe processing fees; confirm your fee covers them.

Checkout calculates tax with [Stripe Tax](https://docs.stripe.com/tax/set-up) from the buyer's delivery address. The platform is the liable party (`automatic_tax.liability: self`): it keeps the tax collected and must remit it, while each seller receives their products minus the platform fee, plus their own shipping. Shipping is $6 per seller, or free when the items from that seller are over $50; change it in both `api/src/services/payouts.ts` and `web/src/shipping.ts`. Before taking payments:

1. In Stripe Dashboard **Tax > Settings**, set the head office address and a preset product tax code. Automatic tax does not work until Stripe Tax is active.
2. Add a registration for every jurisdiction where the platform must collect. **Stripe collects no tax, and reports no error, where there is no active registration.**
3. If `STRIPE_SECRET_KEY` is a restricted key, allow it to write Customers, Transfers and Refunds as well as Checkout Sessions.

Run the migration after updating. Sellers can create a profile, choose their business country (Canada or the United States, which cannot be changed later), select **Onboard to collect payments**, and add platform-level products once their Stripe account has been created. The storefront lists products from every seller; a cart can mix sellers, and checkout requires every seller's transfer capability to be active.

Payments use [separate charges and transfers](https://docs.stripe.com/connect/separate-charges-and-transfers). The buyer pays the platform once; when Stripe confirms the payment, the webhook saves one order per seller and then transfers each seller's share from that charge, in the currency it settled in. If a transfer fails, the order stays saved with `payout_status = 'pending'`, the webhook returns an error, and Stripe's redelivery pays only the sellers still waiting. Every day at 13:00 UTC, `checkSellerPayouts` tries again for anyone still unpaid, and emails the admins about those it still cannot pay, with the reason. The email repeats daily until they are paid or refunded. Orders from another Stripe account, such as an earlier sandbox, are ignored.

Only an admin can refund an order. Sellers ask for one from **Customer orders** in their dashboard, and nothing moves until an admin approves it there. Admins see waiting requests first, and can also refund without a request. See [Emails](#emails) for who is told. A refund covers one seller's whole order, so the rest of a mixed cart is unaffected. The seller's transfer is reversed first, then the buyer gets back their products, that seller's shipping and the tax on both. The platform gives up its fee and does not get Stripe's processing fee back. If the seller's Stripe balance is too low, nothing is refunded and the admin is asked to try again later. Unshipped orders are cancelled and their items return to stock. An order left at `payment_status = 'refunding'` was interrupted, and **Finish refund** continues it. `refund_failed` means the buyer's bank rejected the refund. Stripe cannot refund that card again: the money returns to the platform's Stripe balance, so pay the buyer another way, then choose **Mark as repaid** as an admin.

Refund from the marketplace, not the Stripe Dashboard: Dashboard refunds do not reverse the seller's transfer or update the order. Orders paid before multi-seller carts are the exception and must be refunded in Stripe.

Configure two Stripe webhook destinations and keep their signing secrets separate:

1. For platform snapshot events, send `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, and `refund.failed` to `/api/stripe/webhook`; set `STRIPE_WEBHOOK_SECRET` to that destination's signing secret. Paid events create orders; the checkout return page does not fulfill orders. Sites that share a Stripe account receive each other's events, so a payment that began on a different `PUBLIC_APP_URL` is accepted and ignored.
2. In Stripe Dashboard, open **Developers > Webhooks > Add destination**, select **Connected accounts**, choose **Show advanced options > Thin**, and select `v2.core.account[requirements].updated` and `v2.core.account[configuration.recipient].capability_status_updated`. Send them to `/api/stripe/connect-webhook` and set `STRIPE_CONNECT_WEBHOOK_SECRET` to that destination's signing secret. The handler retrieves current account status, which sellers can review and address in their dashboard.

For local testing, run separate Stripe CLI listeners and use the signing secret printed by each listener for its corresponding setting:

```bash
stripe listen --events 'checkout.session.completed,checkout.session.async_payment_succeeded,checkout.session.async_payment_failed,refund.failed' --forward-to http://127.0.0.1:7071/api/stripe/webhook
stripe listen --events 'v2.core.account[requirements].updated,v2.core.account[configuration.recipient].capability_status_updated' --forward-to http://127.0.0.1:7071/api/stripe/connect-webhook
```

Forward straight to the API, changing `7071` if yours uses another port. Vite sends `/api` to the live site unless `VITE_API_PROXY_TARGET` is set, so do not forward webhooks through it.

For local development set `VITE_API_PROXY_TARGET=http://localhost:7071` when starting Vite. Existing products without Stripe product IDs remain in the local catalog; newly created listings are also created on the platform Stripe account. Account requirements and transfer readiness are fetched from Stripe, not stored locally.

## Emails

Every admin is emailed when a seller asks for a refund, and the seller is emailed when it is approved or declined. Admins are also emailed about sellers who could not be paid. Buyers are emailed an order confirmation once Stripe tells the API that their payment went through, in the language they use on the site: what they bought from each maker, the items, shipping, tax and total Stripe charged, and the delivery address (`api/src/services/orderEmails.ts`). It is sent once per checkout, even if Stripe repeats the event. Anyone with an account can also ask for a link to reset their password, from **Forgot your password?** on the sign-in page. If an email fails, the problem is logged and the refund is unaffected, so the dashboard is always the full list.

Emails go through Azure Communication Services, using the API's managed identity. `infra/modules/email.bicep` creates the service and an Azure-provided sender address, which has low sending limits. Set its outputs on the function app as `EMAIL_ENDPOINT` and `EMAIL_FROM`. Without both settings, as in local development, no email is sent.

## Password Reset

The sign-in page links to `/forgot-password`, which emails a link to `/reset-password?token=…` (`POST /api/auth/password-reset`). It answers the same whether or not the email has an account. Each link works once, for 60 minutes, and an account gets at most 3 links an hour. Only a SHA-256 hash of each link's code is stored, in `password_resets`. Setting a new password (`POST /api/auth/password-reset/confirm`) uses up every open link for the account and signs the person in. Sessions signed in before the reset keep working until they expire, within an hour. Admin passwords are not reset this way.

## Database Schema

The PostgreSQL schema is managed with Knex migrations in `api/migrations/`. Commit migration files to Git so schema changes can be reviewed and reproduced.

Apply migrations to a database with:

```bash
DATABASE_URL='postgresql://marketplace:marketplace@localhost:5432/postgres?sslmode=disable' \
  npm run migrate --workspace @marketplace/api -- --verbose
```

```
DATABASE_URL='postgresql://USER:PASSWORD@HOST:5432/DATABASE?sslmode=require' \
  npm run migrate --workspace @marketplace/api -- --verbose
```
Do not commit database dumps, live customer data, passwords, or connection strings.

## Testing

Run the API and website tests:

```bash
npm test
```

## Azure Deployment

The `infra/` directory contains Bicep templates for the Azure resources. Store production values in Azure application settings or a secret manager, including:

- `DATABASE_URL`
- `STORAGE_CONNECTION_STRING`
- `AUTH_JWT_SECRET`
- `STRIPE_SECRET_KEY`
- `STRIPE_WEBHOOK_SECRET`
- `STRIPE_CONNECT_WEBHOOK_SECRET`
- `PUBLIC_APP_URL`
- `SITE_TEMPLATE_URL` (optional)
- `EMAIL_ENDPOINT` and `EMAIL_FROM` (optional)
- `TRANSLATION_ENDPOINT` and `TRANSLATION_DEPLOYMENT` (optional)

The Stripe secret and webhook signing secret must remain server-side. Never expose them through the React application or commit them to Git.

### Staging and production

There are two sites, built from the same templates with a different `resourcePrefix`:

- **Staging**: `marketplace-prod-5486`, in `rg-marketplace-prod-5486`, at https://red-sky-08a1aa01e.5.azurestaticapps.net. Its names say "prod" because it was the only site when they were made, and Azure resources cannot be renamed. It uses its own Stripe sandbox and keeps the test data.
- **Production**: `marketplace-live-5486`, in `rg-marketplace-live-5486`, with its own database, Stripe sandbox (until it moves to live mode), email sender and secrets. Its parameters are in `infra/main.live.parameters.json`.

Every release goes to staging first, then to production. The templates set the API's core settings; `EMAIL_ENDPOINT`, `EMAIL_FROM`, `TRANSLATION_ENDPOINT`, `TRANSLATION_DEPLOYMENT`, `STRIPE_CONNECT_WEBHOOK_SECRET` and the Stripe keys are set on each function app afterwards, so redeploying the templates replaces the app settings: set them again after any redeploy. Production's API uses the same translation model as staging, with its own permission on it; `aiAccountName` is left empty when deploying production so the templates do not redeclare that shared model.

Migrations 002 and 006 add an example store and products. Production starts empty: remove them from its database right after its first migration.

## License

This repository does not currently specify a license. Add an appropriate license before distributing it publicly for reuse.
