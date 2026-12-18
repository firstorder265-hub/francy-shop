const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { hashPassword, verifyPassword, generateSessionToken, SESSION_TTL_MS } = require('./auth');
const {
  DEFAULT_SETTINGS,
  ALLOWED_SETTING_KEYS,
  VALID_ORDER_STATUSES,
  SEED_PRODUCTS,
  normalizePhone10,
  sanitizeProductInput,
  sanitizeCustomerInput,
  toPublicSettings,
} = require('./seed');

const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(__dirname, '..', 'data');
const DB_PATH = path.join(DATA_DIR, 'store.db');

let db = null;

function ensureDb() {
  if (db) return db;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  db = new DatabaseSync(DB_PATH);

  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS admin_users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      admin_id INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      FOREIGN KEY (admin_id) REFERENCES admin_users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'Men',
      price INTEGER NOT NULL,
      mrp INTEGER NOT NULL,
      description TEXT DEFAULT '',
      fabric TEXT DEFAULT '',
      color TEXT DEFAULT '',
      sizes_json TEXT NOT NULL DEFAULT '["S","M","L","XL"]',
      images_json TEXT NOT NULL DEFAULT '[]',
      badge TEXT DEFAULT '',
      in_stock INTEGER NOT NULL DEFAULT 1,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS customers (
      phone TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      pincode TEXT NOT NULL,
      address TEXT NOT NULL,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_code TEXT UNIQUE NOT NULL,
      customer_name TEXT NOT NULL,
      customer_phone TEXT NOT NULL,
      customer_pincode TEXT NOT NULL,
      customer_address TEXT NOT NULL,
      items_json TEXT NOT NULL,
      subtotal INTEGER NOT NULL,
      delivery_charge INTEGER NOT NULL DEFAULT 0,
      total_amount INTEGER NOT NULL,
      payment_method TEXT NOT NULL DEFAULT 'COD',
      status TEXT NOT NULL DEFAULT 'Pending',
      admin_note TEXT DEFAULT '',
      whatsapp_status TEXT DEFAULT 'ready',
      telegram_sent INTEGER NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
  `);

  const orderCols = db.prepare('PRAGMA table_info(orders)').all().map((c) => c.name);
  if (!orderCols.includes('telegram_sent')) {
    db.exec('ALTER TABLE orders ADD COLUMN telegram_sent INTEGER NOT NULL DEFAULT 0');
  }

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_products_active_id ON products (is_active, id DESC);
    CREATE INDEX IF NOT EXISTS idx_products_category ON products (category);
    CREATE INDEX IF NOT EXISTS idx_products_price ON products (price);
  `);

  const insertSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
    insertSetting.run(k, String(v));
  }

  const adminRow = db.prepare('SELECT id FROM admin_users LIMIT 1').get();
  if (!adminRow) {
    const username = String(process.env.ADMIN_USERNAME || 'admin').trim() || 'admin';
    const password = String(process.env.ADMIN_PASSWORD || 'admin123');
    db.prepare('INSERT INTO admin_users (username, password_hash) VALUES (?, ?)').run(
      username,
      hashPassword(password)
    );
  }

  const seededFlag = db.prepare("SELECT value FROM settings WHERE key = 'initial_products_seeded'").get();
  const productCount = db.prepare('SELECT COUNT(*) AS cnt FROM products').get().cnt;
  if (!seededFlag && productCount === 0) {
    const insertProduct = db.prepare(`
      INSERT INTO products (title, category, price, mrp, description, fabric, color, sizes_json, images_json, badge, in_stock, is_active)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1)
    `);
    for (const p of SEED_PRODUCTS) {
      insertProduct.run(
        p.title,
        p.category,
        p.price,
        p.mrp,
        p.description,
        p.fabric,
        p.color,
        JSON.stringify(p.sizes),
        JSON.stringify(p.images),
        p.badge
      );
    }
    insertSetting.run('initial_products_seeded', '1');
  }

  return db;
}

async function initDb() {
  ensureDb();
  return true;
}

function getDbEngine() {
  return 'sqlite';
}

