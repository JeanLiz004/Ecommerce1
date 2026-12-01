const r = require('express').Router();
const fs = require('fs'), path = require('path'), crypto = require('crypto'), multer = require('multer');
const { STEPS, stageLabel } = require('../config/orders'), { sendMail, esc } = require('../config/mail');
const { PP, ppToken } = require('../config/paypal'), { buildFilter, sortOptions } = require('../config/filters');
const db = require('../config/db'), { requireAdmin } = require('../middleware/auth');
const { createWorkbook, readWorkbook } = require('../lib/xlsx');
r.use(requireAdmin);

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024, files: 4 } }).array('images', 4);
const withUpload = (req, res, next) => upload(req, res, err => err ? res.redirect('/admin?error=1') : next());
const spreadsheetUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024, files: 1 } }).single('workbook');
const pendingImports = new Map();
const validDate = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !Number.isNaN(Date.parse(v + 'T00:00:00Z'));
const dateString = d => d.toISOString().slice(0, 10);
function reportRange(query) {
  const today = new Date(), end = dateString(today), startDate = new Date(today); startDate.setUTCDate(startDate.getUTCDate() - 29);
  const from = validDate(query.from) ? query.from : dateString(startDate);
  const to = validDate(query.to) ? query.to : end;
  return from <= to ? { from, to } : { from: to, to: from };
}
function sendXlsx(res, filename, sheet, headers, rows) {
  const data = createWorkbook(sheet, headers, rows);
  res.set({ 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="${filename}"`, 'Content-Length': data.length, 'Cache-Control': 'no-store' });
  return res.send(data);
}

// Accepts only real JPEG/PNG/WebP files (checks the file's first bytes, not its name). Images are stored in the database
// (table `images`), so they survive redeploys on hosts with temporary disks, like Render.
async function saveImage(file) {
  if (!file) return null;
  const b = file.buffer, hex = b.subarray(0, 4).toString('hex');
  const mime = hex.startsWith('ffd8ff') ? 'image/jpeg' : hex === '89504e47' ? 'image/png'
    : (hex === '52494646' && b.subarray(8, 12).toString() === 'WEBP') ? 'image/webp' : null;
  if (!mime) return false;
  const id = crypto.randomBytes(12).toString('hex');
  await db.query('INSERT INTO images (id, mime, data) VALUES (?,?,?)', [id, mime, b]);
  return '/img/' + id;
}
async function saveGallery(files) {
  const saved = [];
  for (const file of (files || [])) {
    const url = await saveImage(file);
    if (!url || url === false) {
      for (const prior of saved) removeImage(prior);
      return false;
    }
    saved.push(url);
  }
  return saved;
}
async function replaceGallery(productId, urls) {
  const [old] = await db.query('SELECT image_url FROM product_images WHERE product_id=?', [productId]);
  await db.query('DELETE FROM product_images WHERE product_id=?', [productId]);
  for (let i = 0; i < urls.length; i++) {
    await db.query('INSERT INTO product_images (product_id,image_url,sort_order) VALUES (?,?,?)', [productId, urls[i], i]);
  }
  if (urls.length) {
    await db.query('UPDATE products SET image=? WHERE id=?', [urls[0], productId]);
    for (const row of old) if (!urls.includes(row.image_url)) removeImage(row.image_url);
  }
}
const removeImage = url => {
  const m = /^\/img\/([a-f0-9]{24})$/.exec(url || '');
  if (m) db.query('DELETE FROM images WHERE id=?', [m[1]]).catch(() => {});
  else if (/^\/uploads\/[a-f0-9]{24}\.(jpg|png|webp)$/.test(url || '')) fs.unlink(path.join(__dirname, '..', 'public', url), () => {}); // old disk uploads
};
const clean = b => ({
  name: String(b.name || '').trim().slice(0, 120), description: String(b.description || '').trim().slice(0, 255),
  name_es: String(b.name_es || '').trim().slice(0,120) || null, description_es: String(b.description_es || '').trim().slice(0,255) || null,
  category_es: String(b.category_es || '').trim().slice(0,40) || null,
  product_type: b.product_type === 'digital' ? 'digital' : 'physical',
  lemonsqueezy_variant_id: String(b.lemonsqueezy_variant_id || '').trim().slice(0,40) || null,
  digital_file_url: String(b.digital_file_url || '').trim().slice(0,1000) || null,
  emoji: String(b.emoji || '📦').trim().slice(0, 8), category: String(b.new_category || b.category || '').trim().slice(0, 40) || 'General',
  price: Math.round(parseFloat(b.price) * 100), stock: parseInt(b.stock, 10)
});
const bad = p => {
  if (!p.name || !p.description || !(p.price > 0) || !(p.stock >= 0)) return true;
  if (p.product_type === 'digital') {
    if (!/^\d+$/.test(p.lemonsqueezy_variant_id || '')) return true;
    try { if (new URL(p.digital_file_url).protocol !== 'https:') return true; } catch { return true; }
  }
  return false;
};

r.get('/', async (req, res, next) => {
  try {
    const { f, sql, p } = buildFilter(req.query, true);
    const range = reportRange(req.query);
    const [products] = await db.query('SELECT * FROM products' + sql + ' LIMIT 300', p);
    for (const x of products) x.price = (x.price_cents / 100).toFixed(2);
    const [cats] = await db.query('SELECT category AS name, COUNT(*) AS n FROM products GROUP BY category ORDER BY category');
    if (products.length) {
      const [galleryRows] = await db.query('SELECT product_id, image_url FROM product_images WHERE product_id IN (?) ORDER BY sort_order, id', [products.map(x => x.id)]);
      const galleryByProduct = new Map();
      for (const row of galleryRows) { if (!galleryByProduct.has(row.product_id)) galleryByProduct.set(row.product_id, []); galleryByProduct.get(row.product_id).push(row.image_url); }
      for (const product of products) { product.isDigital = product.product_type === 'digital'; product.isPhysical = !product.isDigital; product.gallery = galleryByProduct.get(product.id) || (product.image ? [product.image] : []); product.categoryOptions = (cats.some(c => c.name === 'General') ? cats : [{ name: 'General' }, ...cats]).map(c => ({ name: c.name, selected: c.name === product.category })); }
    }
    const [orders] = await db.query('SELECT o.*, u.email FROM orders o JOIN users u ON u.id=o.user_id WHERE o.status IN ("paid","refunded") ORDER BY o.id DESC LIMIT 25');
    for (const o of orders) { o.opts = STEPS.map(([v, l]) => ({ v, l, sel: v === o.fulfillment })); o.canRefund = o.status === 'paid' && !!o.capture_id; o.refunded = o.status === 'refunded'; }
    const periodWhere = "status='paid' AND DATE(COALESCE(paid_at,created_at)) BETWEEN ? AND ?";
    const [[analytics]] = await db.query(`SELECT COUNT(*) AS paid_orders, COALESCE(SUM(total_cents),0) AS revenue_cents, COALESCE(AVG(total_cents),0) AS average_order_cents FROM orders WHERE ${periodWhere}`, [range.from, range.to]);
    const [[customerStats]] = await db.query(`SELECT COUNT(*) AS customers, COALESCE(SUM(CASE WHEN lifetime_orders>1 THEN 1 ELSE 0 END),0) AS returning_customers FROM (SELECT period_users.user_id,COUNT(all_orders.id) AS lifetime_orders FROM (SELECT DISTINCT user_id FROM orders WHERE ${periodWhere}) period_users JOIN orders all_orders ON all_orders.user_id=period_users.user_id AND all_orders.status='paid' GROUP BY period_users.user_id) customer_orders`, [range.from, range.to]);
    const [[lowStock]] = await db.query('SELECT COUNT(*) AS n FROM products WHERE stock<=5');
    const [bestSellers] = await db.query(`SELECT oi.name, SUM(oi.qty) AS qty, SUM(oi.qty*oi.price_cents) AS sales_cents FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE o.status='paid' AND DATE(COALESCE(o.paid_at,o.created_at)) BETWEEN ? AND ? GROUP BY oi.product_id,oi.name ORDER BY qty DESC LIMIT 5`, [range.from, range.to]);
    const [salesTrend] = await db.query(`SELECT DATE(COALESCE(paid_at,created_at)) AS day, COUNT(*) AS orders_count, SUM(total_cents) AS revenue_cents FROM orders WHERE ${periodWhere} GROUP BY DATE(COALESCE(paid_at,created_at)) ORDER BY day`, [range.from, range.to]);
    const maxRevenue = Math.max(1, ...salesTrend.map(x => Number(x.revenue_cents || 0)));
    for (const point of salesTrend) { point.barWidth = Math.max(2, Math.round(Number(point.revenue_cents || 0) / maxRevenue * 100)); point.dayLabel = dateString(new Date(point.day)); }
    const [categorySales] = await db.query(`SELECT p.category, SUM(oi.qty) AS qty, SUM(oi.qty*oi.price_cents) AS sales_cents FROM order_items oi JOIN orders o ON o.id=oi.order_id JOIN products p ON p.id=oi.product_id WHERE o.status='paid' AND DATE(COALESCE(o.paid_at,o.created_at)) BETWEEN ? AND ? GROUP BY p.category ORDER BY sales_cents DESC LIMIT 8`, [range.from, range.to]);
    const [paymentBreakdown] = await db.query(`SELECT payment_provider, COUNT(*) AS orders_count, SUM(total_cents) AS revenue_cents FROM orders WHERE ${periodWhere} GROUP BY payment_provider ORDER BY orders_count DESC`, [range.from, range.to]);
    const [coupons] = await db.query('SELECT * FROM coupons ORDER BY id DESC LIMIT 30');
    res.render('admin', { title: 'Admin', products, orders, error: req.query.error, imported: req.query.imported, f, analytics, lowStock: lowStock.n, bestSellers, coupons,
      range, customerStats, salesTrend, categorySales, paymentBreakdown,
      cats: cats.map(c => ({ ...c, sel: c.name === f.cat, canDelete: c.name !== 'General' })),
      categoryOptions: (cats.some(c => c.name === 'General') ? cats : [{ name: 'General' }, ...cats]).map(c => ({ name: c.name, selected: c.name === 'General' })),
      sortOpts: sortOptions(f.sort, true),
      stockOpts: [['', 'Any stock'], ['low', 'Low (1–10)'], ['out', 'Out of stock']].map(([v, l]) => ({ v, l, sel: v === f.stock })) });
  } catch (e) { next(e); }
});

// Spreadsheet exports are generated as real .xlsx files; imports are previewed before any database changes.
r.get('/reports/products.xlsx', async (req, res, next) => {
  try {
    const [rows] = await db.query(`SELECT id,name,name_es,description,description_es,category,category_es,product_type,price_cents/100 AS price,stock,emoji,lemonsqueezy_variant_id,digital_file_url FROM products ORDER BY id`);
    return sendXlsx(res, 'northlight-products.xlsx', 'Products', ['id','name','name_es','description','description_es','category','category_es','product_type','price','stock','emoji','lemonsqueezy_variant_id','digital_file_url'], rows.map(x => [x.id,x.name,x.name_es,x.description,x.description_es,x.category,x.category_es,x.product_type,Number(x.price),x.stock,x.emoji,x.lemonsqueezy_variant_id,x.digital_file_url]));
  } catch (e) { next(e); }
});
r.get('/reports/inventory.xlsx', async (req, res, next) => {
  try {
    const [rows] = await db.query('SELECT id,name,category,product_type,price_cents,stock,(price_cents*stock) AS stock_value_cents FROM products ORDER BY stock ASC,name');
    return sendXlsx(res, 'northlight-inventory.xlsx', 'Inventory', ['product_id','product_name','category','product_type','unit_price_dop','quantity','retail_stock_value_dop'], rows.map(x => [x.id,x.name,x.category,x.product_type,x.price_cents/100,x.stock,x.stock_value_cents/100]));
  } catch (e) { next(e); }
});
r.get('/reports/orders.xlsx', async (req, res, next) => {
  try {
    const range = reportRange(req.query);
    const [rows] = await db.query(`SELECT o.id,COALESCE(o.paid_at,o.created_at) AS order_date,o.status,o.payment_provider,u.email,o.subtotal_cents,o.discount_cents,o.tax_cents,o.shipping_cents,o.total_cents,o.usd_cents,o.ship_city,o.ship_province FROM orders o JOIN users u ON u.id=o.user_id WHERE DATE(COALESCE(o.paid_at,o.created_at)) BETWEEN ? AND ? ORDER BY o.id DESC`, [range.from,range.to]);
    return sendXlsx(res, 'northlight-orders.xlsx', 'Orders', ['order_id','date','status','payment_provider','customer_email','subtotal_dop','discount_dop','tax_dop','shipping_dop','total_dop','charged_usd','city','province'], rows.map(x => [x.id,x.order_date,x.status,x.payment_provider,x.email,x.subtotal_cents/100,x.discount_cents/100,x.tax_cents/100,x.shipping_cents/100,x.total_cents/100,x.usd_cents/100,x.ship_city,x.ship_province]));
  } catch (e) { next(e); }
});
r.get('/reports/customers.xlsx', async (req, res, next) => {
  try {
    const range = reportRange(req.query);
    const [rows] = await db.query(`SELECT u.id,u.name,u.email,u.created_at,COUNT(o.id) AS paid_orders,COALESCE(SUM(o.total_cents),0)/100 AS total_spent_dop FROM users u LEFT JOIN orders o ON o.user_id=u.id AND o.status='paid' AND DATE(COALESCE(o.paid_at,o.created_at)) BETWEEN ? AND ? GROUP BY u.id,u.name,u.email,u.created_at ORDER BY total_spent_dop DESC`, [range.from,range.to]);
    return sendXlsx(res, 'northlight-customers.xlsx', 'Customers', ['customer_id','name','email','registered_at','paid_orders_in_period','revenue_dop_in_period'], rows.map(x => [x.id,x.name,x.email,x.created_at,x.paid_orders,Number(x.total_spent_dop)]));
  } catch (e) { next(e); }
});
r.get('/reports/sales.xlsx', async (req, res, next) => {
  try {
    const range = reportRange(req.query);
    const [rows] = await db.query(`SELECT DATE(COALESCE(paid_at,created_at)) AS sale_date,COUNT(*) AS orders_count,SUM(total_cents)/100 AS revenue_dop,AVG(total_cents)/100 AS average_order_dop FROM orders WHERE status='paid' AND DATE(COALESCE(paid_at,created_at)) BETWEEN ? AND ? GROUP BY DATE(COALESCE(paid_at,created_at)) ORDER BY sale_date`, [range.from,range.to]);
    return sendXlsx(res, 'northlight-sales-report.xlsx', 'Daily sales', ['date','paid_orders','revenue_dop','average_order_dop'], rows.map(x => [dateString(new Date(x.sale_date)),x.orders_count,Number(x.revenue_dop),Number(x.average_order_dop)]));
  } catch (e) { next(e); }
});
r.get('/products/import-template.xlsx', (req, res) => sendXlsx(res, 'northlight-product-import-template.xlsx', 'Import products',
  ['name','description','price','stock','category','emoji','name_es','description_es','category_es','product_type','lemonsqueezy_variant_id','digital_file_url'],
  [['Example product','Short product description',1200,10,'General','📦','','','','physical','','']]));

r.post('/products/import', (req, res, next) => spreadsheetUpload(req, res, async err => {
  if (err) return res.redirect('/admin?error=import_file');
  try {
    if (!req.file || !/\.xlsx$/i.test(req.file.originalname) || req.file.buffer.subarray(0,2).toString() !== 'PK') return res.redirect('/admin?error=import_file');
    const grid = readWorkbook(req.file.buffer);
    const headers = (grid.shift() || []).map(v => String(v || '').replace(/^\uFEFF/, '').trim().toLowerCase());
    const required = ['name','description','price','stock'];
    if (required.some(h => !headers.includes(h))) return res.redirect('/admin?error=import_headers');
    const existingNames = new Set((await db.query('SELECT name,category FROM products'))[0].map(x => `${String(x.name).toLowerCase()}|${String(x.category).toLowerCase()}`));
    const seen = new Set(), valid = [], invalid = [];
    const get = (row, key) => row[headers.indexOf(key)] ?? '';
    if (grid.length > 500) return res.redirect('/admin?error=import_limit');
    for (let i=0;i<grid.length;i++) {
      const row=grid[i], line=i+2, name=String(get(row,'name')||'').trim().slice(0,120), description=String(get(row,'description')||'').trim().slice(0,255);
      const price=Number(get(row,'price')), stock=Number(get(row,'stock')), category=String(get(row,'category')||'General').trim().slice(0,40)||'General';
      const rawType=String(get(row,'product_type')||'physical').trim().toLowerCase(), type=rawType==='digital'?'digital':'physical';
      const variant=String(get(row,'lemonsqueezy_variant_id')||'').trim().slice(0,40), fileUrl=String(get(row,'digital_file_url')||'').trim().slice(0,1000);
      const key=`${name.toLowerCase()}|${category.toLowerCase()}`; const problems=[];
      if (!name) problems.push('name is required'); if (!description) problems.push('description is required');
      if (!Number.isFinite(price)||price<=0||price>21474836.47) problems.push('price must be between 0 and RD$ 21,474,836.47');
      if (!Number.isSafeInteger(stock)||stock<0||stock>10000000) problems.push('stock must be a whole number of 0 or more');
      if (rawType!=='physical'&&rawType!=='digital') problems.push('product_type must be physical or digital');
      if (seen.has(key)||existingNames.has(key)) problems.push('product with this name and category already exists');
      if (type==='digital') { if (!/^\d+$/.test(variant)) problems.push('digital products need a numeric lemonsqueezy_variant_id'); try { if (new URL(fileUrl).protocol!=='https:') problems.push('digital_file_url must use HTTPS'); } catch { problems.push('digital_file_url must be a valid HTTPS URL'); } }
      if (problems.length) invalid.push({ line, name:name||'(blank)', problems:problems.join('; ') });
      else { seen.add(key); valid.push({ line, name,description,price_cents:Math.round(price*100),stock,category,emoji:String(get(row,'emoji')||'📦').slice(0,8),name_es:String(get(row,'name_es')||'').trim().slice(0,120)||null,description_es:String(get(row,'description_es')||'').trim().slice(0,255)||null,category_es:String(get(row,'category_es')||'').trim().slice(0,40)||null,product_type:type,lemonsqueezy_variant_id:variant||null,digital_file_url:fileUrl||null }); }
    }
    if (!valid.length) return res.status(422).render('admin-import-preview',{title:'Import products',validRows:[],invalidRows:invalid,csrfToken:res.locals.csrfToken,error:'No valid rows were found. Correct the spreadsheet and upload it again.'});
    for (const [key,value] of pendingImports) if (value.expires<Date.now()) pendingImports.delete(key);
    const token=crypto.randomBytes(24).toString('hex'); pendingImports.set(token,{userId:req.user.id,expires:Date.now()+10*60*1000,rows:valid});
    return res.render('admin-import-preview',{title:'Review product import',token,validRows:valid.map(x=>({...x,price:(x.price_cents/100).toFixed(2)})),invalidRows:invalid,csrfToken:res.locals.csrfToken});
  } catch (e) { console.error('Product spreadsheet import preview failed:',e.message); return res.redirect('/admin?error=import_file'); }
}));
r.post('/products/import/confirm', async (req,res,next) => {
  const token=String(req.body.import_token||''), pending=pendingImports.get(token);
  if (!pending || pending.userId!==req.user.id || pending.expires<Date.now()) { pendingImports.delete(token); return res.redirect('/admin?error=import_expired'); }
  pendingImports.delete(token);
  const conn=await db.getConnection();
  try {
    await conn.beginTransaction();
    for (const p of pending.rows) {
      const [[duplicate]] = await conn.query('SELECT id FROM products WHERE name=? AND category=? LIMIT 1', [p.name,p.category]);
      if (duplicate) { const error = new Error('Duplicate product during import confirmation.'); error.code = 'IMPORT_DUPLICATE'; throw error; }
      await conn.query(`INSERT INTO products (name,description,price_cents,emoji,stock,category,name_es,description_es,category_es,product_type,lemonsqueezy_variant_id,digital_file_url) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      [p.name,p.description,p.price_cents,p.emoji,p.stock,p.category,p.name_es,p.description_es,p.category_es,p.product_type,p.lemonsqueezy_variant_id,p.digital_file_url]);
    }
    await conn.commit();
    return res.redirect('/admin?imported='+pending.rows.length);
  } catch (e) { await conn.rollback(); if (e.code==='ER_DUP_ENTRY'||e.code==='IMPORT_DUPLICATE') return res.redirect('/admin?error=import_duplicate'); next(e); }
  finally { conn.release(); }
});

