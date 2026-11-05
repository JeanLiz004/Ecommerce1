-- Run once against the existing production database to enable up to 4 product photos.
-- Uploaded image bytes must live in the database because Render's local filesystem is ephemeral.
CREATE TABLE IF NOT EXISTS images (
  id CHAR(24) PRIMARY KEY,
  mime VARCHAR(20) NOT NULL,
  data MEDIUMBLOB NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS product_images (
  id INT AUTO_INCREMENT PRIMARY KEY,
  product_id INT NOT NULL,
  image_url VARCHAR(255) NOT NULL,
  sort_order TINYINT UNSIGNED NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
);
-- Preserve each product's current primary image as the first gallery image.
INSERT INTO product_images (product_id, image_url, sort_order)
SELECT p.id, p.image, 0 FROM products p
WHERE p.image IS NOT NULL AND p.image <> ''
  AND NOT EXISTS (SELECT 1 FROM product_images pi WHERE pi.product_id=p.id AND pi.image_url=p.image);
