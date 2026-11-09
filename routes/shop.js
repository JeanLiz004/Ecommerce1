const r = require('express').Router();
const db = require('../config/db'), { requireAuth } = require('../middleware/auth');
const { STEPS, stageLabel, addBusinessDays, geocode } = require('../config/orders');
const { PP, ppToken } = require('../config/paypal');
const { sendMail, esc } = require('../config/mail');
const { buildFilter, sortOptions } = require('../config/filters');
const { calculateDiscount } = require('../config/discounts');

const localize = (row, req) => {
  if (req.cookies && req.cookies['northlight-language'] === 'es') {
    if (row.name_es) row.name = row.name_es;
    if (row.description_es) row.description = row.description_es;
    if (row.category_es) row.category = row.category_es;
  }
  return row;
};
const RATE = () => parseFloat(process.env.DOP_PER_USD);
const cartFor = async (id, req) => {
  const [items] = await db.query('SELECT p.id,p.name,p.name AS name_en,p.name_es,p.emoji,p.image,p.price_cents,p.stock,p.product_type,p.lemonsqueezy_variant_id,c.qty FROM cart_items c JOIN products p ON p.id=c.product_id WHERE c.user_id=?', [id]);
  for (const i of items) { localize(i, req || { cookies: {} }); i.short = i.qty > i.stock; i.max = Math.max(1, Math.min(10, i.stock)); }
  const subtotal = items.reduce((s, i) => s + i.price_cents * i.qty, 0);
  const tax = Math.round(subtotal * parseFloat(process.env.ITBIS_RATE || '0.18'));
  const hasPhysical = items.some(i => i.product_type !== 'digital');
  const shipping = subtotal && hasPhysical ? Math.round(parseFloat(process.env.SHIPPING_DOP || '0') * 100) : 0;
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
    products.forEach(x => localize(x, req));
    const [cats] = await db.query('SELECT DISTINCT category,category_es FROM products WHERE stock>0 ORDER BY category');
    res.render('home', { title: 'Shop', products, f, sortOpts: sortOptions(f.sort, false), cats: cats.map(c => ({ value: c.category, name: req.cookies['northlight-language']==='es' && c.category_es ? c.category_es : c.category, on: c.category === f.cat })) });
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
    localize(p, req);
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
  try {
    const cart = await cartFor(req.user.id, req);
    const digitalItems = cart.items.filter(i => i.product_type === 'digital');
    const physicalItems = cart.items.filter(i => i.product_type !== 'digital');
    res.render('cart', { title: 'Your cart', couponMessage: req.query.coupon || '', ...cart,
      hasDigital: digitalItems.length > 0, hasPhysical: physicalItems.length > 0,
      digitalCheckoutReady: digitalItems.length === 1 && !physicalItems.length && !!digitalItems[0].lemonsqueezy_variant_id,
      paymentSplit: req.query.payment === 'split' });
  } catch (e) { next(e); }
});
r.get('/checkout', requireAuth, async (req, res, next) => {
  try {
    const c = await cartFor(req.user.id, req);
    if (!c.items.length || c.short || c.items.some(i => i.product_type === 'digital')) return res.redirect('/cart?payment=split');
    const [[me]] = await db.query('SELECT name,phone,address,city,province FROM users WHERE id=?', [req.user.id]);
    res.render('checkout', { title: 'Checkout', ...c, me, clientId: (process.env.PAYPAL_CLIENT_ID || '').trim() });
  } catch (e) { next(e); }
});

// Redirect flow (no PayPal JS SDK): amounts are always computed on the server from the database.
r.post('/checkout/paypal', requireAuth, async (req, res, next) => {
  try {
    const { items, short, subtotal, tax, shipping, discount, coupon, total, usd, rate } = await cartFor(req.user.id, req);
    if (!items.length || short || items.some(i => i.product_type === 'digital')) return res.redirect('/cart?payment=split');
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
    for (const i of items) await db.query('INSERT INTO order_items (order_id,product_id,name,name_es,price_cents,qty) VALUES (?,?,?,?,?,?)', [o.insertId, i.id, i.name_en || i.name, i.name_es || null, i.price_cents, i.qty]);
    res.redirect(link.href);
  } catch (e) { next(e); }
});


