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
