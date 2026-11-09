require('dotenv').config();
const express = require('express'), helmet = require('helmet'), cookieParser = require('cookie-parser');
const { engine } = require('express-handlebars'), path = require('path'), crypto = require('crypto');
const { attachUser } = require('./middleware/auth');
const prod = process.env.NODE_ENV === 'production';
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) throw new Error('JWT_SECRET must be 32+ chars');

const app = express();
app.engine('hbs', engine({ extname: '.hbs', helpers: {
  money: c => 'RD$ ' + (c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
  line: (c, q) => 'RD$ ' + (c * q / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
  day: d => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' }),
  eq: (a, b) => a === b, enc: s => encodeURIComponent(s),
  usd: c => 'US$ ' + (c / 100).toFixed(2), rate: n => Number(n).toFixed(2),
  date: d => new Date(d).toLocaleDateString('en-US', { dateStyle: 'medium' })
}}));
app.set('view engine', 'hbs'); app.set('views', path.join(__dirname, 'views'));
app.disable('x-powered-by'); if (prod) app.set('trust proxy', 1);

app.use(helmet({ referrerPolicy: { policy: 'strict-origin-when-cross-origin' }, crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' }, contentSecurityPolicy: { directives: {
  defaultSrc: ["'self'"], scriptSrc: ["'self'", 'https://*.paypal.com'],
  frameSrc: ['https://*.paypal.com', 'https://www.openstreetmap.org'], connectSrc: ["'self'", 'https://*.paypal.com'],
  styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'], fontSrc: ['https://fonts.gstatic.com'],
  imgSrc: ["'self'", 'data:', 'https://*.paypalobjects.com'], formAction: ["'self'", 'https://*.paypal.com']
}}}));

// Lemon Squeezy webhooks require the exact raw request bytes for signature verification.
app.post('/webhooks/lemonsqueezy', express.raw({ type: 'application/json', limit: '100kb' }), async (req,res) => {
  try {
    const secret = process.env.LEMONSQUEEZY_WEBHOOK_SECRET || '';
    const signature = String(req.get('X-Signature') || '');
    if (!secret || !Buffer.isBuffer(req.body) || !signature) return res.sendStatus(400);
    const expected = crypto.createHmac('sha256', secret).update(req.body).digest('hex');
    const a=Buffer.from(signature,'hex'), b=Buffer.from(expected,'hex');
    if (a.length !== b.length || !crypto.timingSafeEqual(a,b)) return res.sendStatus(401);
    const event=JSON.parse(req.body.toString('utf8'));
    if (event?.meta?.event_name !== 'order_created') return res.sendStatus(200);
    const attrs=event.data?.attributes || {};
    if (String(attrs.status || '').toLowerCase() !== 'paid') return res.sendStatus(200);
    const orderId=Number(event.meta?.custom_data?.order_id);
    if (!Number.isSafeInteger(orderId) || orderId < 1) return res.sendStatus(400);
    const db=require('./config/db');
    const [[order]]=await db.query(`SELECT o.*, p.lemonsqueezy_variant_id, p.id AS product_id
      FROM orders o JOIN order_items i ON i.order_id=o.id JOIN products p ON p.id=i.product_id
      WHERE o.id=? AND o.payment_provider='lemonsqueezy'`,[orderId]);
    if (!order) return res.sendStatus(404);
    const variant=String(attrs.first_order_item?.variant_id || attrs.first_order_item?.variant?.id || '');
    const total=Number(attrs.subtotal ?? attrs.total);
    const currency=String(attrs.currency || '').toUpperCase();
    if (variant !== String(order.lemonsqueezy_variant_id) || currency !== 'USD' || total !== Number(order.usd_cents)) return res.sendStatus(400);
    const [updated]=await db.query(`UPDATE orders SET status='paid', fulfillment='delivered', lemonsqueezy_order_id=?, paid_at=NOW()
      WHERE id=? AND status='pending'`,[String(event.data.id),orderId]);
    if (updated.affectedRows) {
      await db.query('UPDATE products p JOIN order_items i ON i.product_id=p.id SET p.stock=GREATEST(p.stock-i.qty,0) WHERE i.order_id=?',[orderId]);
      if (order.coupon_id) {
        await db.query('INSERT IGNORE INTO coupon_redemptions (coupon_id,user_id,order_id) VALUES (?,?,?)',[order.coupon_id,order.user_id,orderId]);
        await db.query('UPDATE coupons SET redeemed_count=redeemed_count+1 WHERE id=?',[order.coupon_id]);
        await db.query('DELETE FROM user_coupons WHERE user_id=?',[order.user_id]);
      }
      await db.query('INSERT INTO order_tracking_events (order_id,status,note) VALUES (?,?,?)',[orderId,'delivered','Digital payment confirmed.']);
      await db.query('DELETE FROM cart_items WHERE user_id=? AND product_id=?',[order.user_id,order.product_id]);
    }
    return res.sendStatus(200);
  } catch (e) { console.error('Lemon Squeezy webhook failed:',e.message); return res.sendStatus(500); }
});

app.use(express.static(path.join(__dirname, 'public')));
app.use(express.urlencoded({ extended: false, limit: '10kb' }));
app.use(express.json({ limit: '10kb' }));
app.use(cookieParser());

// CSRF: per-browser token in an httpOnly cookie, echoed back in form field or header
app.use((req, res, next) => {
  let t = req.cookies.csrf;
  if (!t) { t = crypto.randomBytes(24).toString('hex'); res.cookie('csrf', t, { httpOnly: true, sameSite: 'strict', secure: prod }); }
  res.locals.csrfToken = t;
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    const s = String((req.body && req.body._csrf) || req.query._csrf || req.get('x-csrf-token') || '');
    if (s.length !== t.length || !crypto.timingSafeEqual(Buffer.from(s), Buffer.from(t)))
      return res.status(403).render('message', { title: 'Request blocked', msg: 'Your session token was invalid. Reload the page and try again.' });
  }
  next();
});
app.use(attachUser);
app.use(require('./routes/auth'));
app.use(require('./routes/profile'));
app.use(require('./routes/shop'));
app.use('/admin', require('./routes/admin'));

app.use((req, res) => res.status(404).render('message', { title: 'Not found', msg: 'That page does not exist.' }));
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).render('message', { title: 'Something went wrong', msg: 'We hit an error. Please try again.' });
});
const mailProvider = () => process.env.BREVO_API_KEY ? 'brevo-api'
  : (process.env.MAILJET_API_KEY && process.env.MAILJET_SECRET_KEY) ? 'mailjet-api'
  : (process.env.MAILTRAP_API_TOKEN && process.env.MAILTRAP_INBOX_ID) ? 'mailtrap-api'
  : (process.env.GMAIL_CLIENT_ID && process.env.GMAIL_CLIENT_SECRET && process.env.GMAIL_REFRESH_TOKEN) ? 'gmail-api'
  : `smtp ${process.env.SMTP_HOST || '(missing SMTP_HOST)'}:${process.env.SMTP_PORT || 587}`;
app.listen(process.env.PORT || 3000, () => console.log('Shop running on', process.env.BASE_URL, '| database:', process.env.DB_NAME, '| host:', process.env.DB_HOST, '| mail:', mailProvider()));
