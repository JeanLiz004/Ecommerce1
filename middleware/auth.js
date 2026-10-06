const jwt = require('jsonwebtoken');
exports.attachUser = (req, res, next) => {
  try {
    const p = jwt.verify(req.cookies.token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
    req.user = { id: p.sub, name: p.name, isAdmin: !!p.admin };
    res.locals.user = req.user;
  } catch { /* anonymous */ }
  next();
};
exports.requireAuth = (req, res, next) => req.user ? next() : res.redirect('/login');
exports.requireAdmin = async (req, res, next) => {
  if (!req.user) return res.redirect('/login');
  const [[u]] = await require('../config/db').query('SELECT is_admin FROM users WHERE id=?', [req.user.id]);
  return u && u.is_admin ? next() : res.status(403).render('message', { title: 'Not allowed', msg: 'Admins only.' });
};
