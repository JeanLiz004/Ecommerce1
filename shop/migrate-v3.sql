-- Run once on an existing database (product photos now live in the database).
CREATE TABLE IF NOT EXISTS images (
  id CHAR(24) PRIMARY KEY,
  mime VARCHAR(20) NOT NULL,
  data MEDIUMBLOB NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
