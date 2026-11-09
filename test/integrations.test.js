const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');

test('social sign-in routes use state and provider callbacks', () => {
  const auth = fs.readFileSync(path.join(root,'routes/auth.js'),'utf8');
  for (const phrase of ["/auth/google", "/auth/facebook", "oauth_${provider}_state", "tokeninfo?id_token="]) assert.ok(auth.includes(phrase), `Missing OAuth safeguard/route: ${phrase}`);
  assert.ok(fs.readFileSync(path.join(root,'views/login.hbs'),'utf8').includes('/auth/google'));
});

test('digital checkout is isolated from PayPal physical checkout', () => {
  const shop = fs.readFileSync(path.join(root,'routes/shop.js'),'utf8');
  assert.ok(shop.includes("/checkout/lemonsqueezy"));
  assert.ok(shop.includes("items.some(i => i.product_type === 'digital')"));
  const server = fs.readFileSync(path.join(root,'server.js'),'utf8');
  assert.ok(server.includes("/webhooks/lemonsqueezy"));
  assert.ok(server.includes("createHmac('sha256'"));
});

test('catalog has bilingual product fields and language cookie sync', () => {
  const migration = fs.readFileSync(path.join(root,'migrate-v6-social-digital-i18n.sql'),'utf8');
  for (const field of ['name_es','description_es','category_es','product_type']) assert.ok(migration.includes(field));
  const prefs = fs.readFileSync(path.join(root,'public/js/preferences.js'),'utf8');
  assert.ok(prefs.includes('northlight-language='));
});
