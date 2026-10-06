const r = require('express').Router();
const { STEPS, stageLabel } = require('../config/orders'), { sendMail, esc } = require('../config/mail');
const db = require('../config/db'), { requireAdmin } = require('../middleware/auth');
r.use(requireAdmin);
const clean = b => ({
  name: String(b.name || '').trim().slice(0, 120), description: String(b.description || '').trim().slice(0, 255),
  emoji: String(b.emoji || '📦').trim().slice(0, 8),
  price: Math.round(parseFloat(b.price) * 100), stock: parseInt(b.stock, 10)
});
const bad = p => !p.name || !p.description || !(p.price > 0) || !(p.stock >= 0);

r.get('/', async (req, res, next) => {
  try {
    const [products] = await db.query('SELECT * FROM products ORDER BY id DESC');
    for (const p of products) p.price = (p.price_cents / 100).toFixed(2);
    const [orders] = await db.query('SELECT o.*, u.email FROM orders o JOIN users u ON u.id=o.user_id WHERE o.status="paid" ORDER BY o.id DESC LIMIT 25');
    for (const o of orders) o.opts = STEPS.map(([v, l]) => ({ v, l, sel: v === o.fulfillment }));
    res.render('admin', { title: 'Admin', products, orders, error: req.query.error });
  } catch (e) { next(e); }
});
r.post('/products', async (req, res, next) => {
  try {
    const p = clean(req.body); if (bad(p)) return res.redirect('/admin?error=1');
    await db.query('INSERT INTO products (name,description,price_cents,emoji,stock) VALUES (?,?,?,?,?)', [p.name, p.description, p.price, p.emoji, p.stock]);
    res.redirect('/admin');
  } catch (e) { next(e); }
});
r.post('/products/:id', async (req, res, next) => {
  try {
    const p = clean(req.body); if (bad(p)) return res.redirect('/admin?error=1');
    await db.query('UPDATE products SET name=?,description=?,price_cents=?,emoji=?,stock=? WHERE id=?', [p.name, p.description, p.price, p.emoji, p.stock, +req.params.id]);
    res.redirect('/admin');
  } catch (e) { next(e); }
});
r.post('/orders/:id', async (req, res, next) => {
  try {
    const id = +req.params.id, f = String(req.body.fulfillment);
    if (!STEPS.some(s => s[0] === f)) return res.redirect('/admin?error=1');
    const eta = /^\d{4}-\d{2}-\d{2}$/.test(req.body.eta) ? req.body.eta : null;
    const note = String(req.body.note || '').trim().slice(0, 200);
    const [[o]] = await db.query('SELECT o.fulfillment, u.email, u.name FROM orders o JOIN users u ON u.id=o.user_id WHERE o.id=?', [id]);
    if (!o) return res.redirect('/admin');
    await db.query('UPDATE orders SET fulfillment=?, eta_date=?, note=? WHERE id=?', [f, eta, note, id]);
    if (o.fulfillment !== f) {
      try {
        await sendMail(o.email, `Order #${id}: ${stageLabel(f)}`,
          `<p>Hi ${esc(o.name)}, your order #${id} is now <strong>${stageLabel(f)}</strong>.${note ? '<br>' + esc(note) : ''}</p><p><a href="${process.env.BASE_URL}/orders/${id}">Track your order</a></p>`);
      } catch (e) { console.error('Status email failed:', e.message); }
    }
    res.redirect('/admin');
  } catch (e) { next(e); }
});
module.exports = r;
