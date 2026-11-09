-- Northlight Shop: social login, digital product checkout, bilingual catalog.
-- Back up the database before applying. Compatible with MySQL 8 / TiDB.
CREATE TABLE IF NOT EXISTS social_accounts (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  provider ENUM('google','facebook') NOT NULL,
  provider_user_id VARCHAR(191) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_social_provider_user (provider, provider_user_id),
  UNIQUE KEY uq_social_user_provider (user_id, provider),
  CONSTRAINT fk_social_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

ALTER TABLE products
  ADD COLUMN IF NOT EXISTS product_type ENUM('physical','digital') NOT NULL DEFAULT 'physical',
  ADD COLUMN IF NOT EXISTS name_es VARCHAR(120) NULL,
  ADD COLUMN IF NOT EXISTS description_es VARCHAR(255) NULL,
  ADD COLUMN IF NOT EXISTS category_es VARCHAR(40) NULL,
  ADD COLUMN IF NOT EXISTS lemonsqueezy_variant_id VARCHAR(40) NULL,
  ADD COLUMN IF NOT EXISTS digital_file_url VARCHAR(1000) NULL;

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS payment_provider VARCHAR(24) NOT NULL DEFAULT 'paypal',
  ADD COLUMN IF NOT EXISTS lemonsqueezy_order_id VARCHAR(64) NULL;

-- Run this migration once. MySQL/TiDB allow multiple NULL values in a unique index.
ALTER TABLE orders ADD UNIQUE KEY uq_lemonsqueezy_order (lemonsqueezy_order_id);
ALTER TABLE order_items ADD COLUMN IF NOT EXISTS name_es VARCHAR(120) NULL;
