# Northlight shop
Node.js · Express · Handlebars · MySQL · JWT (httpOnly cookie) · email verification · PayPal Checkout

## Setup
1. `npm install`
2. `mysql -u root -p < schema.sql`
3. `cp .env.example .env` — fill in JWT_SECRET (`node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`), DB, SMTP and PayPal sandbox keys (developer.paypal.com → Apps & Credentials).
4. `npm start` → http://localhost:3000

## Dominican pesos (DOP)
Prices are stored and shown in DOP, with 18% ITBIS and a flat shipping fee (`SHIPPING_DOP`). PayPal does not settle standard accounts in DOP, so the cart converts the DOP total to USD using `DOP_PER_USD` and PayPal charges that USD amount. The rate used is saved on each order. Keep `DOP_PER_USD` current and consider adding a small margin for PayPal's conversion spread.

## Admin
Register, verify, then run `UPDATE users SET is_admin=1 WHERE email='you@example.com';` and log in again. An Admin link appears in the nav (products and paid orders).

## Security in place
bcrypt (cost 12) · JWT in httpOnly/SameSite cookie, 2h expiry, HS256 pinned · hashed single-use verification tokens (24h) · login blocked until verified · rate limiting on auth · CSRF tokens on every POST · Helmet + CSP · parameterised SQL · server-side price calculation and PayPal capture amount check · generic responses to prevent account enumeration.
Before production: serve over HTTPS, set NODE_ENV=production, and add PayPal webhooks if you need refund/dispute handling.


## Added features (v4)

This project version includes customer wishlists, coupon codes, a basic admin sales/stock analytics panel, and order tracking event history.

### Database migration

For an existing installation, take a database backup and run `migrate-v4-features.sql` once against the `northlight` database. The migration creates wishlist/coupon/tracking tables and adds `discount_cents` and `coupon_id` to `orders`. For a new database, `schema.sql` includes these additions.

### Coupons

Admins create percentage coupons or fixed RD$ discounts from the Admin page. Fixed values are stored as DOP centavos. Customers apply the code in the cart; the server recalculates the discount from database prices. Coupon redemption is recorded when payment is confirmed.

### Testing

Run `npm test` for the unit tests. These tests do not replace live MySQL/PayPal Sandbox integration tests. Test a coupon with a disposable account and sandbox order before deploying.

## Product photo gallery (up to 4 images)

The admin product form accepts up to four JPEG, PNG, or WebP photos per product (maximum 2 MB each). On the product detail page, customers can select thumbnails to view the images. Uploading photos while editing replaces the current gallery; leaving the file picker empty preserves it.

For an existing hosted database, run `migrate-v5-product-gallery.sql` once before deploying this version. The migration creates `product_images` and copies existing primary product images into the gallery. New database installs create the gallery table through `schema.sql` / `schema-hosted.sql`.

## Admin workspace update

The admin page is now organized into collapsible sections for overview, product catalog, categories, coupons, and order fulfillment. Product create/edit forms accept up to four simultaneous JPG/PNG/WebP uploads (2 MB each), show local previews and a selected-file count, and preserve existing photos when an edit is submitted without new files. Existing categories are selectable; a new category can be entered in the adjacent field.

On Windows, select multiple photos in the file picker with Ctrl-click or Shift-click. The browser file input must show all selected filenames before submitting.


## Social login, digital payments, and bilingual catalog (migration v6)

1. Back up the database, then apply `migrate-v6-social-digital-i18n.sql` once to the same MySQL/TiDB database used by the app.
2. Configure Google OAuth credentials with callback `https://YOUR_DOMAIN/auth/google/callback` and set `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`.
3. Configure a Facebook Login app with callback `https://YOUR_DOMAIN/auth/facebook/callback` and set `FACEBOOK_APP_ID` / `FACEBOOK_APP_SECRET`. Facebook must grant the `email` permission.
4. Configure Lemon Squeezy API key, Store ID, and webhook signing secret. Set the webhook URL to `https://YOUR_DOMAIN/webhooks/lemonsqueezy` and subscribe to `order_created`.
5. In the admin product editor, select **Digital product**, set its numeric Lemon Squeezy variant ID, and provide an HTTPS download URL. Configure that Lemon Squeezy variant price to match the site's USD amount shown for the digital checkout (the order webhook validates the provider subtotal against the saved USD amount). Use a private object-storage URL with an expiry/signature where possible; do not use a public link for paid files.
6. Physical products continue to use PayPal. Digital products use Lemon Squeezy. A cart must contain one digital item only for Lemon Squeezy checkout; physical and digital products must be checked out separately. This avoids unsupported mixed-provider carts.
7. Add Spanish product names, descriptions, and categories in the Spanish fields. The storefront selects these fields when the language cookie is `es`; existing English data is retained as the fallback when a Spanish translation has not been entered.

Lemon Squeezy is not used for physical goods. Refunds for Lemon Squeezy purchases must currently be handled in the Lemon Squeezy dashboard; the existing admin refund action remains PayPal-only.

The webhook verifies the `X-Signature` HMAC over the raw body and only marks an order paid after matching the configured variant and the provider's USD subtotal. Test with a Lemon Squeezy test-mode store and webhook before enabling live payments. Do not mark orders paid from the browser redirect.

### Required environment variables

See `.env.example` for Google, Facebook, and Lemon Squeezy variables. Never commit `.env`, API keys, OAuth secrets, or webhook signing secrets.

## Admin analytics and Excel reports

The Admin overview supports a custom date range (default: the last 30 days) and shows paid revenue, paid order count, average order value, purchasing and returning customers, daily sales, best-selling products, category sales, payment-provider totals, and low-stock count. Refunded orders are excluded from paid revenue.

The Reports & Excel tools section exports real `.xlsx` workbooks for daily sales, orders, customers, products, and inventory. The product import template can be downloaded from the same section. Product imports accept `.xlsx` files up to 2 MB and 500 rows. Required columns are `name`, `description`, `price`, and `stock`; optional columns include category, emoji, Spanish translations, product type, and digital-product fields. Imports are validated and previewed first; only valid rows are inserted after the admin explicitly confirms. Existing products are not overwritten. Digital product rows require a numeric Lemon Squeezy variant ID and an HTTPS download URL.

No extra npm package is required for workbook creation or parsing. The XLSX reader limits compressed file size, expanded size, entry count, and row count; exports use inline text cells to avoid spreadsheet formula injection.

## Dominican Republic payment gateway evaluation

dLocal Go currently lists the Dominican Republic among supported merchant countries and offers an API-integrated hosted checkout. A merchant account must still be approved and its onboarding completed. Obtain sandbox API credentials from the dLocal Go dashboard, then test payment creation, notifications/webhooks, refunds, and settlement before enabling production. Do not add the account's API key or secret to source control. The current Northlight Shop checkout remains PayPal-based for physical products; dLocal Go is not yet wired into the payment flow and must not be presented as active until the integration and webhook verification are completed.


**Digital payment provider note (November 2026):** The existing Lemon Squeezy integration is only appropriate for a merchant with an already-active store. Lemon Squeezy stopped accepting new store registrations on November 16, 2026 and announced that payment processing ends March 31, 2027. Do not base a new digital-product launch on a new Lemon Squeezy account. Evaluate dLocal Go or another provider for new payment processing.