// Lemon Squeezy is used only for digital products. One digital SKU per hosted checkout
// keeps the provider's variant pricing and our order snapshot unambiguous.
r.post('/checkout/lemonsqueezy', requireAuth, async (req,res,next) => {
  try {
    const { items, short, subtotal, tax, discount, coupon, total, usd, rate } = await cartFor(req.user.id, req);
    if (!items.length || short || items.length !== 1 || items[0].product_type !== 'digital' || !items[0].lemonsqueezy_variant_id)
      return res.redirect('/cart?payment=split');
    const product = items[0];
    if (!process.env.LEMONSQUEEZY_API_KEY || !process.env.LEMONSQUEEZY_STORE_ID)
      return res.status(503).render('message',{title:'Digital payment unavailable',msg:'Lemon Squeezy is not configured yet.'});
    const [created] = await db.query(`INSERT INTO orders
      (user_id,subtotal_cents,tax_cents,shipping_cents,discount_cents,coupon_id,total_cents,usd_cents,rate,payment_provider,status)
      VALUES (?,?,?,?,?,?,?,?,?,'lemonsqueezy','pending')`,
      [req.user.id,subtotal,tax,0,discount,coupon?coupon.id:null,total,usd,rate]);
    await db.query('INSERT INTO order_items (order_id,product_id,name,name_es,price_cents,qty) VALUES (?,?,?,?,?,?)',
      [created.insertId,product.id,product.name_en || product.name,product.name_es || null,product.price_cents,product.qty]);
    const response = await fetch('https://api.lemonsqueezy.com/v1/checkouts',{
      method:'POST',
      headers:{Authorization:`Bearer ${process.env.LEMONSQUEEZY_API_KEY}`,'Content-Type':'application/vnd.api+json',Accept:'application/vnd.api+json'},
      body:JSON.stringify({data:{type:'checkouts',attributes:{
        checkout_data:{email:(await db.query('SELECT email FROM users WHERE id=?',[req.user.id]))[0][0].email,custom:{order_id:String(created.insertId),user_id:String(req.user.id)}},
        product_options:{redirect_url:`${process.env.BASE_URL}/orders?payment=pending`}
      },relationships:{store:{data:{type:'stores',id:String(process.env.LEMONSQUEEZY_STORE_ID)}},
        variant:{data:{type:'variants',id:String(product.lemonsqueezy_variant_id)}}}}})
    });
    const payload=await response.json();
    const url=payload?.data?.attributes?.url;
    if(!response.ok || !url) { console.error('Lemon Squeezy checkout failed:',payload); await db.query('UPDATE orders SET status="failed" WHERE id=?',[created.insertId]); return res.status(502).render('message',{title:'Digital payment unavailable',msg:'We could not start checkout. Please try again.'}); }
    res.redirect(url);
  } catch(e){ next(e); }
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
      const [its] = await db.query('SELECT product_id,name,name_es,qty FROM order_items WHERE order_id=?', [o.id]);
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

r.get('/orders/:id/download/:productId', requireAuth, async (req,res,next) => {
  try {
    const [[row]] = await db.query(`SELECT p.digital_file_url FROM orders o
      JOIN order_items i ON i.order_id=o.id JOIN products p ON p.id=i.product_id
      WHERE o.id=? AND o.user_id=? AND o.status='paid' AND o.payment_provider='lemonsqueezy'
      AND p.id=? AND p.product_type='digital'`,[+req.params.id,req.user.id,+req.params.productId]);
    if(!row || !row.digital_file_url) return res.status(404).render('message',{title:'Download unavailable',msg:'This download is not available for this order.'});
    const target=new URL(row.digital_file_url);
    if(!['https:'].includes(target.protocol)) return res.status(400).end();
    res.redirect(target.toString());
  } catch(e){ next(e); }
});
r.get('/orders', requireAuth, async (req, res, next) => {
  try {
    const [orders] = await db.query('SELECT * FROM orders WHERE user_id=? AND status IN ("paid","refunded") ORDER BY id DESC', [req.user.id]);
    for (const o of orders) { [o.items] = await db.query('SELECT product_id,name,name_es,qty FROM order_items WHERE order_id=?', [o.id]); o.items.forEach(i => { if (req.cookies['northlight-language']==='es' && i.name_es) i.name=i.name_es; }); o.stage = o.status === 'refunded' ? 'Refunded' : stageLabel(o.fulfillment); }
    res.render('orders', { title: 'Your orders', orders, paid: req.query.paid });
  } catch (e) { next(e); }
});
r.get('/orders/:id', requireAuth, async (req, res, next) => {
  try {
    const [[o]] = await db.query('SELECT * FROM orders WHERE id=? AND user_id=? AND status IN ("paid","refunded")', [+req.params.id, req.user.id]);
    if (!o) return next();
    const [items] = await db.query(`SELECT i.product_id,i.name,i.name_es,i.qty,i.price_cents,p.product_type
      FROM order_items i LEFT JOIN products p ON p.id=i.product_id WHERE i.order_id=?`, [o.id]);
    for (const item of items) {
      if (req.cookies['northlight-language']==='es' && item.name_es) item.name=item.name_es;
      if (o.payment_provider==='lemonsqueezy' && item.product_type==='digital') item.downloadUrl=`/orders/${o.id}/download/${item.product_id}`;
    }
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
    products.forEach(x => localize(x, req));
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
