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
