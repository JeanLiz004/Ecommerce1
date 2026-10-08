const mysql = require('mysql2/promise');
// DB_SSL=true turns on TLS. Providers with a private CA (e.g. Aiven) also need DB_SSL_CA = the CA certificate text (use \n for line breaks).
const useSsl = /^\s*(true|1|yes)\b/i.test(process.env.DB_SSL || '');
const ssl = useSsl
  ? { rejectUnauthorized: true, ...(process.env.DB_SSL_CA ? { ca: process.env.DB_SSL_CA.replace(/\\n/g, '\n') } : {}) }
  : undefined;
module.exports = mysql.createPool({
  host: process.env.DB_HOST, port: +process.env.DB_PORT || 3306, ssl,
  user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME,
  dateStrings: ['DATE'], waitForConnections: true, connectionLimit: 10
});
