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
