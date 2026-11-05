const r = require('express').Router();
const db = require('../config/db'), { requireAuth } = require('../middleware/auth');
const { STEPS, stageLabel, addBusinessDays, geocode } = require('../config/orders');
const { PP, ppToken } = require('../config/paypal');
const { sendMail, esc } = require('../config/mail');
const { buildFilter, sortOptions } = require('../config/filters');
const { calculateDiscount } = require('../config/discounts');

const RATE = () => parseFloat(process.env.DOP_PER_USD);
const cartFor = async id => {
  const [items] = await db.query('SELECT p.id,p.name,p.emoji,p.image,p.price_cents,p.stock,c.qty FROM cart_items c JOIN products p ON p.id=c.product_id WHERE c.user_id=?', [id]);
  for (const i of items) { i.short = i.qty > i.stock; i.max = Math.max(1, Math.min(10, i.stock)); }
  const subtotal = items.reduce((s, i) => s + i.price_cents * i.qty, 0);
  const tax = Math.round(subtotal * parseFloat(process.env.ITBIS_RATE || '0.18'));
  const shipping = subtotal ? Math.round(parseFloat(process.env.SHIPPING_DOP || '0') * 100) : 0;
  const [[uc]] = await db.query('SELECT c.* FROM user_coupons uc JOIN coupons c ON c.id=uc.coupon_id WHERE uc.user_id=? AND c.active=1 AND (c.expires_at IS NULL OR c.expires_at>NOW())', [id]);
  let discount = 0;
  if (uc) discount = calculateDiscount(subtotal, uc.discount_type, uc.discount_value);
  const total = Math.max(0, subtotal + tax + shipping - discount);
  return { items, short: items.some(i => i.short), subtotal, tax, shipping, discount, coupon: uc || null, total, usd: Math.round(total / RATE()), rate: RATE() };
};
r.get('/', async (req, res, next) => {
  try {
    const { f, sql, p } = buildFilter(req.query, false);
    const [products] = await db.query('SELECT * FROM products' + sql, p);
    const [cats] = await db.query('SELECT DISTINCT category FROM products WHERE stock>0 ORDER BY category');
    res.render('home', { title: 'Shop', products, f, sortOpts: sortOptions(f.sort, false), cats: cats.map(c => ({ name: c.category, on: c.category === f.cat })) });
  } catch (e) { next(e); }
});
r.get('/img/:id', async (req, res, next) => {
  try {
    if (!/^[a-f0-9]{24}$/.test(req.params.id)) return next();
    const [[img]] = await db.query('SELECT mime,data FROM images WHERE id=?', [req.params.id]);
    if (!img) return next();
    res.set({ 'Content-Type': img.mime, 'Cache-Control': 'public, max-age=31536000, immutable' }).send(img.data);
  } catch (e) { next(e); }
});
r.get('/product/:id', async (req, res, next) => {
  try {
    const [[p]] = await db.query('SELECT * FROM products WHERE id=?', [+req.params.id]);
    if (!p) return next();
    const [gallery] = await db.query('SELECT image_url FROM product_images WHERE product_id=? ORDER BY sort_order,id', [p.id]);
    p.gallery = gallery.length ? gallery.map(x => x.image_url) : (p.image ? [p.image] : []);
    p.mainImage = p.gallery[0] || null;
    p.hasGallery = p.gallery.length > 0;
    res.render('product', { title: p.name, p, qtyOpts: Array.from({ length: Math.min(p.stock, 10) }, (_, i) => i + 1) });
  } catch (e) { next(e); }
});
r.post('/cart/add', requireAuth, async (req, res, next) => {
  try {
    const pid = +req.body.product_id, qty = Math.min(Math.max(parseInt(req.body.qty, 10) || 1, 1), 10);
    const [[p]] = await db.query('SELECT stock FROM products WHERE id=?', [pid]);
    if (!p || p.stock < 1) return res.redirect('/cart');
    const [[c]] = await db.query('SELECT qty FROM cart_items WHERE user_id=? AND product_id=?', [req.user.id, pid]);
    const next_ = Math.min((c ? c.qty : 0) + qty, 10, p.stock);
    await db.query('INSERT INTO cart_items (user_id,product_id,qty) VALUES (?,?,?) ON DUPLICATE KEY UPDATE qty=VALUES(qty)', [req.user.id, pid, next_]);
    res.redirect('/cart');
  } catch (e) { next(e); }
});
r.post('/cart/update', requireAuth, async (req, res, next) => {
  try {
    const pid = +req.body.product_id, qty = parseInt(req.body.qty, 10);
    if (!(qty >= 1)) await db.query('DELETE FROM cart_items WHERE user_id=? AND product_id=?', [req.user.id, pid]);
    else {
      const [[p]] = await db.query('SELECT stock FROM products WHERE id=?', [pid]);
      if (p) await db.query('UPDATE cart_items SET qty=? WHERE user_id=? AND product_id=?', [Math.min(qty, 10, Math.max(p.stock, 1)), req.user.id, pid]);
    }
    res.redirect('/cart');
  } catch (e) { next(e); }
});
r.post('/cart/remove', requireAuth, async (req, res, next) => {
  try { await db.query('DELETE FROM cart_items WHERE user_id=? AND product_id=?', [req.user.id, +req.body.product_id]); res.redirect('/cart'); }
  catch (e) { next(e); }
});
r.get('/cart', requireAuth, async (req, res, next) => {
  try { res.render('cart', { title: 'Your cart', couponMessage: req.query.coupon || '', ...(await cartFor(req.user.id)) }); } catch (e) { next(e); }
});
r.get('/checkout', requireAuth, async (req, res, next) => {
  try {
    const c = await cartFor(req.user.id);
    if (!c.items.length || c.short) return res.redirect('/cart');
    const [[me]] = await db.query('SELECT name,phone,address,city,province FROM users WHERE id=?', [req.user.id]);
    res.render('checkout', { title: 'Checkout', ...c, me, clientId: (process.env.PAYPAL_CLIENT_ID || '').trim() });
  } catch (e) { next(e); }
});