r.post('/products', withUpload, async (req, res, next) => {
  try {
    const p = clean(req.body);
    if (bad(p)) return res.redirect('/admin?error=1');
    const imgs = await saveGallery(req.files);
    if (imgs === false) return res.redirect('/admin?error=1');
    const [result] = await db.query('INSERT INTO products (name,description,price_cents,emoji,stock,category,image,name_es,description_es,category_es,product_type,lemonsqueezy_variant_id,digital_file_url) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
      [p.name,p.description,p.price,p.emoji,p.stock,p.category,imgs[0]||null,p.name_es,p.description_es,p.category_es,p.product_type,p.lemonsqueezy_variant_id,p.digital_file_url]);
    if (imgs.length) await replaceGallery(result.insertId, imgs);
    res.redirect('/admin');
  } catch (e) { next(e); }
});
r.post('/products/:id', withUpload, async (req, res, next) => {
  try {
    const p = clean(req.body);
    if (bad(p)) return res.redirect('/admin?error=1');
    const imgs = await saveGallery(req.files);
    if (imgs === false) return res.redirect('/admin?error=1');
    await db.query('UPDATE products SET name=?,description=?,price_cents=?,emoji=?,stock=?,category=?,name_es=?,description_es=?,category_es=?,product_type=?,lemonsqueezy_variant_id=?,digital_file_url=? WHERE id=?',
      [p.name,p.description,p.price,p.emoji,p.stock,p.category,p.name_es,p.description_es,p.category_es,p.product_type,p.lemonsqueezy_variant_id,p.digital_file_url,+req.params.id]);
    if (imgs.length) await replaceGallery(+req.params.id, imgs);
    res.redirect('/admin');
  } catch (e) { next(e); }
});
r.post('/products/:id/delete', async (req, res, next) => {
  try {
    if (req.body.confirm !== '1') return res.redirect('/admin?error=1');
    const id = +req.params.id;
    const [[prev]] = await db.query('SELECT image FROM products WHERE id=?', [id]);
    const [gallery] = await db.query('SELECT image_url FROM product_images WHERE product_id=?', [id]);
    await db.query('DELETE FROM products WHERE id=?', [id]); // carts clear automatically; past orders keep their own name/price copy
    if (prev) removeImage(prev.image);
    for (const item of gallery) removeImage(item.image_url);
    res.redirect('/admin');
  } catch (e) { next(e); }
});
const catName = v => String(v || '').trim().slice(0, 40);
r.post('/categories/rename', async (req, res, next) => {
  try {
    const from = catName(req.body.from), to = catName(req.body.to);
    if (!from || !to) return res.redirect('/admin?error=1');
    await db.query('UPDATE products SET category=? WHERE category=?', [to, from]); // renaming to an existing name merges them
    res.redirect('/admin');
  } catch (e) { next(e); }
});
r.post('/categories/delete', async (req, res, next) => {
  try {
    const name = catName(req.body.name);
    if (req.body.confirm !== '1' || !name || name === 'General') return res.redirect('/admin?error=1');
    await db.query("UPDATE products SET category='General' WHERE category=?", [name]); // products are kept, moved to General
    res.redirect('/admin');
  } catch (e) { next(e); }
});
r.post('/orders/:id', async (req, res, next) => {
  try {
    const id = +req.params.id, f = String(req.body.fulfillment);
    if (!STEPS.some(s => s[0] === f)) return res.redirect('/admin?error=1');
    const eta = /^\d{4}-\d{2}-\d{2}$/.test(req.body.eta) ? req.body.eta : null;
    const note = String(req.body.note || '').trim().slice(0, 200);
    const carrier = String(req.body.carrier || '').trim().slice(0, 40), tracking = String(req.body.tracking || '').trim().slice(0, 80);
    const [[o]] = await db.query('SELECT o.fulfillment, u.email, u.name FROM orders o JOIN users u ON u.id=o.user_id WHERE o.id=?', [id]);
    if (!o) return res.redirect('/admin');
    await db.query('UPDATE orders SET fulfillment=?, eta_date=?, note=?, carrier=?, tracking=? WHERE id=?', [f, eta, note, carrier, tracking, id]);
    if (o.fulfillment !== f || note) await db.query('INSERT INTO order_tracking_events (order_id,status,note) VALUES (?,?,?)', [id, f, note]);
    if (o.fulfillment !== f) {
      try {
        await sendMail(o.email, `Order #${id}: ${stageLabel(f)}`,
          `<p>Hi ${esc(o.name)}, your order #${id} is now <strong>${stageLabel(f)}</strong>.${note ? '<br>' + esc(note) : ''}${tracking ? `<br>${esc(carrier)} tracking number: ${esc(tracking)}` : ''}</p><p><a href="${process.env.BASE_URL}/orders/${id}">Track your order</a></p>`);
      } catch (e) { console.error('Status email failed:', e.message); }
    }
    res.redirect('/admin');
  } catch (e) { next(e); }
});
// Full refund through PayPal. PayPal-Request-Id makes a double click harmless.
r.post('/orders/:id/refund', async (req, res, next) => {
  try {
    const id = +req.params.id;
    if (req.body.confirm !== '1') return res.redirect('/admin?error=1');
    const [[o]] = await db.query('SELECT o.*, u.email, u.name FROM orders o JOIN users u ON u.id=o.user_id WHERE o.id=? AND o.status="paid" AND o.capture_id IS NOT NULL', [id]);
    if (!o) return res.redirect('/admin?error=1');
    const rr = await fetch(`${PP}/v2/payments/captures/${encodeURIComponent(o.capture_id)}/refund`, { method: 'POST',
      headers: { Authorization: 'Bearer ' + await ppToken(), 'Content-Type': 'application/json', 'PayPal-Request-Id': 'refund-' + id }, body: '{}' });
    const d = await rr.json();
    if (!['COMPLETED', 'PENDING'].includes(d.status)) { console.error('Refund failed:', JSON.stringify(d)); return res.redirect('/admin?error=refund'); }
    await db.query('UPDATE orders SET status="refunded" WHERE id=?', [id]);
    await db.query('UPDATE products p JOIN order_items i ON i.product_id=p.id SET p.stock=p.stock+i.qty WHERE i.order_id=?', [id]);
    try { await sendMail(o.email, `Order #${id} refunded`, `<p>Hi ${esc(o.name)}, your order #${id} was refunded (US$ ${(o.usd_cents / 100).toFixed(2)}) to your PayPal account.</p>`); }
    catch (e) { console.error('Refund email failed:', e.message); }
    res.redirect('/admin');
  } catch (e) { next(e); }
});

