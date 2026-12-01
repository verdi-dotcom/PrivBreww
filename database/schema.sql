-- ============================================================================
-- PrivBrew Database Schema (MySQL 8+ / MariaDB 10.6+)
-- Referensi SRS v1.1 Bab 4 + Revisi (2FA Email, Categories CRUD, Refund, Live Chat, QR Pickup)
-- ============================================================================

CREATE DATABASE IF NOT EXISTS privbrew_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE privbrew_db;

-- 1. roles
CREATE TABLE roles (
    role_id VARCHAR(10) PRIMARY KEY,
    role_name VARCHAR(50) NOT NULL UNIQUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO roles (role_id, role_name) VALUES
('001', 'Guest_User'),
('002', 'LoggedIn_User'),
('003', 'Admin'),
('004', 'SuperAdmin');

-- 2. users (Email & No HP nullable untuk prinsip Data Minimization UU PDP)
CREATE TABLE users (
    user_id VARCHAR(32) PRIMARY KEY,
    role_id VARCHAR(10) NOT NULL,
    user_name VARCHAR(100) NOT NULL,
    email VARCHAR(150) NULL UNIQUE,
    no_hp VARCHAR(30) NULL,
    pass_hash VARCHAR(255) NULL,
    dp INT NOT NULL DEFAULT 0,
    is_privacy_agreed BOOLEAN NOT NULL DEFAULT FALSE,
    email_verified_at TIMESTAMP NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (role_id) REFERENCES roles(role_id)
);

-- 2b. email_verifications (2-Step Email Verification sebelum akun resmi dibuat)
CREATE TABLE email_verifications (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    email VARCHAR(150) NOT NULL,
    pending_name VARCHAR(100) NOT NULL,
    pending_phone VARCHAR(30) NULL,
    pending_pass_hash VARCHAR(255) NOT NULL,
    otp_code_hash VARCHAR(255) NOT NULL,
    is_privacy_agreed BOOLEAN NOT NULL DEFAULT TRUE,
    expires_at TIMESTAMP NOT NULL,
    attempts INT NOT NULL DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_email_verif (email)
);

-- 3. categories (Dinamis Add/Edit/Delete oleh Admin)
CREATE TABLE categories (
    id INT AUTO_INCREMENT PRIMARY KEY,
    category_name VARCHAR(80) NOT NULL,
    slug VARCHAR(80) NOT NULL UNIQUE,
    icon VARCHAR(60) NOT NULL DEFAULT 'fa-mug-hot',
    color VARCHAR(20) NOT NULL DEFAULT '#78350F',
    accent VARCHAR(20) NOT NULL DEFAULT '#FDE68A',
    description VARCHAR(255) NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 4. products (Mendukung minuman maupun item katalog lain + custom variants)
CREATE TABLE products (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    category_id INT NOT NULL,
    product_name VARCHAR(120) NOT NULL,
    description TEXT NOT NULL,
    price INT NOT NULL,
    rating DECIMAL(2,1) NOT NULL DEFAULT 5.0,
    badge VARCHAR(40) NULL,
    image_url LONGTEXT NULL,
    color VARCHAR(20) NOT NULL DEFAULT '#78350F',
    accent VARCHAR(20) NOT NULL DEFAULT '#FDE68A',
    allow_drink_customization BOOLEAN NOT NULL DEFAULT TRUE,
    is_available BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE RESTRICT
);

-- 5. orders (user_id & customer_contact NULLABLE untuk Guest; dilengkapi pickup_token QR/Barcode)
CREATE TABLE orders (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    order_invoice VARCHAR(40) NOT NULL UNIQUE,
    pickup_code VARCHAR(64) NOT NULL UNIQUE,
    user_id VARCHAR(32) NULL,
    guest_session_id VARCHAR(64) NULL,
    customer_name VARCHAR(100) NOT NULL DEFAULT 'Pelanggan 01',
    customer_contact VARCHAR(150) NULL,
    fulfillment VARCHAR(40) NOT NULL,
    delivery_address TEXT NULL,
    total_amount INT NOT NULL,
    points_used INT NOT NULL DEFAULT 0,
    discount_amount INT NOT NULL DEFAULT 0,
    final_amount INT NOT NULL,
    points_earned INT NOT NULL DEFAULT 0,
    payment_method VARCHAR(80) NOT NULL,
    sender_account VARCHAR(120) NULL,
    receiver_account VARCHAR(150) NOT NULL,
    payment_proof VARCHAR(255) NULL,
    delivery_proof VARCHAR(255) NULL,
    order_status ENUM('pending','processing','completed','cancelled','refund_requested','refunded','refund_rejected') NOT NULL DEFAULT 'pending',
    payment_deadline TIMESTAMP NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE SET NULL
);

-- 6. order_items
CREATE TABLE order_items (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    order_id BIGINT NOT NULL,
    product_id BIGINT NOT NULL,
    product_name VARCHAR(120) NOT NULL,
    quantity INT NOT NULL,
    sugar_level VARCHAR(30) NULL,
    ice_level VARCHAR(30) NULL,
    cup_size VARCHAR(30) NULL,
    unit_price INT NOT NULL,
    subtotal INT NOT NULL,
    FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
    FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE RESTRICT
);

-- 7. reviews
CREATE TABLE reviews (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    order_id BIGINT NOT NULL,
    product_id BIGINT NOT NULL,
    rating TINYINT NOT NULL,
    review_text TEXT NULL,
    display_name VARCHAR(60) NOT NULL DEFAULT 'Anonim',
    is_anonymous BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
    FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
);

-- 8. refund_requests
CREATE TABLE refund_requests (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    order_invoice VARCHAR(40) NOT NULL,
    user_id VARCHAR(32) NULL,
    guest_session_id VARCHAR(64) NULL,
    reason_category VARCHAR(80) NOT NULL,
    reason_detail TEXT NOT NULL,
    refund_method VARCHAR(80) NOT NULL,
    refund_account VARCHAR(150) NULL,
    refund_amount INT NOT NULL,
    status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
    admin_note TEXT NULL,
    processed_by VARCHAR(32) NULL,
    processed_at TIMESTAMP NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (order_invoice) REFERENCES orders(order_invoice) ON DELETE CASCADE
);

-- 9. chat_threads & chat_messages (Live Chat Pelanggan & Guest <-> Admin/Staff)
CREATE TABLE chat_threads (
    id VARCHAR(40) PRIMARY KEY,
    sender_type ENUM('Guest_User','LoggedIn_User') NOT NULL,
    user_id VARCHAR(32) NULL,
    guest_session_id VARCHAR(64) NULL,
    sender_name VARCHAR(100) NOT NULL,
    service_group ENUM('customer_service','account_service','feedback') NOT NULL,
    template_type VARCHAR(50) NOT NULL,
    verified_order_invoice VARCHAR(40) NULL,
    subject VARCHAR(160) NOT NULL,
    status ENUM('open','resolved') NOT NULL DEFAULT 'open',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE chat_messages (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    thread_id VARCHAR(40) NOT NULL,
    sender_role ENUM('customer','staff') NOT NULL,
    sender_name VARCHAR(100) NOT NULL,
    message_text TEXT NOT NULL,
    order_ref_snapshot JSON NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (thread_id) REFERENCES chat_threads(id) ON DELETE CASCADE
);