// Redirect flow (no PayPal JS SDK): amounts are always computed on the server from the database.
r.post('/checkout/paypal', requireAuth, async (req, res, next) => {
  try {
    const { items, short, subtotal, tax, shipping, discount, coupon, total, usd, rate } = await cartFor(req.user.id);
    if (!items.length || short) return res.redirect('/cart');
    const f = k => String(req.body[k] || '').trim().slice(0, 200);
    const ship = [f('name'), f('phone'), f('address'), f('city'), f('province')];
    if (ship.some(x => !x)) return res.redirect('/checkout');
    const pp = await fetch(PP + '/v2/checkout/orders', { method: 'POST',
      headers: { Authorization: 'Bearer ' + await ppToken(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ intent: 'CAPTURE',
        purchase_units: [{ amount: { currency_code: 'USD', value: (usd / 100).toFixed(2) } }],
        payment_source: { paypal: { experience_context: { brand_name: 'Northlight', user_action: 'PAY_NOW', shipping_preference: 'NO_SHIPPING',
          return_url: process.env.BASE_URL + '/paypal/return', cancel_url: process.env.BASE_URL + '/cart' } } } }) });
    const order = await pp.json();
    const link = (order.links || []).find(l => l.rel === 'payer-action' || l.rel === 'approve');
    if (!order.id || !link) {
      console.error('PayPal create failed:', JSON.stringify(order));
      return res.status(502).render('message', { title: 'Payment unavailable', msg: 'We could not start the PayPal payment. Please try again.' });
    }
    const [o] = await db.query('INSERT INTO orders (user_id,subtotal_cents,tax_cents,shipping_cents,discount_cents,coupon_id,total_cents,usd_cents,rate,paypal_order_id,ship_name,ship_phone,ship_address,ship_city,ship_province) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      [req.user.id, subtotal, tax, shipping, discount, coupon ? coupon.id : null, total, usd, rate, order.id, ...ship]);
    for (const i of items) await db.query('INSERT INTO order_items (order_id,product_id,name,price_cents,qty) VALUES (?,?,?,?,?)', [o.insertId, i.id, i.name, i.price_cents, i.qty]);
    res.redirect(link.href);
  } catch (e) { next(e); }
});

async function capture(userId, orderID) {
  const [[o]] = await db.query('SELECT * FROM orders WHERE paypal_order_id=? AND user_id=? AND status="pending"', [orderID, userId]);
  if (!o) return false;
  const pp = await fetch(`${PP}/v2/checkout/orders/${encodeURIComponent(o.paypal_order_id)}/capture`, { method: 'POST',
    headers: { Authorization: 'Bearer ' + await ppToken(), 'Content-Type': 'application/json' } });
  const d = await pp.json();
  const cap = d.purchase_units?.[0]?.payments?.captures?.[0];
  const paid = d.status === 'COMPLETED' && cap && cap.amount.currency_code === 'USD' && Math.round(parseFloat(cap.amount.value) * 100) === o.usd_cents;
  await db.query('UPDATE orders SET status=?, capture_id=? WHERE id=?', [paid ? 'paid' : 'failed', cap ? cap.id : null, o.id]);
  if (paid) await db.query('INSERT INTO order_tracking_events (order_id,status,note) VALUES (?,?,?)', [o.id, 'preparing', 'Payment confirmed; order received.']);
  if (paid) {
    const local = /santo domingo|distrito nacional/i.test(o.ship_city + ' ' + o.ship_province);
    const days = parseInt(process.env[local ? 'DELIVERY_DAYS_LOCAL' : 'DELIVERY_DAYS_OTHER'] || (local ? '1' : '2'), 10);
    const eta = addBusinessDays(new Date(), days);
    const geo = await geocode(o.ship_address, o.ship_city, o.ship_province);
    await db.query('UPDATE orders SET paid_at=NOW(), eta_date=?, lat=?, lng=? WHERE id=?',
      [eta, geo ? geo.lat : null, geo ? geo.lng : null, o.id]);
    await db.query('DELETE FROM cart_items WHERE user_id=?', [userId]);
    if (o.coupon_id) { await db.query('INSERT IGNORE INTO coupon_redemptions (coupon_id,user_id,order_id) VALUES (?,?,?)', [o.coupon_id, userId, o.id]); await db.query('UPDATE coupons SET redeemed_count=redeemed_count+1 WHERE id=?', [o.coupon_id]); await db.query('DELETE FROM user_coupons WHERE user_id=?', [userId]); }
    await db.query('UPDATE products p JOIN order_items i ON i.product_id=p.id SET p.stock=GREATEST(p.stock-i.qty,0) WHERE i.order_id=?', [o.id]);
    try {
      const [[u]] = await db.query('SELECT name,email FROM users WHERE id=?', [userId]);
      const [its] = await db.query('SELECT name,qty FROM order_items WHERE order_id=?', [o.id]);
      const dop = (o.total_cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2 });
      await sendMail(u.email, `Order #${o.id} confirmed`,
        `<p>Thanks ${esc(u.name)}, we received your payment.</p><ul>${its.map(i => `<li>${esc(i.name)} × ${i.qty}</li>`).join('')}</ul>` +
        `<p>Total: RD$ ${dop} (charged US$ ${(o.usd_cents / 100).toFixed(2)} via PayPal).</p><p>Estimated delivery: ${eta}</p>` +
        `<p><a href="${process.env.BASE_URL}/orders/${o.id}">Track your order</a></p>`);
    } catch (e) { console.error('Confirmation email failed:', e.message); }
  }
  return !!paid;
}
r.get('/paypal/return', requireAuth, async (req, res, next) => {
  try { res.redirect((await capture(req.user.id, String(req.query.token || ''))) ? '/orders?paid=1' : '/orders'); }
  catch (e) { next(e); }
});
r.get('/orders', requireAuth, async (req, res, next) => {
  try {
    const [orders] = await db.query('SELECT * FROM orders WHERE user_id=? AND status IN ("paid","refunded") ORDER BY id DESC', [req.user.id]);
    for (const o of orders) { [o.items] = await db.query('SELECT name,qty FROM order_items WHERE order_id=?', [o.id]); o.stage = o.status === 'refunded' ? 'Refunded' : stageLabel(o.fulfillment); }
    res.render('orders', { title: 'Your orders', orders, paid: req.query.paid });
  } catch (e) { next(e); }
});
r.get('/orders/:id', requireAuth, async (req, res, next) => {
  try {
    const [[o]] = await db.query('SELECT * FROM orders WHERE id=? AND user_id=? AND status IN ("paid","refunded")', [+req.params.id, req.user.id]);
    if (!o) return next();
    const [items] = await db.query('SELECT name,qty,price_cents FROM order_items WHERE order_id=?', [o.id]);
    const [trackingEvents] = await db.query('SELECT status,note,created_at FROM order_tracking_events WHERE order_id=? ORDER BY created_at DESC', [o.id]);
    const at = STEPS.findIndex(s => s[0] === o.fulfillment);
    const steps = STEPS.map(([k, label], i) => ({ label, state: i < at ? 'done' : i === at ? 'current' : '' }));
    const lat = o.lat !== null ? +o.lat : null, lng = o.lng !== null ? +o.lng : null;
    const mapUrl = lat !== null ? `https://www.openstreetmap.org/export/embed.html?bbox=${lng - 0.012},${lat - 0.007},${lng + 0.012},${lat + 0.007}&layer=mapnik&marker=${lat}%2C${lng}` : null;
    res.render('order', { title: 'Order #' + o.id, o, items, steps, mapUrl, trackingEvents });
  } catch (e) { next(e); }
});

