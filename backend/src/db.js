const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { hashPassword, verifyPassword, generateSessionToken, SESSION_TTL_MS } = require('./auth');

const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(__dirname, '..', 'data');
const DB_PATH = path.join(DATA_DIR, 'store.db');

fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(DB_PATH);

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

// Safe migration for existing databases missing telegram_sent
const orderCols = db.prepare('PRAGMA table_info(orders)').all().map((c) => c.name);
if (!orderCols.includes('telegram_sent')) {
  db.exec('ALTER TABLE orders ADD COLUMN telegram_sent INTEGER NOT NULL DEFAULT 0');
}

// Fast indexes so 5,000 - 100,000+ products load in < 5ms
db.exec(`
  CREATE INDEX IF NOT EXISTS idx_products_active_id ON products (is_active, id DESC);
  CREATE INDEX IF NOT EXISTS idx_products_category ON products (category);
  CREATE INDEX IF NOT EXISTS idx_products_price ON products (price);
`);

const DEFAULT_SETTINGS = {
  store_name: 'Francy Shop',
  store_tagline: 'Curated Contemporary & Ethnic Clothing — 100% Cash on Delivery',
  store_whatsapp: '919876543210',
  store_phone_display: '+91 98765 43210',
  store_address: 'Fashion Avenue, Jaipur, Rajasthan',
  currency_symbol: '₹',
  delivery_charge: '0',
  free_delivery_above: '999',
  announcement_text: '100% Cash on Delivery (COD) Available Across India • Instant WhatsApp Order Confirmation',
  whatsapp_auto_mode: 'wa_link',
  whatsapp_meta_phone_id: '',
  whatsapp_meta_token: '',
  whatsapp_webhook_url: '',
  telegram_bot_token: '',
  telegram_chat_id: '',
  meta_pixel_id: '',
};

