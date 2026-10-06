const r = require('express').Router();
const db = require('../config/db'), { requireAuth } = require('../middleware/auth');
const { STEPS, stageLabel, addBusinessDays, geocode } = require('../config/orders');
const PP = process.env.PAYPAL_ENV === 'live' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com';

const RATE = () => parseFloat(process.env.DOP_PER_USD);
const cartFor = async id => {
  const [items] = await db.query('SELECT p.id,p.name,p.emoji,p.price_cents,c.qty FROM cart_items c JOIN products p ON p.id=c.product_id WHERE c.user_id=?', [id]);
  const subtotal = items.reduce((s, i) => s + i.price_cents * i.qty, 0);
  const tax = Math.round(subtotal * parseFloat(process.env.ITBIS_RATE || '0.18'));
  const shipping = subtotal ? Math.round(parseFloat(process.env.SHIPPING_DOP || '0') * 100) : 0;
  const total = subtotal + tax + shipping;
  return { items, subtotal, tax, shipping, total, usd: Math.round(total / RATE()), rate: RATE() };
};
async function ppToken() {
  const res = await fetch(PP + '/v1/oauth2/token', { method: 'POST',
    headers: { Authorization: 'Basic ' + Buffer.from(process.env.PAYPAL_CLIENT_ID + ':' + process.env.PAYPAL_SECRET).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials' });
  return (await res.json()).access_token;
}

r.get('/', async (req, res, next) => {
  try { const [products] = await db.query('SELECT * FROM products WHERE stock>0'); res.render('home', { title: 'Shop', products }); }
  catch (e) { next(e); }
});
r.get('/product/:id', async (req, res, next) => {
  try {
    const [[p]] = await db.query('SELECT * FROM products WHERE id=?', [+req.params.id]);
    if (!p) return next();
    res.render('product', { title: p.name, p });
  } catch (e) { next(e); }
});
r.post('/cart/add', requireAuth, async (req, res, next) => {
  try {
    await db.query('INSERT INTO cart_items (user_id,product_id,qty) SELECT ?,id,1 FROM products WHERE id=? ON DUPLICATE KEY UPDATE qty=LEAST(qty+1,10)', [req.user.id, +req.body.product_id]);
    res.redirect('/cart');
  } catch (e) { next(e); }
});
r.post('/cart/remove', requireAuth, async (req, res, next) => {
  try { await db.query('DELETE FROM cart_items WHERE user_id=? AND product_id=?', [req.user.id, +req.body.product_id]); res.redirect('/cart'); }
  catch (e) { next(e); }
});
r.get('/cart', requireAuth, async (req, res, next) => {
  try { res.render('cart', { title: 'Your cart', ...(await cartFor(req.user.id)) }); } catch (e) { next(e); }
});
r.get('/checkout', requireAuth, async (req, res, next) => {
  try {
    const c = await cartFor(req.user.id);
    if (!c.items.length) return res.redirect('/cart');
    const [[me]] = await db.query('SELECT name,phone,address,city,province FROM users WHERE id=?', [req.user.id]);
    res.render('checkout', { title: 'Checkout', ...c, me, clientId: (process.env.PAYPAL_CLIENT_ID || '').trim() });
  } catch (e) { next(e); }
});

// Amounts are always computed on the server from the database, never from the browser.
r.post('/api/paypal/create', requireAuth, async (req, res) => {
  try {
    const { items, subtotal, tax, shipping, total, usd, rate } = await cartFor(req.user.id);
    if (!items.length) return res.status(400).json({ error: 'Cart is empty' });
    const f = k => String(req.body[k] || '').trim().slice(0, 200);
    const ship = [f('name'), f('phone'), f('address'), f('city'), f('province')];
    if (ship.some(x => !x)) return res.status(400).json({ error: 'Delivery address is required' });
    const token = await ppToken();
    const pp = await fetch(PP + '/v2/checkout/orders', { method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ intent: 'CAPTURE', purchase_units: [{ amount: { currency_code: 'USD', value: (usd / 100).toFixed(2) } }] }) });
    const order = await pp.json();
    if (!order.id) return res.status(502).json({ error: 'PayPal error' });
    const [o] = await db.query('INSERT INTO orders (user_id,subtotal_cents,tax_cents,shipping_cents,total_cents,usd_cents,rate,paypal_order_id,ship_name,ship_phone,ship_address,ship_city,ship_province) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)', [req.user.id, subtotal, tax, shipping, total, usd, rate, order.id, ...ship]);
    for (const i of items) await db.query('INSERT INTO order_items (order_id,product_id,name,price_cents,qty) VALUES (?,?,?,?,?)', [o.insertId, i.id, i.name, i.price_cents, i.qty]);
    res.json({ id: order.id });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Server error' }); }
});
r.post('/api/paypal/capture', requireAuth, async (req, res) => {
  try {
    const [[o]] = await db.query('SELECT * FROM orders WHERE paypal_order_id=? AND user_id=? AND status="pending"', [String(req.body.orderID), req.user.id]);
    if (!o) return res.status(404).json({ ok: false });
    const pp = await fetch(`${PP}/v2/checkout/orders/${o.paypal_order_id}/capture`, { method: 'POST',
      headers: { Authorization: 'Bearer ' + await ppToken(), 'Content-Type': 'application/json' } });
    const d = await pp.json();
    const cap = d.purchase_units?.[0]?.payments?.captures?.[0];
    const paid = d.status === 'COMPLETED' && cap && cap.amount.currency_code === 'USD' && Math.round(parseFloat(cap.amount.value) * 100) === o.usd_cents;
    await db.query('UPDATE orders SET status=? WHERE id=?', [paid ? 'paid' : 'failed', o.id]);
    if (paid) {
      const local = /santo domingo|distrito nacional/i.test(o.ship_city + ' ' + o.ship_province);
      const days = parseInt(process.env[local ? 'DELIVERY_DAYS_LOCAL' : 'DELIVERY_DAYS_OTHER'] || (local ? '1' : '2'), 10);
      const geo = await geocode(o.ship_address, o.ship_city, o.ship_province);
      await db.query('UPDATE orders SET paid_at=NOW(), eta_date=?, lat=?, lng=? WHERE id=?',
        [addBusinessDays(new Date(), days), geo ? geo.lat : null, geo ? geo.lng : null, o.id]);
    }
    if (paid) {
      await db.query('DELETE FROM cart_items WHERE user_id=?', [req.user.id]);
      await db.query('UPDATE products p JOIN order_items i ON i.product_id=p.id SET p.stock=GREATEST(p.stock-i.qty,0) WHERE i.order_id=?', [o.id]);
    }
    res.json({ ok: !!paid });
  } catch (e) { console.error(e); res.status(500).json({ ok: false }); }
});
r.get('/orders', requireAuth, async (req, res, next) => {
  try {
    const [orders] = await db.query('SELECT * FROM orders WHERE user_id=? AND status="paid" ORDER BY id DESC', [req.user.id]);
    for (const o of orders) { [o.items] = await db.query('SELECT name,qty FROM order_items WHERE order_id=?', [o.id]); o.stage = stageLabel(o.fulfillment); }
    res.render('orders', { title: 'Your orders', orders, paid: req.query.paid });
  } catch (e) { next(e); }
});
r.get('/orders/:id', requireAuth, async (req, res, next) => {
  try {
    const [[o]] = await db.query('SELECT * FROM orders WHERE id=? AND user_id=? AND status="paid"', [+req.params.id, req.user.id]);
    if (!o) return next();
    const [items] = await db.query('SELECT name,qty,price_cents FROM order_items WHERE order_id=?', [o.id]);
    const at = STEPS.findIndex(s => s[0] === o.fulfillment);
    const steps = STEPS.map(([k, label], i) => ({ label, state: i < at ? 'done' : i === at ? 'current' : '' }));
    const lat = o.lat !== null ? +o.lat : null, lng = o.lng !== null ? +o.lng : null;
    const mapUrl = lat !== null ? `https://www.openstreetmap.org/export/embed.html?bbox=${lng - 0.012},${lat - 0.007},${lng + 0.012},${lat + 0.007}&layer=mapnik&marker=${lat}%2C${lng}` : null;
    res.render('order', { title: 'Order #' + o.id, o, items, steps, mapUrl });
  } catch (e) { next(e); }
});
module.exports = r;
