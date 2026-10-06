require('dotenv').config();
const bcrypt = require('bcrypt');
const db = require('../config/db');

(async () => {
  const [, , email, name, password] = process.argv;
  if (!email || !name || !password || password.length < 8) {
    console.log('Usage: node scripts/create-admin.js email "Name" "Password123"');
    process.exit(1);
  }
  const hash = await bcrypt.hash(password, 12);
  await db.query(
    `INSERT INTO users (name, email, password_hash, verified, is_admin) VALUES (?,?,?,1,1)
     ON DUPLICATE KEY UPDATE password_hash=VALUES(password_hash), verified=1, is_admin=1`,
    [name, email.toLowerCase(), hash]
  );
  console.log('Admin ready:', email);
  process.exit(0);
})().catch(e => { console.error(e.message); process.exit(1); });