const SEED_PRODUCTS = [
  {
    title: 'Sage Oversized Heavyweight Tee',
    category: 'Men',
    price: 799,
    mrp: 1299,
    description: '240 GSM combed cotton oversized drop-shoulder t-shirt with a structured rib collar. Breathable all-day street comfort.',
    fabric: '100% Combed Heavyweight Cotton (240 GSM)',
    color: 'Sage Green',
    sizes: ['S', 'M', 'L', 'XL', 'XXL'],
    images: ['/uploads/sage-oversized-tee.jpg'],
    badge: 'Bestseller',
  },
  {
    title: 'Ivory Rose-Gold Chikankari Kurti Set',
    category: 'Ethnic',
    price: 1899,
    mrp: 2999,
    description: 'Hand-inspired Lucknowi Chikankari embroidered cotton kurti paired with straight embroidered trousers and an airy sheer dupatta.',
    fabric: 'Pure Mulmul Cotton with Zari Detailing',
    color: 'Ivory & Rose Gold',
    sizes: ['XS', 'S', 'M', 'L', 'XL', 'XXL'],
    images: ['/uploads/ivory-chikankari-kurti.jpg'],
    badge: 'Trending',
  },
  {
    title: 'Sand Beige Pure Linen Casual Shirt',
    category: 'Men',
    price: 1399,
    mrp: 2199,
    description: 'Tailored relaxed-fit full-sleeve pure linen shirt crafted for effortless warm-weather elegance with natural mother-of-pearl buttons.',
    fabric: '100% Breathable European-Weave Linen',
    color: 'Sand Beige',
    sizes: ['S', 'M', 'L', 'XL', 'XXL'],
    images: ['/uploads/sand-linen-shirt.jpg'],
    badge: 'New Arrival',
  },
  {
    title: 'Terracotta Block-Print Cotton Co-ord Set',
    category: 'Women',
    price: 1499,
    mrp: 2499,
    description: 'Artisanal Jaipur floral block-print relaxed collared shirt paired with high-waist wide-leg trousers. Soft pre-washed cotton.',
    fabric: '100% Handblock Cotton Cambric',
    color: 'Terracotta Rust',
    sizes: ['XS', 'S', 'M', 'L', 'XL'],
    images: ['/uploads/terracotta-coord-set.jpg'],
    badge: 'New Arrival',
  },
  {
    title: 'Charcoal Washed Relaxed Cargo Denim',
    category: 'Streetwear',
    price: 1699,
    mrp: 2799,
    description: 'Vintage charcoal enzyme-washed relaxed-fit denim engineered with deep gusseted utility cargo pockets and contrast top-stitching.',
    fabric: '12.5 oz Rigid-Stretch Cotton Denim',
    color: 'Washed Charcoal',
    sizes: ['28', '30', '32', '34', '36'],
    images: ['/uploads/charcoal-cargo-denim.jpg'],
    badge: 'Bestseller',
  },
  {
    title: 'Royal Emerald Zari Festive Anarkali Gown',
    category: 'Festive',
    price: 2699,
    mrp: 4499,
    description: 'Floor-grazing flared festive Anarkali gown woven in rich royal emerald with delicate antique gold zari border and matching organza dupatta.',
    fabric: 'Silk-Blend Chanderi with Soft Cotton Lining',
    color: 'Royal Emerald',
    sizes: ['S', 'M', 'L', 'XL', 'XXL'],
    images: ['/uploads/emerald-anarkali-gown.jpg'],
    badge: 'Festive Edit',
  },
  {
    title: 'Peach Coral Floral Anarkali Full Combo',
    category: 'Full Combo',
    price: 5000,
    mrp: 7999,
    description: 'Sunlit Peach Coral floral embroidered flared Anarkali suit combo complete with matching silk-blend bottom and scalloped organza dupatta.',
    fabric: 'Floral Embroidered Silk-Blend',
    color: 'Peach Coral',
    sizes: ['XS', 'S', 'M', 'L', 'XL', 'XXL'],
    images: ['/uploads/combo-peach-coral.jpg'],
    badge: 'Festive Edit',
  },
  {
    title: 'Midnight Navy Velvet-Touch Full Combo',
    category: 'Full Combo',
    price: 5000,
    mrp: 8499,
    description: 'Evening-ready Midnight Navy Blue velvet-touch designer kurti accented with antique gold zari work, matching straight trousers, and gold-edged organza dupatta.',
    fabric: 'Velvet-Touch Silk Blend',
    color: 'Midnight Navy & Gold',
    sizes: ['XS', 'S', 'M', 'L', 'XL', 'XXL'],
    images: ['/uploads/combo-midnight-navy.jpg'],
    badge: 'Full Combo',
  },
  {
    title: 'Mint Pistachio Mirror-Work Full Combo',
    category: 'Full Combo',
    price: 5000,
    mrp: 7999,
    description: 'Fresh Mint Pistachio Green mirror-work and delicate thread-embroidered kurti paired with flared palazzo pants and a matching scalloped sheer dupatta.',
    fabric: 'Breathable Silk-Cotton Blend',
    color: 'Mint Pistachio',
    sizes: ['XS', 'S', 'M', 'L', 'XL', 'XXL'],
    images: ['/uploads/combo-mint-pistachio.jpg'],
    badge: 'New Arrival',
  },
  {
    title: 'Crimson Bridal Red Zardozi Full Combo',
    category: 'Bridal',
    price: 5000,
    mrp: 8999,
    description: 'Statement Crimson Bridal Red festive kurti with heritage gold zardozi embroidery, tailored silk trousers, and a scalloped gold-edged organza dupatta.',
    fabric: 'Festive Tissue Silk-Blend',
    color: 'Crimson Bridal Red',
    sizes: ['XS', 'S', 'M', 'L', 'XL', 'XXL'],
    images: ['/uploads/combo-crimson-bridal-red.jpg'],
    badge: 'Bridal Edit',
  },
  {
    title: 'Pastel Lavender Silver-Zari Full Combo',
    category: 'Ethnic',
    price: 5000,
    mrp: 7799,
    description: 'Elegant Pastel Lavender Lilac chikankari silk kurti featuring silver-zari threadwork, paired with embroidered palazzo pants and a scalloped sheer organza dupatta.',
    fabric: 'Chikankari Mulmul Silk',
    color: 'Pastel Lavender',
    sizes: ['XS', 'S', 'M', 'L', 'XL', 'XXL'],
    images: ['/uploads/combo-pastel-lavender.jpg'],
    badge: 'Trending',
  },
  {
    title: 'Rani Magenta Silk Sharara Full Combo',
    category: 'Festive',
    price: 5000,
    mrp: 8499,
    description: 'Festive Rani Magenta Pink embroidered designer kurti paired with grand flared silk sharara pants and a matching gold-bordered organza dupatta.',
    fabric: 'Pure Silk-Blend & Organza',
    color: 'Rani Magenta Pink',
    sizes: ['XS', 'S', 'M', 'L', 'XL', 'XXL'],
    images: ['/uploads/combo-rani-magenta-sharara.jpg'],
    badge: 'Bestseller',
  },
  {
    title: 'Peacock Teal Zari Women Full Combo',
    category: 'Full Combo',
    price: 5000,
    mrp: 7999,
    description: 'Rich Peacock Teal Blue silk-blend kurti adorned with antique gold zari embroidery, paired with matching embroidered palazzo trousers and a sheer gold-bordered dupatta.',
    fabric: 'Chanderi Silk-Blend',
    color: 'Peacock Teal & Gold',
    sizes: ['XS', 'S', 'M', 'L', 'XL', 'XXL'],
    images: ['/uploads/combo-peacock-teal.jpg'],
    badge: 'Full Combo',
  },
  {
    title: 'Royal Wine Zari Women Full Combo (5 Photos)',
    category: 'Full Combo',
    price: 5000,
    mrp: 7999,
    description: 'Complete 3-Piece Luxury Festive & Wedding Full Outfit Combo: Antique Gold Zari Embroidered Royal Wine Silk-Blend Kurti, matching embroidered straight palazzo bottom, and flowing gold-bordered sheer organza dupatta.',
    fabric: 'Chanderi Silk-Blend & Organza Dupatta',
    color: 'Royal Wine & Gold',
    sizes: ['XS', 'S', 'M', 'L', 'XL', 'XXL'],
    images: [
      '/uploads/women-full-combo-1-front.jpg',
      '/uploads/women-full-combo-2-side.jpg',
      '/uploads/women-full-combo-3-back.jpg',
      '/uploads/women-full-combo-4-detail.jpg',
      '/uploads/women-full-combo-5-pack.jpg',
    ],
    badge: 'Full Combo',
  },
];