r.post('/coupons', async (req, res, next) => {
  try {
    const code = String(req.body.code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 40);
    const type = req.body.discount_type === 'percent' ? 'percent' : 'fixed';
    const rawValue = Number(req.body.discount_value);
    const value = type === 'fixed' ? Math.round(rawValue * 100) : Math.floor(rawValue);
    const usage = req.body.usage_limit === '' ? null : Math.floor(Number(req.body.usage_limit));
    const expires = /^\d{4}-\d{2}-\d{2}$/.test(req.body.expires_at || '') ? req.body.expires_at : null;
    if (!code || !Number.isSafeInteger(value) || value < 1 || (type === 'percent' && value > 100) || (usage !== null && (!Number.isSafeInteger(usage) || usage < 1))) return res.redirect('/admin?error=coupon');
    await db.query('INSERT INTO coupons (code,discount_type,discount_value,usage_limit,expires_at) VALUES (?,?,?,?,?)', [code,type,value,usage,expires]);
    res.redirect('/admin');
  } catch (e) { if (e.code === 'ER_DUP_ENTRY') return res.redirect('/admin?error=coupon'); next(e); }
});
r.post('/coupons/:id/toggle', async (req, res, next) => {
  try { await db.query('UPDATE coupons SET active=1-active WHERE id=?', [Number(req.params.id)]); res.redirect('/admin'); } catch (e) { next(e); }
});
module.exports = r;
