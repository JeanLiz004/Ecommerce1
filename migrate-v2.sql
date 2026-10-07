USE northlight;
ALTER TABLE users
  ADD COLUMN new_email VARCHAR(190) NULL,
  ADD COLUMN email_token CHAR(64) NULL,
  ADD COLUMN email_expires DATETIME NULL;
ALTER TABLE products
  ADD COLUMN image VARCHAR(255) NULL,
  ADD COLUMN category VARCHAR(40) NOT NULL DEFAULT 'General';
ALTER TABLE orders
  ADD COLUMN tracking VARCHAR(80) NOT NULL DEFAULT '',
  ADD COLUMN carrier VARCHAR(40) NOT NULL DEFAULT '',
  ADD COLUMN capture_id VARCHAR(40) NULL,
  MODIFY COLUMN status ENUM('pending','paid','failed','refunded') NOT NULL DEFAULT 'pending';
UPDATE products SET category='Clothing' WHERE name IN ('Ridge Field Jacket','Merino Beanie');
UPDATE products SET category='Outdoor'  WHERE name = 'Trail Lantern';
UPDATE products SET category='Kitchen'  WHERE name IN ('Pour-Over Set','Steel Bottle 750ml');
UPDATE products SET category='Bags'     WHERE name = 'Canvas Daypack';
