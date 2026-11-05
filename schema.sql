CREATE DATABASE IF NOT EXISTS northlight CHARACTER SET utf8mb4;
USE northlight;
CREATE TABLE users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(80) NOT NULL,
  email VARCHAR(190) NOT NULL UNIQUE,
  password_hash VARCHAR(100) NOT NULL,
  verified TINYINT(1) NOT NULL DEFAULT 0,
  verify_token CHAR(64) NULL,
  verify_expires DATETIME NULL,
  phone VARCHAR(30) NOT NULL DEFAULT '',
  address VARCHAR(200) NOT NULL DEFAULT '',
  city VARCHAR(80) NOT NULL DEFAULT '',
  province VARCHAR(80) NOT NULL DEFAULT '',
  new_email VARCHAR(190) NULL,
  email_token CHAR(64) NULL,
  email_expires DATETIME NULL,
  reset_token CHAR(64) NULL,
  reset_expires DATETIME NULL,
  is_admin TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE products (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  description VARCHAR(255) NOT NULL,
  price_cents INT NOT NULL,
  emoji VARCHAR(8) NOT NULL,
  stock INT NOT NULL DEFAULT 100,
  image VARCHAR(255) NULL,
  category VARCHAR(40) NOT NULL DEFAULT 'General'
);
CREATE TABLE IF NOT EXISTS product_images (
  id INT AUTO_INCREMENT PRIMARY KEY,
  product_id INT NOT NULL,
  image_url VARCHAR(255) NOT NULL,
  sort_order TINYINT UNSIGNED NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS images (
  id CHAR(24) PRIMARY KEY,
  mime VARCHAR(20) NOT NULL,
  data MEDIUMBLOB NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE cart_items (
  user_id INT NOT NULL, product_id INT NOT NULL, qty INT NOT NULL DEFAULT 1,
  PRIMARY KEY (user_id, product_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
);
CREATE TABLE orders (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  subtotal_cents INT NOT NULL,
  tax_cents INT NOT NULL,
  shipping_cents INT NOT NULL,
  total_cents INT NOT NULL,   -- DOP centavos
  usd_cents INT NOT NULL,     -- amount actually charged by PayPal
  rate DECIMAL(10,4) NOT NULL, -- DOP per 1 USD used for this order
  status ENUM('pending','paid','failed','refunded') NOT NULL DEFAULT 'pending',
  paypal_order_id VARCHAR(40) UNIQUE,
  ship_name VARCHAR(80) NOT NULL DEFAULT '',
  ship_phone VARCHAR(30) NOT NULL DEFAULT '',
  ship_address VARCHAR(200) NOT NULL DEFAULT '',
  ship_city VARCHAR(80) NOT NULL DEFAULT '',
  ship_province VARCHAR(80) NOT NULL DEFAULT '',
  fulfillment ENUM('preparing','shipped','out_for_delivery','delivered') NOT NULL DEFAULT 'preparing',
  eta_date DATE NULL,
  note VARCHAR(200) NOT NULL DEFAULT '',
  lat DECIMAL(9,6) NULL,
  lng DECIMAL(9,6) NULL,
  paid_at DATETIME NULL,
  tracking VARCHAR(80) NOT NULL DEFAULT '',
  carrier VARCHAR(40) NOT NULL DEFAULT '',
  capture_id VARCHAR(40) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id)
);
CREATE TABLE order_items (
  id INT AUTO_INCREMENT PRIMARY KEY,
  order_id INT NOT NULL, product_id INT NOT NULL,
  name VARCHAR(120) NOT NULL, price_cents INT NOT NULL, qty INT NOT NULL,
  FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
);
-- Prices are DOP centavos (890000 = RD$ 8,900.00)
INSERT INTO products (name, description, price_cents, emoji, category) VALUES
('Ridge Field Jacket','Waxed cotton, water-resistant, four deep pockets.',890000,'🧥','Clothing'),
('Trail Lantern','Rechargeable, 40-hour runtime, warm light.',245000,'🏮','Outdoor'),
('Pour-Over Set','Ceramic dripper, glass server and 100 filters.',280000,'☕','Kitchen'),
('Canvas Daypack','18L, roll-top, padded laptop sleeve.',475000,'🎒','Bags'),
('Merino Beanie','Soft, itch-free merino in a ribbed knit.',165000,'🧢','Clothing'),
('Steel Bottle 750ml','Insulated, keeps drinks cold 24 hours.',195000,'🍶','Kitchen');
-- Make yourself admin after registering:  UPDATE users SET is_admin=1 WHERE email='you@example.com';

-- Feature tables/columns (also available as migrate-v4-features.sql for existing installations)

CREATE TABLE IF NOT EXISTS wishlist (
  user_id INT NOT NULL,
  product_id INT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, product_id),
  CONSTRAINT fk_wishlist_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_wishlist_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS coupons (
  id INT AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(40) NOT NULL UNIQUE,
  discount_type ENUM('percent','fixed') NOT NULL,
  discount_value INT NOT NULL,
  usage_limit INT NULL,
  redeemed_count INT NOT NULL DEFAULT 0,
  expires_at DATETIME NULL,
  active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS user_coupons (
  user_id INT NOT NULL PRIMARY KEY,
  coupon_id INT NOT NULL,
  applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (coupon_id) REFERENCES coupons(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS coupon_redemptions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  coupon_id INT NOT NULL,
  user_id INT NOT NULL,
  order_id INT NOT NULL UNIQUE,
  redeemed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_coupon_user (coupon_id,user_id),
  FOREIGN KEY (coupon_id) REFERENCES coupons(id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (order_id) REFERENCES orders(id)
);
ALTER TABLE orders
  ADD COLUMN discount_cents INT NOT NULL DEFAULT 0,
  ADD COLUMN coupon_id INT NULL,
  ADD CONSTRAINT fk_orders_coupon FOREIGN KEY (coupon_id) REFERENCES coupons(id) ON DELETE SET NULL;
CREATE TABLE IF NOT EXISTS order_tracking_events (
  id INT AUTO_INCREMENT PRIMARY KEY,
  order_id INT NOT NULL,
  status ENUM('preparing','shipped','out_for_delivery','delivered') NOT NULL,
  note VARCHAR(200) NOT NULL DEFAULT '',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_tracking_order (order_id,created_at),
  FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
);
