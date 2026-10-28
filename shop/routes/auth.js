const r = require('express').Router();
const bcrypt = require('bcrypt'), jwt = require('jsonwebtoken'), crypto = require('crypto');
const rateLimit = require('express-rate-limit');
const db = require('../config/db'), { sendMail, esc } = require('../config/mail');
const limiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false });
const sha = t => crypto.createHash('sha256').update(t).digest('hex');
const DUMMY = bcrypt.hashSync('dummy-password-1', 12); // equalises timing for unknown emails

r.get('/register', (q, s) => s.render('register', { title: 'Create account' }));
r.post('/register', limiter, async (req, res, next) => {
  try {
    const name = String(req.body.name || '').trim().slice(0, 80);
    const email = String(req.body.email || '').trim().toLowerCase().slice(0, 190);
    const pw = String(req.body.password || '');
    if (!name || !/^\S+@\S+\.\S+$/.test(email) || pw.length < 8 || pw.length > 72 || !/\d/.test(pw) || !/[a-zA-Z]/.test(pw))
      return res.status(400).render('register', { title: 'Create account', name, email,
        error: 'Use a valid email and a password of 8–72 characters with letters and numbers.' });
    const [ex] = await db.query('SELECT id FROM users WHERE email = ?', [email]);
    if (ex.length) console.log('Register: that email already has an account, so no email was sent.');
    if (!ex.length) {
      const token = crypto.randomBytes(32).toString('hex');
      await db.query('INSERT INTO users (name,email,password_hash,verify_token,verify_expires) VALUES (?,?,?,?,DATE_ADD(NOW(),INTERVAL 24 HOUR))',
        [name, email, await bcrypt.hash(pw, 12), sha(token)]);
      const link = `${process.env.BASE_URL}/verify/${token}`;
      try {
        await sendMail(email, 'Verify your email',
          `<p>Hi ${esc(name)},</p><p><a href="${link}">Verify your email</a> to activate your account. The link expires in 24 hours.</p>`);
      } catch (e) { console.error('Email failed:', e.message); }
      if (process.env.NODE_ENV !== 'production') console.log('Verify link:', link);
    }
    // same response whether or not the email exists (prevents account enumeration)
    res.render('message', { title: 'Check your inbox', msg: 'If the address can be registered, a verification link is on its way.' });
  } catch (e) { next(e); }
});

r.get('/verify/:token', async (req, res, next) => {
  try {
    const [u] = await db.query('UPDATE users SET verified=1, verify_token=NULL, verify_expires=NULL WHERE verify_token=? AND verify_expires>NOW()', [sha(req.params.token)]);
    res.render('message', u.affectedRows
      ? { title: 'Email verified', msg: 'Your account is active.', link: '/login', linkText: 'Log in' }
      : { title: 'Link expired', msg: 'This verification link is invalid or has expired. Register again to get a new one.' });
  } catch (e) { next(e); }
});

r.get('/login', (q, s) => s.render('login', { title: 'Log in' }));
r.post('/login', limiter, async (req, res, next) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase(), pw = String(req.body.password || '');
    const [[u]] = await db.query('SELECT * FROM users WHERE email = ?', [email]);
    const ok = await bcrypt.compare(pw, u ? u.password_hash : DUMMY);
    if (!u || !ok) return res.status(401).render('login', { title: 'Log in', email, error: 'Email or password is incorrect.' });
    if (!u.verified) return res.status(403).render('login', { title: 'Log in', email, error: 'Verify your email first. Check your inbox for the link.' });
    const token = jwt.sign({ name: u.name, admin: !!u.is_admin }, process.env.JWT_SECRET, { subject: String(u.id), expiresIn: '2h', algorithm: 'HS256' });
    res.cookie('token', token, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 2 * 3600 * 1000 });
    res.redirect('/');
  } catch (e) { next(e); }
});
r.post('/logout', (req, res) => { res.clearCookie('token'); res.redirect('/'); });

