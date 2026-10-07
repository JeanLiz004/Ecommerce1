// Shared product filtering/sorting for the storefront and the admin page. Sort keys are whitelisted; values are parameterised.
const SORTS = { new: 'id DESC', name: 'name ASC', price_asc: 'price_cents ASC', price_desc: 'price_cents DESC', stock: 'stock ASC' };
const LABELS = { new: 'Newest', name: 'Name A–Z', price_asc: 'Price: low to high', price_desc: 'Price: high to low', stock: 'Stock: lowest first' };
const like = s => '%' + s.replace(/[\\%_]/g, '\\$&') + '%';
const cents = v => { const n = parseFloat(v); return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null; };

exports.sortOptions = (sel, admin) => Object.keys(SORTS).filter(k => admin || k !== 'stock').map(k => ({ v: k, l: LABELS[k], sel: k === sel }));
exports.buildFilter = (q, admin) => {
  const f = {
    q: String(q.q || '').trim().slice(0, 60), cat: String(q.cat || '').slice(0, 40),
    min: String(q.min || '').slice(0, 12), max: String(q.max || '').slice(0, 12),
    sort: SORTS[q.sort] && (admin || q.sort !== 'stock') ? q.sort : 'new',
    stock: admin && ['low', 'out'].includes(q.stock) ? q.stock : ''
  };
  const w = [admin ? '1=1' : 'stock>0'], p = [];
  if (f.q) { w.push('(name LIKE ? OR description LIKE ?)'); p.push(like(f.q), like(f.q)); }
  if (f.cat) { w.push('category=?'); p.push(f.cat); }
  const lo = cents(f.min), hi = cents(f.max);
  if (lo !== null) { w.push('price_cents>=?'); p.push(lo); }
  if (hi !== null) { w.push('price_cents<=?'); p.push(hi); }
  if (f.stock === 'out') w.push('stock=0');
  if (f.stock === 'low') w.push('stock BETWEEN 1 AND 10');
  return { f, sql: ' WHERE ' + w.join(' AND ') + ' ORDER BY ' + SORTS[f.sort], p };
};