// Customer wishlist
r.get('/wishlist', requireAuth, async (req, res, next) => {
  try {
    const [products] = await db.query('SELECT p.* FROM wishlist w JOIN products p ON p.id=w.product_id WHERE w.user_id=? ORDER BY w.created_at DESC', [req.user.id]);
    res.render('wishlist', { title: 'Wishlist', products });
  } catch (e) { next(e); }
});
r.post('/wishlist/:id', requireAuth, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return res.redirect('/');
    await db.query('INSERT IGNORE INTO wishlist (user_id,product_id) VALUES (?,?)', [req.user.id, id]);
    res.redirect('/wishlist');
  } catch (e) { next(e); }
});
r.post('/wishlist/:id/remove', requireAuth, async (req, res, next) => {
  try { await db.query('DELETE FROM wishlist WHERE user_id=? AND product_id=?', [req.user.id, Number(req.params.id)]); res.redirect('/wishlist'); }
  catch (e) { next(e); }
});
// Coupon application is validated server-side; the cart price is never trusted from the browser.
r.post('/coupon/apply', requireAuth, async (req, res, next) => {
  try {
    const code = String(req.body.code || '').trim().toUpperCase().slice(0, 40);
    const [[c]] = await db.query('SELECT * FROM coupons WHERE code=? AND active=1 AND (expires_at IS NULL OR expires_at>NOW()) AND (usage_limit IS NULL OR redeemed_count<usage_limit)', [code]);
    if (!c) return res.redirect('/cart?coupon=invalid');
    const [[used]] = await db.query('SELECT id FROM coupon_redemptions WHERE coupon_id=? AND user_id=? LIMIT 1', [c.id, req.user.id]);
    if (used) return res.redirect('/cart?coupon=used');
    await db.query('INSERT INTO user_coupons (user_id,coupon_id) VALUES (?,?) ON DUPLICATE KEY UPDATE coupon_id=VALUES(coupon_id)', [req.user.id, c.id]);
    res.redirect('/cart?coupon=applied');
  } catch (e) { next(e); }
});
r.post('/coupon/remove', requireAuth, async (req, res, next) => {
  try { await db.query('DELETE FROM user_coupons WHERE user_id=?', [req.user.id]); res.redirect('/cart'); } catch (e) { next(e); }
});
module.exports = r;
