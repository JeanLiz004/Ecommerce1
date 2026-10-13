// Creates the tables (and 6 sample products) in the database named by DB_NAME. Run once per empty database.
// Add --reset to drop and recreate the tables (deletes all data!).
// Uses the DB_* variables from your environment or a local .env file.
require('dotenv').config();
const fs = require('fs'), path = require('path'), mysql = require('mysql2/promise');
(async () => {
  const c = await mysql.createConnection({
    host: process.env.DB_HOST, port: +process.env.DB_PORT || 3306, user: process.env.DB_USER,
    password: process.env.DB_PASSWORD, database: process.env.DB_NAME,
    ssl: /^\s*(true|1|yes)\b/i.test(process.env.DB_SSL || '') ? { rejectUnauthorized: true } : undefined,
    multipleStatements: true
  });
  if (process.argv.includes('--reset')) {
    // DESTRUCTIVE: deletes all shop data in this database, then recreates the tables below.
    await c.query('DROP TABLE IF EXISTS order_items, orders, cart_items, products, users');
    console.log('Old tables dropped.');
  }
  const [[have]] = await c.query("SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='products'");
  if (have.n) { console.log('Tables already exist in', process.env.DB_NAME, '- nothing to do.'); return c.end(); }
  await c.query(fs.readFileSync(path.join(__dirname, '..', 'schema-hosted.sql'), 'utf8'));
  const [rows] = await c.query('SHOW TABLES');
  console.log('Created in', process.env.DB_NAME + ':', rows.map(r => Object.values(r)[0]).join(', '));
  await c.end();
})().catch(e => { console.error('Failed:', e.message); process.exit(1); });