function initSeedData() {
  const insertSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
    insertSetting.run(k, String(v));
  }

  const adminRow = db.prepare('SELECT id FROM admin_users LIMIT 1').get();
  if (!adminRow) {
    db.prepare('INSERT INTO admin_users (username, password_hash) VALUES (?, ?)').run(
      'admin',
      hashPassword('admin123')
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
}

initSeedData();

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

function normalizePhone10(phone) {
  const digits = String(phone || '').replace(/\D+/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits;
}

// --- SETTINGS ---
function getSettings() {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const out = { ...DEFAULT_SETTINGS };
  for (const row of rows) {
    out[row.key] = row.value;
  }
  return out;
}

function getPublicSettings() {
  const s = getSettings();
  return {
    store_name: s.store_name,
    store_tagline: s.store_tagline,
    store_whatsapp: s.store_whatsapp,
    store_phone_display: s.store_phone_display,
    store_address: s.store_address,
    currency_symbol: s.currency_symbol,
    delivery_charge: Number(s.delivery_charge) || 0,
    free_delivery_above: Number(s.free_delivery_above) || 0,
    announcement_text: s.announcement_text,
    whatsapp_auto_mode: s.whatsapp_auto_mode || 'wa_link',
    meta_pixel_id: s.meta_pixel_id || '',
  };
}

function updateSettings(updates) {
  const allowed = [
    'store_name',
    'store_tagline',
    'store_whatsapp',
    'store_phone_display',
    'store_address',
    'currency_symbol',
    'delivery_charge',
    'free_delivery_above',
    'announcement_text',
    'whatsapp_auto_mode',
    'whatsapp_meta_phone_id',
    'whatsapp_meta_token',
    'whatsapp_webhook_url',
    'telegram_bot_token',
    'telegram_chat_id',
    'meta_pixel_id',
  ];
  const stmt = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  for (const key of allowed) {
    if (Object.prototype.hasOwnProperty.call(updates, key) && updates[key] !== undefined && updates[key] !== null) {
      stmt.run(key, String(updates[key]).trim());
    }
  }
  return getSettings();
}

// --- AUTH & SESSIONS ---
function verifyAdminLogin(username, password) {
  const user = db.prepare('SELECT id, username, password_hash FROM admin_users WHERE LOWER(username) = LOWER(?)').get(String(username || '').trim());
  if (!user) return null;
  if (!verifyPassword(password, user.password_hash)) return null;
  return { id: Number(user.id), username: user.username };
}

function createSession(adminId) {
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
  const token = generateSessionToken();
  const expiresAt = Date.now() + SESSION_TTL_MS;
  db.prepare('INSERT INTO sessions (token, admin_id, expires_at) VALUES (?, ?, ?)').run(token, adminId, expiresAt);
  return { token, expiresAt };
}

function getSessionAdmin(token) {
  if (!token) return null;
  const row = db
    .prepare(`
      SELECT s.token, s.expires_at, u.id, u.username
      FROM sessions s
      JOIN admin_users u ON u.id = s.admin_id
      WHERE s.token = ?
    `)
    .get(token);
  if (!row) return null;
  if (Number(row.expires_at) < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return null;
  }
  return { id: Number(row.id), username: row.username };
}

function deleteSession(token) {
  if (!token) return;
  db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

function changeAdminPassword(adminId, currentPassword, newPassword) {
  const user = db.prepare('SELECT id, password_hash FROM admin_users WHERE id = ?').get(adminId);
  if (!user) throw new Error('Admin account not found.');
  if (!verifyPassword(currentPassword, user.password_hash)) {
    throw new Error('Current password is incorrect.');
  }
  if (!newPassword || String(newPassword).length < 6) {
    throw new Error('New password must be at least 6 characters.');
  }
  db.prepare('UPDATE admin_users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), adminId);
  return true;
}

// --- PRODUCTS ---
function buildProductWhere({ includeInactive = false, category = '', search = '' } = {}) {
  const where = [];
  const params = [];

  if (!includeInactive) {
    where.push('is_active = 1');
  }
  if (category && category !== 'All') {
    where.push('LOWER(category) = LOWER(?)');
    params.push(category);
  }
  if (search && search.trim()) {
    where.push('(LOWER(title) LIKE ? OR LOWER(description) LIKE ? OR LOWER(category) LIKE ? OR LOWER(color) LIKE ? OR LOWER(fabric) LIKE ?)');
    const q = `%${search.trim().toLowerCase()}%`;
    params.push(q, q, q, q, q);
  }

  return {
    clause: where.length ? `WHERE ${where.join(' AND ')}` : '',
    params,
  };
}

function countProducts(opts = {}) {
  const { clause, params } = buildProductWhere(opts);
  const row = db.prepare(`SELECT COUNT(*) AS cnt FROM products ${clause}`).get(...params);
  return Number(row && row.cnt) || 0;
}

function getActiveCategories() {
  const rows = db
    .prepare("SELECT DISTINCT category FROM products WHERE is_active = 1 AND category != '' ORDER BY category ASC")
    .all();
  return ['All', ...rows.map((r) => r.category)];
}

function listProducts({ includeInactive = false, category = '', search = '', sort = 'newest', limit = 0, offset = 0 } = {}) {
  const { clause, params } = buildProductWhere({ includeInactive, category, search });

  let orderBy = 'id DESC';
  if (sort === 'price_asc') orderBy = 'price ASC, id DESC';
  else if (sort === 'price_desc') orderBy = 'price DESC, id DESC';
  else if (sort === 'discount') orderBy = '(mrp - price) * 1.0 / MAX(mrp, 1) DESC, id DESC';

  const lim = Math.max(0, Math.min(200, Math.floor(Number(limit) || 0)));
  const off = Math.max(0, Math.floor(Number(offset) || 0));
  const pageSql = lim > 0 ? ' LIMIT ? OFFSET ?' : '';
  const allParams = lim > 0 ? [...params, lim, off] : params;

  const sql = `SELECT * FROM products ${clause} ORDER BY ${orderBy}${pageSql}`;
  return db.prepare(sql).all(...allParams).map(hydrateProduct);
}

function getProductById(id) {
  const row = db.prepare('SELECT * FROM products WHERE id = ?').get(Number(id));
  return hydrateProduct(row);
}

function sanitizeProductInput(data) {
  const title = String(data.title || '').trim();
  if (!title) throw new Error('Product name is required.');

  const category = String(data.category || 'Men').trim() || 'Men';
  const price = Math.round(Number(data.price));
  if (!Number.isFinite(price) || price <= 0) throw new Error('Valid selling price is required.');

  const mrpRaw = Math.round(Number(data.mrp));
  const mrp = Number.isFinite(mrpRaw) && mrpRaw >= price ? mrpRaw : price;

  let sizes = [];
  if (Array.isArray(data.sizes)) {
    sizes = data.sizes.map((s) => String(s).trim()).filter(Boolean);
  } else if (typeof data.sizes === 'string') {
    sizes = data.sizes
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  if (sizes.length === 0) {
    throw new Error('Please select at least one size (e.g., S, M, L, XL).');
  }
  sizes = [...new Set(sizes)];

  let images = [];
  if (Array.isArray(data.images)) {
    images = data.images.map((u) => String(u).trim()).filter(Boolean);
  } else if (typeof data.images === 'string' && data.images.trim()) {
    images = [data.images.trim()];
  }
  if (images.length === 0) {
    throw new Error('Please upload at least one product image.');
  }

  return {
    title,
    category,
    price,
    mrp,
    description: String(data.description || '').trim(),
    fabric: String(data.fabric || '').trim(),
    color: String(data.color || '').trim(),
    sizes_json: JSON.stringify(sizes),
    images_json: JSON.stringify(images),
    badge: String(data.badge || '').trim(),
    in_stock: data.in_stock === false || data.in_stock === 0 ? 0 : 1,
    is_active: data.is_active === false || data.is_active === 0 ? 0 : 1,
  };
}

function createProduct(data) {
  const clean = sanitizeProductInput(data);
  const res = db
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
      clean.sizes_json,
      clean.images_json,
      clean.badge,
      clean.in_stock,
      clean.is_active
    );
  return getProductById(res.lastInsertRowid);
}

function updateProduct(id, data) {
  const existing = getProductById(id);
  if (!existing) throw new Error('Product not found.');
  const clean = sanitizeProductInput({
    ...existing,
    ...data,
  });
  db.prepare(`
    UPDATE products
    SET title = ?, category = ?, price = ?, mrp = ?, description = ?, fabric = ?, color = ?,
        sizes_json = ?, images_json = ?, badge = ?, in_stock = ?, is_active = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    clean.title,
    clean.category,
    clean.price,
    clean.mrp,
    clean.description,
    clean.fabric,
    clean.color,
    clean.sizes_json,
    clean.images_json,
    clean.badge,
    clean.in_stock,
    clean.is_active,
    Number(id)
  );
  return getProductById(id);
}

function deleteProduct(id) {
  const res = db.prepare('DELETE FROM products WHERE id = ?').run(Number(id));
  return res.changes > 0;
}

function deleteAllProducts() {
  const res = db.prepare('DELETE FROM products').run();
  return res.changes;
}

// --- CUSTOMERS (SAVED ADDRESSES) ---
function getCustomerByPhone(rawPhone) {
  const phone = normalizePhone10(rawPhone);
  if (!phone) return null;
  const row = db.prepare('SELECT phone, name, pincode, address, updated_at FROM customers WHERE phone = ?').get(phone);
  return row ? { ...row } : null;
}

function upsertCustomer({ phone, name, pincode, address }) {
  const cleanPhone = normalizePhone10(phone);
  const cleanName = String(name || '').trim();
  const cleanPincode = String(pincode || '').replace(/\D+/g, '');
  const cleanAddress = String(address || '').trim();

  if (!/^\d{10}$/.test(cleanPhone)) {
    throw new Error('Please enter a valid 10-digit mobile number.');
  }
  if (cleanName.length < 2) {
    throw new Error('Please enter your full name.');
  }
  if (!/^\d{6}$/.test(cleanPincode)) {
    throw new Error('Please enter a valid 6-digit pincode.');
  }
  if (cleanAddress.length < 6) {
    throw new Error('Please enter your complete delivery address.');
  }

  db.prepare(`
    INSERT INTO customers (phone, name, pincode, address, updated_at)
    VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(phone) DO UPDATE SET
      name = excluded.name,
      pincode = excluded.pincode,
      address = excluded.address,
      updated_at = CURRENT_TIMESTAMP
  `).run(cleanPhone, cleanName, cleanPincode, cleanAddress);

  return getCustomerByPhone(cleanPhone);
}

function listCustomers() {
  const rows = db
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

function deleteCustomer(rawPhone) {
  const phone = normalizePhone10(rawPhone);
  if (!phone) return false;
  const res = db.prepare('DELETE FROM customers WHERE phone = ?').run(phone);
  return res.changes > 0;
}

// --- ORDERS (100% CASH ON DELIVERY) ---
function createOrder({ customer_name, customer_phone, customer_pincode, customer_address, items }) {
  const savedCustomer = upsertCustomer({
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
    const product = getProductById(item.productId || item.id);
    if (!product || !product.is_active) {
      throw new Error(`One of the selected products is no longer available.`);
    }
    if (!product.in_stock) {
      throw new Error(`"${product.title}" is currently out of stock.`);
    }
    const size = String(item.size || '').trim();
    if (!size || !product.sizes.includes(size)) {
      throw new Error(`Please select a valid size for "${product.title}".`);
    }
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

  const settings = getPublicSettings();
  let deliveryCharge = settings.delivery_charge || 0;
  if (settings.free_delivery_above > 0 && subtotal >= settings.free_delivery_above) {
    deliveryCharge = 0;
  }
  const totalAmount = subtotal + deliveryCharge;

  const lastRow = db.prepare('SELECT MAX(id) AS maxId FROM orders').get();
  const nextNum = 1001 + (Number(lastRow && lastRow.maxId) || 0);
  const orderCode = `VS-${nextNum}`;

  const res = db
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

function getOrderById(id) {
  const row = db.prepare('SELECT * FROM orders WHERE id = ?').get(Number(id));
  return hydrateOrder(row);
}

function listOrders({ status = '', search = '' } = {}) {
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

  const sql = `SELECT * FROM orders ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY id DESC`;
  return db.prepare(sql).all(...params).map(hydrateOrder);
}

const VALID_ORDER_STATUSES = ['Pending', 'Confirmed', 'Shipped', 'Out for Delivery', 'Delivered', 'Cancelled'];

function updateOrder(id, { status, admin_note, whatsapp_status }) {
  const existing = getOrderById(id);
  if (!existing) throw new Error('Order not found.');

  const nextStatus = status !== undefined ? String(status).trim() : existing.status;
  if (!VALID_ORDER_STATUSES.includes(nextStatus)) {
    throw new Error('Invalid order status.');
  }
  const nextNote = admin_note !== undefined ? String(admin_note).trim() : existing.admin_note;
  const nextWaStatus = whatsapp_status !== undefined ? String(whatsapp_status).trim() : existing.whatsapp_status;

  db.prepare(`
    UPDATE orders
    SET status = ?, admin_note = ?, whatsapp_status = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(nextStatus, nextNote, nextWaStatus, Number(id));

  return getOrderById(id);
}

function deleteOrder(id) {
  const res = db.prepare('DELETE FROM orders WHERE id = ?').run(Number(id));
  return res.changes > 0;
}

function deleteOrdersByIds(ids) {
  const cleanIds = [...new Set((Array.isArray(ids) ? ids : []).map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0))];
  if (cleanIds.length === 0) return 0;
  const placeholders = cleanIds.map(() => '?').join(',');
  const res = db.prepare(`DELETE FROM orders WHERE id IN (${placeholders})`).run(...cleanIds);
  return res.changes;
}

function deleteAllOrders() {
  const res = db.prepare('DELETE FROM orders').run();
  return res.changes;
}

function getOrdersByIds(ids) {
  const cleanIds = [...new Set((Array.isArray(ids) ? ids : []).map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0))];
  if (cleanIds.length === 0) return [];
  const placeholders = cleanIds.map(() => '?').join(',');
  const rows = db
    .prepare(`SELECT * FROM orders WHERE id IN (${placeholders}) ORDER BY id ASC`)
    .all(...cleanIds);
  return rows.map(hydrateOrder);
}

function markOrdersTelegramSent(ids) {
  const cleanIds = [...new Set((Array.isArray(ids) ? ids : []).map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0))];
  if (cleanIds.length === 0) return 0;
  const placeholders = cleanIds.map(() => '?').join(',');
  const res = db
    .prepare(`UPDATE orders SET telegram_sent = 1, updated_at = CURRENT_TIMESTAMP WHERE id IN (${placeholders})`)
    .run(...cleanIds);
  return res.changes;
}

function getDashboardStats() {
  const productStats = db
    .prepare(`
      SELECT
        COUNT(*) AS total_products,
        SUM(CASE WHEN is_active = 1 THEN 1 ELSE 0 END) AS active_products,
        SUM(CASE WHEN in_stock = 0 THEN 1 ELSE 0 END) AS out_of_stock_products
      FROM products
    `)
    .get();

  const orderStats = db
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

  const customerCount = db.prepare('SELECT COUNT(*) AS cnt FROM customers').get().cnt;
  const recentOrders = db.prepare('SELECT * FROM orders ORDER BY id DESC LIMIT 6').all().map(hydrateOrder);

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

module.exports = {
  VALID_ORDER_STATUSES,
  normalizePhone10,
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
};