r.get('/resend', (q, s) => s.render('resend', { title: 'Resend verification' }));
r.post('/resend', limiter, async (req, res, next) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const token = crypto.randomBytes(32).toString('hex');
    const [u] = await db.query('UPDATE users SET verify_token=?, verify_expires=DATE_ADD(NOW(),INTERVAL 24 HOUR) WHERE email=? AND verified=0', [sha(token), email]);
    console.log(u.affectedRows ? 'Resend: sending a new verification link.' : 'Resend: no unverified account for that email, nothing sent.');
    if (u.affectedRows) {
      const link = `${process.env.BASE_URL}/verify/${token}`;
      try { await sendMail(email, 'Verify your email', `<p><a href="${link}">Verify your email</a>. The link expires in 24 hours.</p>`); }
      catch (e) { console.error('Email failed:', e.message); }
      if (process.env.NODE_ENV !== 'production') console.log('Verify link:', link);
    }
    res.render('message', { title: 'Check your inbox', msg: 'If that account still needs verification, a new link is on its way.' });
  } catch (e) { next(e); }
});

r.get('/confirm-email/:token', async (req, res, next) => {
  try {
    const [[u]] = await db.query('SELECT id,email,new_email FROM users WHERE email_token=? AND email_expires>NOW()', [sha(req.params.token)]);
    if (!u) return res.render('message', { title: 'Link expired', msg: 'This confirmation link is invalid or has expired.' });
    try { await db.query('UPDATE users SET email=?, new_email=NULL, email_token=NULL, email_expires=NULL WHERE id=?', [u.new_email, u.id]); }
    catch (e) { if (e.code === 'ER_DUP_ENTRY') return res.render('message', { title: 'Email unavailable', msg: 'That address is already in use.' }); throw e; }
    try { await sendMail(u.email, 'Your email was changed', `<p>The email on your Northlight account was changed to ${esc(u.new_email)}. If this wasn't you, contact us right away.</p>`); }
    catch (e) { console.error('Email failed:', e.message); }
    res.render('message', { title: 'Email updated', msg: 'Your new email address is active.', link: '/profile', linkText: 'Go to profile' });
  } catch (e) { next(e); }
});

r.get('/forgot', (q, s) => s.render('forgot', { title: 'Reset password' }));
r.post('/forgot', limiter, async (req, res, next) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const token = crypto.randomBytes(32).toString('hex');
    const [u] = await db.query('UPDATE users SET reset_token=?, reset_expires=DATE_ADD(NOW(),INTERVAL 1 HOUR) WHERE email=? AND verified=1', [sha(token), email]);
    if (u.affectedRows) await sendMail(email, 'Reset your password',
      `<p><a href="${process.env.BASE_URL}/reset/${token}">Choose a new password</a>. This link expires in 1 hour. If you didn't ask for it, ignore this email.</p>`);
    res.render('message', { title: 'Check your inbox', msg: 'If that email has an account, a reset link is on its way.' });
  } catch (e) { next(e); }
});
r.get('/reset/:token', (req, res) => res.render('reset', { title: 'New password' }));
r.post('/reset/:token', limiter, async (req, res, next) => {
  try {
    const pw = String(req.body.password || '');
    if (pw.length < 8 || pw.length > 72 || !/\d/.test(pw) || !/[a-zA-Z]/.test(pw))
      return res.status(400).render('reset', { title: 'New password', error: 'Use 8–72 characters with letters and numbers.' });
    const [u] = await db.query('UPDATE users SET password_hash=?, reset_token=NULL, reset_expires=NULL WHERE reset_token=? AND reset_expires>NOW()', [await bcrypt.hash(pw, 12), sha(req.params.token)]);
    res.render('message', u.affectedRows
      ? { title: 'Password updated', msg: 'You can log in with your new password.', link: '/login', linkText: 'Log in' }
      : { title: 'Link expired', msg: 'This reset link is invalid or has expired.', link: '/forgot', linkText: 'Request a new one' });
  } catch (e) { next(e); }
});
module.exports = r;
