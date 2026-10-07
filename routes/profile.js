const r = require('express').Router();
const crypto = require('crypto'), { sendMail } = require('../config/mail');
const bcrypt = require('bcrypt'), jwt = require('jsonwebtoken'), rateLimit = require('express-rate-limit');
const db = require('../config/db'), { requireAuth } = require('../middleware/auth');
const limiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false });
const load = async id => (await db.query('SELECT name,email,new_email,phone,address,city,province FROM users WHERE id=?', [id]))[0][0];
const t = (b, k, n) => String(b[k] || '').trim().slice(0, n);

r.get('/profile', requireAuth, async (req, res, next) => {
  try { res.render('profile', { title: 'My profile', me: await load(req.user.id), ok: req.query.ok }); } catch (e) { next(e); }
});
r.post('/profile', requireAuth, async (req, res, next) => {
  try {
    const d = { name: t(req.body, 'name', 80), phone: t(req.body, 'phone', 30), address: t(req.body, 'address', 200), city: t(req.body, 'city', 80), province: t(req.body, 'province', 80) };
    if (!d.name) return res.status(400).render('profile', { title: 'My profile', me: { ...(await load(req.user.id)), ...d }, error: 'Name is required.' });
    await db.query('UPDATE users SET name=?,phone=?,address=?,city=?,province=? WHERE id=?', [d.name, d.phone, d.address, d.city, d.province, req.user.id]);
    const [[u]] = await db.query('SELECT is_admin FROM users WHERE id=?', [req.user.id]);
    const token = jwt.sign({ name: d.name, admin: !!u.is_admin }, process.env.JWT_SECRET, { subject: String(req.user.id), expiresIn: '2h', algorithm: 'HS256' });
    res.cookie('token', token, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 2 * 3600 * 1000 });
    res.redirect('/profile?ok=1');
  } catch (e) { next(e); }
});
r.post('/profile/password', requireAuth, limiter, async (req, res, next) => {
  try {
    const cur = String(req.body.current || ''), pw = String(req.body.password || '');
    const [[u]] = await db.query('SELECT password_hash FROM users WHERE id=?', [req.user.id]);
    const fail = msg => load(req.user.id).then(me => res.status(400).render('profile', { title: 'My profile', me, pwError: msg }));
    if (!(await bcrypt.compare(cur, u.password_hash))) return fail('Your current password is incorrect.');
    if (pw.length < 8 || pw.length > 72 || !/\d/.test(pw) || !/[a-zA-Z]/.test(pw)) return fail('Use 8–72 characters with letters and numbers.');
    await db.query('UPDATE users SET password_hash=? WHERE id=?', [await bcrypt.hash(pw, 12), req.user.id]);
    res.redirect('/profile?ok=2');
  } catch (e) { next(e); }
});
r.post('/profile/email', requireAuth, limiter, async (req, res, next) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase().slice(0, 190), pw = String(req.body.password || '');
    const [[u]] = await db.query('SELECT password_hash FROM users WHERE id=?', [req.user.id]);
    const fail = msg => load(req.user.id).then(me => res.status(400).render('profile', { title: 'My profile', me, emailError: msg }));
    if (!/^\S+@\S+\.\S+$/.test(email)) return fail('Enter a valid email address.');
    if (!(await bcrypt.compare(pw, u.password_hash))) return fail('Your password is incorrect.');
    const [ex] = await db.query('SELECT id FROM users WHERE email=?', [email]);
    if (!ex.length) {
      const token = crypto.randomBytes(32).toString('hex');
      await db.query('UPDATE users SET new_email=?, email_token=?, email_expires=DATE_ADD(NOW(),INTERVAL 24 HOUR) WHERE id=?',
        [email, crypto.createHash('sha256').update(token).digest('hex'), req.user.id]);
      const link = `${process.env.BASE_URL}/confirm-email/${token}`;
      try { await sendMail(email, 'Confirm your new email', `<p><a href="${link}">Confirm this email address</a> for your Northlight account. The link expires in 24 hours.</p>`); }
      catch (e) { console.error('Email failed:', e.message); }
      if (process.env.NODE_ENV !== 'production') console.log('Confirm link:', link);
    }
    res.redirect('/profile?ok=3');
  } catch (e) { next(e); }
});
module.exports = r;