function safeJsonParse(str, fallback) {
  try {
    const parsed = JSON.parse(str);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function hydrateProduct(row) {
  if (!row) return null;
  const sizes = safeJsonParse(row.sizes_json, ['S', 'M', 'L', 'XL']);
  const images = safeJsonParse(row.images_json, []);
  const price = Number(row.price) || 0;
  const mrp = Math.max(Number(row.mrp) || price, price);
  const discountPercent = mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0;

  return {
    id: Number(row.id),
    title: row.title,
    category: row.category,
    price,
    mrp,
    discountPercent,
    description: row.description || '',
    fabric: row.fabric || '',
    color: row.color || '',
    sizes: Array.isArray(sizes) && sizes.length > 0 ? sizes : ['Free Size'],
    images: Array.isArray(images) ? images : [],
    badge: row.badge || '',
    in_stock: Boolean(row.in_stock),
    is_active: Boolean(row.is_active),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function hydrateOrder(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    order_code: row.order_code,
    customer_name: row.customer_name,
    customer_phone: row.customer_phone,
    customer_pincode: row.customer_pincode,
    customer_address: row.customer_address,
    items: safeJsonParse(row.items_json, []),
    subtotal: Number(row.subtotal) || 0,
    delivery_charge: Number(row.delivery_charge) || 0,
    total_amount: Number(row.total_amount) || 0,
    payment_method: row.payment_method || 'COD',
    status: row.status || 'Pending',
    admin_note: row.admin_note || '',
    whatsapp_status: row.whatsapp_status || 'ready',
    telegram_sent: Boolean(row.telegram_sent),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

async function getSettings() {
  const rows = ensureDb().prepare('SELECT key, value FROM settings').all();
  const out = { ...DEFAULT_SETTINGS };
  for (const row of rows) out[row.key] = row.value;
  return out;
}

async function getPublicSettings() {
  return toPublicSettings(await getSettings());
}

async function updateSettings(updates) {
  const stmt = ensureDb().prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  );
  for (const key of ALLOWED_SETTING_KEYS) {
    if (Object.prototype.hasOwnProperty.call(updates, key) && updates[key] !== undefined && updates[key] !== null) {
      stmt.run(key, String(updates[key]).trim());
    }
  }
  return getSettings();
}

async function verifyAdminLogin(username, password) {
  const user = ensureDb()
    .prepare('SELECT id, username, password_hash FROM admin_users WHERE LOWER(username) = LOWER(?)')
    .get(String(username || '').trim());
  if (!user) return null;
  if (!verifyPassword(password, user.password_hash)) return null;
  return { id: Number(user.id), username: user.username };
}

async function createSession(adminId) {
  ensureDb().prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
  const token = generateSessionToken();
  const expiresAt = Date.now() + SESSION_TTL_MS;
  ensureDb().prepare('INSERT INTO sessions (token, admin_id, expires_at) VALUES (?, ?, ?)').run(token, adminId, expiresAt);
  return { token, expiresAt };
}

async function getSessionAdmin(token) {
  if (!token) return null;
  const row = ensureDb()
    .prepare(`
      SELECT s.token, s.expires_at, u.id, u.username
      FROM sessions s
      JOIN admin_users u ON u.id = s.admin_id
      WHERE s.token = ?
    `)
    .get(token);
  if (!row) return null;
  if (Number(row.expires_at) < Date.now()) {
    ensureDb().prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return null;
  }
  return { id: Number(row.id), username: row.username };
}

async function deleteSession(token) {
  if (!token) return;
  ensureDb().prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

async function changeAdminPassword(adminId, currentPassword, newPassword) {
  const user = ensureDb().prepare('SELECT id, password_hash FROM admin_users WHERE id = ?').get(adminId);
  if (!user) throw new Error('Admin account not found.');
  if (!verifyPassword(currentPassword, user.password_hash)) {
    throw new Error('Current password is incorrect.');
  }
  if (!newPassword || String(newPassword).length < 6) {
    throw new Error('New password must be at least 6 characters.');
  }
  ensureDb().prepare('UPDATE admin_users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), adminId);
  return true;
}

function buildProductWhere({ includeInactive = false, category = '', search = '' } = {}) {
  const where = [];
  const params = [];
  if (!includeInactive) where.push('is_active = 1');
  if (category && category !== 'All') {
    where.push('LOWER(category) = LOWER(?)');
    params.push(category);
  }
  if (search && search.trim()) {
    where.push('(LOWER(title) LIKE ? OR LOWER(description) LIKE ? OR LOWER(category) LIKE ? OR LOWER(color) LIKE ? OR LOWER(fabric) LIKE ?)');
    const q = `%${search.trim().toLowerCase()}%`;
    params.push(q, q, q, q, q);
  }
  return { clause: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
}

async function countProducts(opts = {}) {
  const { clause, params } = buildProductWhere(opts);
  const row = ensureDb().prepare(`SELECT COUNT(*) AS cnt FROM products ${clause}`).get(...params);
  return Number(row && row.cnt) || 0;
}

async function getActiveCategories() {
  const rows = ensureDb()
    .prepare("SELECT DISTINCT category FROM products WHERE is_active = 1 AND category != '' ORDER BY category ASC")
    .all();
  return ['All', ...rows.map((r) => r.category)];
}

async function listProducts({ includeInactive = false, category = '', search = '', sort = 'newest', limit = 0, offset = 0 } = {}) {
  const { clause, params } = buildProductWhere({ includeInactive, category, search });
  let orderBy = 'id DESC';
  if (sort === 'price_asc') orderBy = 'price ASC, id DESC';
  else if (sort === 'price_desc') orderBy = 'price DESC, id DESC';
  else if (sort === 'discount') orderBy = '(mrp - price) * 1.0 / MAX(mrp, 1) DESC, id DESC';

  const lim = Math.max(0, Math.min(200, Math.floor(Number(limit) || 0)));
  const off = Math.max(0, Math.floor(Number(offset) || 0));
  const pageSql = lim > 0 ? ' LIMIT ? OFFSET ?' : '';
  const allParams = lim > 0 ? [...params, lim, off] : params;

  return ensureDb().prepare(`SELECT * FROM products ${clause} ORDER BY ${orderBy}${pageSql}`).all(...allParams).map(hydrateProduct);
}

async function getProductById(id) {
  return hydrateProduct(ensureDb().prepare('SELECT * FROM products WHERE id = ?').get(Number(id)));
}

async function createProduct(data) {
  const clean = sanitizeProductInput(data);
  const res = ensureDb()
    .prepare(`
      INSERT INTO products (title, category, price, mrp, description, fabric, color, sizes_json, images_json, badge, in_stock, is_active)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      clean.title,
      clean.category,
      clean.price,
      clean.mrp,
      clean.description,
      clean.fabric,
      clean.color,
      JSON.stringify(clean.sizes),
      JSON.stringify(clean.images),
      clean.badge,
      clean.in_stock ? 1 : 0,
      clean.is_active ? 1 : 0
    );
  return getProductById(res.lastInsertRowid);
}

async function updateProduct(id, data) {
  const existing = await getProductById(id);
  if (!existing) throw new Error('Product not found.');
  const clean = sanitizeProductInput({ ...existing, ...data });
  ensureDb()
    .prepare(`
      UPDATE products
      SET title = ?, category = ?, price = ?, mrp = ?, description = ?, fabric = ?, color = ?,
          sizes_json = ?, images_json = ?, badge = ?, in_stock = ?, is_active = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `)
    .run(
      clean.title,
      clean.category,
      clean.price,
      clean.mrp,
      clean.description,
      clean.fabric,
      clean.color,
      JSON.stringify(clean.sizes),
      JSON.stringify(clean.images),
      clean.badge,
      clean.in_stock ? 1 : 0,
      clean.is_active ? 1 : 0,
      Number(id)
    );
  return getProductById(id);
}

async function deleteProduct(id) {
  return ensureDb().prepare('DELETE FROM products WHERE id = ?').run(Number(id)).changes > 0;
}

async function deleteAllProducts() {
  return ensureDb().prepare('DELETE FROM products').run().changes;
}

async function getCustomerByPhone(rawPhone) {
  const phone = normalizePhone10(rawPhone);
  if (!phone) return null;
  const row = ensureDb().prepare('SELECT phone, name, pincode, address, updated_at FROM customers WHERE phone = ?').get(phone);
  return row ? { ...row } : null;
}

async function upsertCustomer(input) {
  const clean = sanitizeCustomerInput(input);
  ensureDb()
    .prepare(`
      INSERT INTO customers (phone, name, pincode, address, updated_at)
      VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(phone) DO UPDATE SET
        name = excluded.name,
        pincode = excluded.pincode,
        address = excluded.address,
        updated_at = CURRENT_TIMESTAMP
    `)
    .run(clean.phone, clean.name, clean.pincode, clean.address);
  return getCustomerByPhone(clean.phone);
}

async function listCustomers() {
  const rows = ensureDb()
    .prepare(`
      SELECT c.phone, c.name, c.pincode, c.address, c.updated_at,
             COUNT(o.id) AS order_count,
             COALESCE(SUM(CASE WHEN o.status != 'Cancelled' THEN o.total_amount ELSE 0 END), 0) AS total_spent
      FROM customers c
      LEFT JOIN orders o ON o.customer_phone = c.phone
      GROUP BY c.phone
      ORDER BY c.updated_at DESC
    `)
    .all();
  return rows.map((r) => ({
    phone: r.phone,
    name: r.name,
    pincode: r.pincode,
    address: r.address,
    updated_at: r.updated_at,
    order_count: Number(r.order_count) || 0,
    total_spent: Number(r.total_spent) || 0,
  }));
}

async function deleteCustomer(rawPhone) {
  const phone = normalizePhone10(rawPhone);
  if (!phone) return false;
  return ensureDb().prepare('DELETE FROM customers WHERE phone = ?').run(phone).changes > 0;
}

async function createOrder({ customer_name, customer_phone, customer_pincode, customer_address, items }) {
  const savedCustomer = await upsertCustomer({
    phone: customer_phone,
    name: customer_name,
    pincode: customer_pincode,
    address: customer_address,
  });
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error('Your shopping bag is empty. Please add at least one product.');
  }

  const verifiedItems = [];
  let subtotal = 0;

  for (const item of items) {
    const product = await getProductById(item.productId || item.id);
    if (!product || !product.is_active) throw new Error('One of the selected products is no longer available.');
    if (!product.in_stock) throw new Error(`"${product.title}" is currently out of stock.`);
    const size = String(item.size || '').trim();
    if (!size || !product.sizes.includes(size)) throw new Error(`Please select a valid size for "${product.title}".`);
    const qty = Math.max(1, Math.min(20, Math.round(Number(item.qty) || 1)));
    subtotal += product.price * qty;

    verifiedItems.push({
      productId: product.id,
      title: product.title,
      category: product.category,
      size,
      qty,
      price: product.price,
      mrp: product.mrp,
      image: product.images[0] || '',
    });
  }

  const settings = await getPublicSettings();
  let deliveryCharge = settings.delivery_charge || 0;
  if (settings.free_delivery_above > 0 && subtotal >= settings.free_delivery_above) deliveryCharge = 0;
  const totalAmount = subtotal + deliveryCharge;

  const lastRow = ensureDb().prepare('SELECT MAX(id) AS maxId FROM orders').get();
  const nextNum = 1001 + (Number(lastRow && lastRow.maxId) || 0);
  const orderCode = `VS-${nextNum}`;

  const res = ensureDb()
    .prepare(`
      INSERT INTO orders (
        order_code, customer_name, customer_phone, customer_pincode, customer_address,
        items_json, subtotal, delivery_charge, total_amount, payment_method, status, whatsapp_status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'COD', 'Pending', 'ready')
    `)
    .run(
      orderCode,
      savedCustomer.name,
      savedCustomer.phone,
      savedCustomer.pincode,
      savedCustomer.address,
      JSON.stringify(verifiedItems),
      subtotal,
      deliveryCharge,
      totalAmount
    );
  return getOrderById(res.lastInsertRowid);
}

async function getOrderById(id) {
  return hydrateOrder(ensureDb().prepare('SELECT * FROM orders WHERE id = ?').get(Number(id)));
}

async function listOrders({ status = '', search = '' } = {}) {
  const where = [];
  const params = [];
  if (status && status !== 'All') {
    where.push('status = ?');
    params.push(status);
  }
  if (search && search.trim()) {
    const q = `%${search.trim().toLowerCase()}%`;
    where.push('(LOWER(order_code) LIKE ? OR LOWER(customer_name) LIKE ? OR customer_phone LIKE ? OR customer_pincode LIKE ? OR LOWER(customer_address) LIKE ?)');
    params.push(q, q, q, q, q);
  }
  return ensureDb()
    .prepare(`SELECT * FROM orders ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY id DESC`)
    .all(...params)
    .map(hydrateOrder);
}

async function updateOrder(id, { status, admin_note, whatsapp_status }) {
  const existing = await getOrderById(id);
  if (!existing) throw new Error('Order not found.');
  const nextStatus = status !== undefined ? String(status).trim() : existing.status;
  if (!VALID_ORDER_STATUSES.includes(nextStatus)) throw new Error('Invalid order status.');
  const nextNote = admin_note !== undefined ? String(admin_note).trim() : existing.admin_note;
  const nextWaStatus = whatsapp_status !== undefined ? String(whatsapp_status).trim() : existing.whatsapp_status;
  ensureDb()
    .prepare('UPDATE orders SET status = ?, admin_note = ?, whatsapp_status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
    .run(nextStatus, nextNote, nextWaStatus, Number(id));
  return getOrderById(id);
}

async function deleteOrder(id) {
  return ensureDb().prepare('DELETE FROM orders WHERE id = ?').run(Number(id)).changes > 0;
}

async function deleteOrdersByIds(ids) {
  const cleanIds = [...new Set((Array.isArray(ids) ? ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  if (cleanIds.length === 0) return 0;
  return ensureDb().prepare(`DELETE FROM orders WHERE id IN (${cleanIds.map(() => '?').join(',')})`).run(...cleanIds).changes;
}

async function deleteAllOrders() {
  return ensureDb().prepare('DELETE FROM orders').run().changes;
}

async function getOrdersByIds(ids) {
  const cleanIds = [...new Set((Array.isArray(ids) ? ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  if (cleanIds.length === 0) return [];
  return ensureDb()
    .prepare(`SELECT * FROM orders WHERE id IN (${cleanIds.map(() => '?').join(',')}) ORDER BY id ASC`)
    .all(...cleanIds)
    .map(hydrateOrder);
}

async function markOrdersTelegramSent(ids) {
  const cleanIds = [...new Set((Array.isArray(ids) ? ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  if (cleanIds.length === 0) return 0;
  return ensureDb()
    .prepare(`UPDATE orders SET telegram_sent = 1, updated_at = CURRENT_TIMESTAMP WHERE id IN (${cleanIds.map(() => '?').join(',')})`)
    .run(...cleanIds).changes;
}

async function getDashboardStats() {
  const productStats = ensureDb()
    .prepare(`
      SELECT
        COUNT(*) AS total_products,
        SUM(CASE WHEN is_active = 1 THEN 1 ELSE 0 END) AS active_products,
        SUM(CASE WHEN in_stock = 0 THEN 1 ELSE 0 END) AS out_of_stock_products
      FROM products
    `)
    .get();
  const orderStats = ensureDb()
    .prepare(`
      SELECT
        COUNT(*) AS total_orders,
        SUM(CASE WHEN status = 'Pending' THEN 1 ELSE 0 END) AS pending_orders,
        SUM(CASE WHEN status = 'Confirmed' THEN 1 ELSE 0 END) AS confirmed_orders,
        SUM(CASE WHEN status IN ('Shipped', 'Out for Delivery') THEN 1 ELSE 0 END) AS in_transit_orders,
        SUM(CASE WHEN status = 'Delivered' THEN 1 ELSE 0 END) AS delivered_orders,
        COALESCE(SUM(CASE WHEN status != 'Cancelled' THEN total_amount ELSE 0 END), 0) AS total_revenue
      FROM orders
    `)
    .get();
  const customerCount = ensureDb().prepare('SELECT COUNT(*) AS cnt FROM customers').get().cnt;
  const recentOrders = ensureDb().prepare('SELECT * FROM orders ORDER BY id DESC LIMIT 6').all().map(hydrateOrder);

  return {
    total_products: Number(productStats.total_products) || 0,
    active_products: Number(productStats.active_products) || 0,
    out_of_stock_products: Number(productStats.out_of_stock_products) || 0,
    total_orders: Number(orderStats.total_orders) || 0,
    pending_orders: Number(orderStats.pending_orders) || 0,
    confirmed_orders: Number(orderStats.confirmed_orders) || 0,
    in_transit_orders: Number(orderStats.in_transit_orders) || 0,
    delivered_orders: Number(orderStats.delivered_orders) || 0,
    total_revenue: Number(orderStats.total_revenue) || 0,
    total_customers: Number(customerCount) || 0,
    recent_orders: recentOrders,
  };
}

async function saveMedia() {
  return null;
}

async function getMedia() {
  return null;
}

module.exports = {
  VALID_ORDER_STATUSES,
  normalizePhone10,
  initDb,
  getDbEngine,
  getSettings,
  getPublicSettings,
  updateSettings,
  verifyAdminLogin,
  createSession,
  getSessionAdmin,
  deleteSession,
  changeAdminPassword,
  listProducts,
  countProducts,
  getActiveCategories,
  getProductById,
  createProduct,
  updateProduct,
  deleteProduct,
  deleteAllProducts,
  getCustomerByPhone,
  upsertCustomer,
  listCustomers,
  deleteCustomer,
  createOrder,
  getOrderById,
  listOrders,
  updateOrder,
  deleteOrder,
  deleteOrdersByIds,
  deleteAllOrders,
  getOrdersByIds,
  markOrdersTelegramSent,
  getDashboardStats,
  saveMedia,
  getMedia,
};
