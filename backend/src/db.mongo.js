const { MongoClient, Binary } = require('mongodb');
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

let client = null;
let database = null;

function cols() {
  if (!database) throw new Error('MongoDB is not initialized yet.');
  return {
    settings: database.collection('settings'),
    adminUsers: database.collection('admin_users'),
    sessions: database.collection('sessions'),
    products: database.collection('products'),
    customers: database.collection('customers'),
    orders: database.collection('orders'),
    counters: database.collection('counters'),
    media: database.collection('media'),
  };
}

async function nextSeq(name) {
  const res = await cols().counters.findOneAndUpdate(
    { _id: name },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: 'after' }
  );
  return Number(res && res.seq) || 1;
}

function nowIso() {
  return new Date().toISOString().replace('T', ' ').slice(0, 19);
}

function hydrateProduct(doc) {
  if (!doc) return null;
  const price = Number(doc.price) || 0;
  const mrp = Math.max(Number(doc.mrp) || price, price);
  const discountPercent = mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0;
  const sizes = Array.isArray(doc.sizes) && doc.sizes.length ? doc.sizes : ['Free Size'];
  const images = Array.isArray(doc.images) ? doc.images : [];
  return {
    id: Number(doc.id),
    title: doc.title,
    category: doc.category,
    price,
    mrp,
    discountPercent,
    description: doc.description || '',
    fabric: doc.fabric || '',
    color: doc.color || '',
    sizes,
    images,
    badge: doc.badge || '',
    in_stock: Boolean(doc.in_stock),
    is_active: Boolean(doc.is_active),
    created_at: doc.created_at || '',
    updated_at: doc.updated_at || '',
  };
}

function hydrateOrder(doc) {
  if (!doc) return null;
  return {
    id: Number(doc.id),
    order_code: doc.order_code,
    customer_name: doc.customer_name,
    customer_phone: doc.customer_phone,
    customer_pincode: doc.customer_pincode,
    customer_address: doc.customer_address,
    items: Array.isArray(doc.items) ? doc.items : [],
    subtotal: Number(doc.subtotal) || 0,
    delivery_charge: Number(doc.delivery_charge) || 0,
    total_amount: Number(doc.total_amount) || 0,
    payment_method: doc.payment_method || 'COD',
    status: doc.status || 'Pending',
    admin_note: doc.admin_note || '',
    whatsapp_status: doc.whatsapp_status || 'ready',
    telegram_sent: Boolean(doc.telegram_sent),
    created_at: doc.created_at || '',
    updated_at: doc.updated_at || '',
  };
}

async function initDb() {
  const uri = String(process.env.MONGODB_URI || '').trim();
  if (!uri) throw new Error('MONGODB_URI is required for MongoDB mode.');

  client = new MongoClient(uri, {
    serverSelectionTimeoutMS: 12000,
  });
  await client.connect();

  const dbName = String(process.env.MONGODB_DB_NAME || '').trim();
  database = dbName ? client.db(dbName) : client.db();

  const c = cols();
  await Promise.all([
    c.products.createIndex({ id: 1 }, { unique: true }),
    c.products.createIndex({ is_active: 1, id: -1 }),
    c.products.createIndex({ category: 1 }),
    c.products.createIndex({ price: 1 }),
    c.orders.createIndex({ id: 1 }, { unique: true }),
    c.orders.createIndex({ order_code: 1 }, { unique: true }),
    c.orders.createIndex({ customer_phone: 1 }),
    c.customers.createIndex({ phone: 1 }, { unique: true }),
    c.sessions.createIndex({ token: 1 }, { unique: true }),
    c.sessions.createIndex({ expires_at: 1 }),
    c.media.createIndex({ filename: 1 }, { unique: true }),
  ]);

  // Seed default settings
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
    await c.settings.updateOne(
      { _id: k },
      { $setOnInsert: { _id: k, value: String(v) } },
      { upsert: true }
    );
  }

  // Seed default admin user (supports optional ADMIN_USERNAME / ADMIN_PASSWORD env overrides)
  const adminCount = await c.adminUsers.countDocuments();
  if (adminCount === 0) {
    const adminId = await nextSeq('admin_users');
    const username = String(process.env.ADMIN_USERNAME || 'admin').trim() || 'admin';
    const password = String(process.env.ADMIN_PASSWORD || 'admin123');
    await c.adminUsers.insertOne({
      id: adminId,
      username,
      username_lower: username.toLowerCase(),
      password_hash: hashPassword(password),
      created_at: nowIso(),
    });
  }

  // Seed initial starter fashion catalog once
  const seededFlag = await c.settings.findOne({ _id: 'initial_products_seeded' });
  const prodCount = await c.products.countDocuments();
  if (!seededFlag && prodCount === 0) {
    const now = nowIso();
    for (const p of SEED_PRODUCTS) {
      const id = await nextSeq('products');
      await c.products.insertOne({
        id,
        title: p.title,
        category: p.category,
        price: p.price,
        mrp: p.mrp,
        description: p.description,
        fabric: p.fabric,
        color: p.color,
        sizes: p.sizes,
        images: p.images,
        badge: p.badge,
        in_stock: true,
        is_active: true,
        created_at: now,
        updated_at: now,
      });
    }
    await c.settings.updateOne(
      { _id: 'initial_products_seeded' },
      { $set: { value: '1' } },
      { upsert: true }
    );
  }

  return true;
}

function getDbEngine() {
  return 'mongodb';
}

// --- SETTINGS ---
async function getSettings() {
  const docs = await cols().settings.find({}).toArray();
  const out = { ...DEFAULT_SETTINGS };
  for (const d of docs) {
    out[d._id] = d.value;
  }
  return out;
}

async function getPublicSettings() {
  return toPublicSettings(await getSettings());
}

async function updateSettings(updates) {
  const c = cols().settings;
  for (const key of ALLOWED_SETTING_KEYS) {
    if (Object.prototype.hasOwnProperty.call(updates, key) && updates[key] !== undefined && updates[key] !== null) {
      await c.updateOne(
        { _id: key },
        { $set: { value: String(updates[key]).trim() } },
        { upsert: true }
      );
    }
  }
  return getSettings();
}

// --- AUTH & SESSIONS ---
async function verifyAdminLogin(username, password) {
  const lower = String(username || '').trim().toLowerCase();
  if (!lower) return null;
  const user = await cols().adminUsers.findOne({ username_lower: lower });
  if (!user) return null;
  if (!verifyPassword(password, user.password_hash)) return null;
  return { id: Number(user.id), username: user.username };
}

async function createSession(adminId) {
  await cols().sessions.deleteMany({ expires_at: { $lt: Date.now() } });
  const token = generateSessionToken();
  const expiresAt = Date.now() + SESSION_TTL_MS;
  await cols().sessions.insertOne({ token, admin_id: Number(adminId), expires_at: expiresAt });
  return { token, expiresAt };
}

async function getSessionAdmin(token) {
  if (!token) return null;
  const sess = await cols().sessions.findOne({ token });
  if (!sess) return null;
  if (Number(sess.expires_at) < Date.now()) {
    await cols().sessions.deleteOne({ token });
    return null;
  }
  const user = await cols().adminUsers.findOne({ id: Number(sess.admin_id) });
  if (!user) return null;
  return { id: Number(user.id), username: user.username };
}

async function deleteSession(token) {
  if (!token) return;
  await cols().sessions.deleteOne({ token });
}

async function changeAdminPassword(adminId, currentPassword, newPassword) {
  const user = await cols().adminUsers.findOne({ id: Number(adminId) });
  if (!user) throw new Error('Admin account not found.');
  if (!verifyPassword(currentPassword, user.password_hash)) {
    throw new Error('Current password is incorrect.');
  }
  if (!newPassword || String(newPassword).length < 6) {
    throw new Error('New password must be at least 6 characters.');
  }
  await cols().adminUsers.updateOne(
    { id: Number(adminId) },
    { $set: { password_hash: hashPassword(newPassword) } }
  );
  return true;
}

// --- PRODUCTS ---
function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildProductFilter({ includeInactive = false, category = '', search = '' } = {}) {
  const filter = {};
  if (!includeInactive) {
    filter.is_active = true;
  }
  if (category && category !== 'All') {
    filter.category = { $regex: new RegExp(`^${escapeRegex(category)}$`, 'i') };
  }
  if (search && search.trim()) {
    const rx = new RegExp(escapeRegex(search.trim()), 'i');
    filter.$or = [
      { title: rx },
      { description: rx },
      { category: rx },
      { color: rx },
      { fabric: rx },
    ];
  }
  return filter;
}

async function countProducts(opts = {}) {
  return cols().products.countDocuments(buildProductFilter(opts));
}

async function getActiveCategories() {
  const list = await cols().products.distinct('category', { is_active: true, category: { $ne: '' } });
  list.sort((a, b) => String(a).localeCompare(String(b)));
  return ['All', ...list];
}

async function listProducts({ includeInactive = false, category = '', search = '', sort = 'newest', limit = 0, offset = 0 } = {}) {
  const filter = buildProductFilter({ includeInactive, category, search });
  const lim = Math.max(0, Math.min(200, Math.floor(Number(limit) || 0)));
  const off = Math.max(0, Math.floor(Number(offset) || 0));

  if (sort === 'discount') {
    const pipeline = [
      { $match: filter },
      {
        $addFields: {
          _disc: {
            $divide: [{ $subtract: ['$mrp', '$price'] }, { $max: ['$mrp', 1] }],
          },
        },
      },
      { $sort: { _disc: -1, id: -1 } },
      ...(off > 0 ? [{ $skip: off }] : []),
      ...(lim > 0 ? [{ $limit: lim }] : []),
    ];
    const rows = await cols().products.aggregate(pipeline).toArray();
    return rows.map(hydrateProduct);
  }

  let sortObj = { id: -1 };
  if (sort === 'price_asc') sortObj = { price: 1, id: -1 };
  else if (sort === 'price_desc') sortObj = { price: -1, id: -1 };

  let cursor = cols().products.find(filter).sort(sortObj);
  if (off > 0) cursor = cursor.skip(off);
  if (lim > 0) cursor = cursor.limit(lim);

  const rows = await cursor.toArray();
  return rows.map(hydrateProduct);
}

async function getProductById(id) {
  const doc = await cols().products.findOne({ id: Number(id) });
  return hydrateProduct(doc);
}

async function createProduct(data) {
  const clean = sanitizeProductInput(data);
  const id = await nextSeq('products');
  const now = nowIso();
  const doc = {
    id,
    ...clean,
    created_at: now,
    updated_at: now,
  };
  await cols().products.insertOne(doc);
  return hydrateProduct(doc);
}

async function updateProduct(id, data) {
  const existing = await getProductById(id);
  if (!existing) throw new Error('Product not found.');
  const clean = sanitizeProductInput({ ...existing, ...data });
  await cols().products.updateOne(
    { id: Number(id) },
    { $set: { ...clean, updated_at: nowIso() } }
  );
  return getProductById(id);
}

async function deleteProduct(id) {
  const res = await cols().products.deleteOne({ id: Number(id) });
  return res.deletedCount > 0;
}

async function deleteAllProducts() {
  const res = await cols().products.deleteMany({});
  return res.deletedCount || 0;
}

// --- CUSTOMERS ---
async function getCustomerByPhone(rawPhone) {
  const phone = normalizePhone10(rawPhone);
  if (!phone) return null;
  const doc = await cols().customers.findOne({ phone });
  if (!doc) return null;
  return {
    phone: doc.phone,
    name: doc.name,
    pincode: doc.pincode,
    address: doc.address,
    updated_at: doc.updated_at || '',
  };
}

async function upsertCustomer(input) {
  const clean = sanitizeCustomerInput(input);
  const now = nowIso();
  await cols().customers.updateOne(
    { phone: clean.phone },
    {
      $set: {
        name: clean.name,
        pincode: clean.pincode,
        address: clean.address,
        updated_at: now,
      },
    },
    { upsert: true }
  );
  return getCustomerByPhone(clean.phone);
}

async function listCustomers() {
  const customers = await cols().customers.find({}).sort({ updated_at: -1 }).toArray();
  const orderAgg = await cols()
    .orders.aggregate([
      {
        $group: {
          _id: '$customer_phone',
          order_count: { $sum: 1 },
          total_spent: {
            $sum: {
              $cond: [{ $ne: ['$status', 'Cancelled'] }, '$total_amount', 0],
            },
          },
        },
      },
    ])
    .toArray();
  const statsMap = new Map(orderAgg.map((a) => [a._id, a]));
  return customers.map((c) => {
    const st = statsMap.get(c.phone);
    return {
      phone: c.phone,
      name: c.name,
      pincode: c.pincode,
      address: c.address,
      updated_at: c.updated_at || '',
      order_count: st ? Number(st.order_count) : 0,
      total_spent: st ? Number(st.total_spent) : 0,
    };
  });
}

async function deleteCustomer(rawPhone) {
  const phone = normalizePhone10(rawPhone);
  if (!phone) return false;
  const res = await cols().customers.deleteOne({ phone });
  return res.deletedCount > 0;
}

// --- ORDERS ---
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
    if (!product || !product.is_active) {
      throw new Error('One of the selected products is no longer available.');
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

  const settings = await getPublicSettings();
  let deliveryCharge = settings.delivery_charge || 0;
  if (settings.free_delivery_above > 0 && subtotal >= settings.free_delivery_above) {
    deliveryCharge = 0;
  }
  const totalAmount = subtotal + deliveryCharge;

  const id = await nextSeq('orders');
  const orderCode = `VS-${1000 + id}`;
  const now = nowIso();

  const doc = {
    id,
    order_code: orderCode,
    customer_name: savedCustomer.name,
    customer_phone: savedCustomer.phone,
    customer_pincode: savedCustomer.pincode,
    customer_address: savedCustomer.address,
    items: verifiedItems,
    subtotal,
    delivery_charge: deliveryCharge,
    total_amount: totalAmount,
    payment_method: 'COD',
    status: 'Pending',
    admin_note: '',
    whatsapp_status: 'ready',
    telegram_sent: false,
    created_at: now,
    updated_at: now,
  };
  await cols().orders.insertOne(doc);
  return hydrateOrder(doc);
}

async function getOrderById(id) {
  const doc = await cols().orders.findOne({ id: Number(id) });
  return hydrateOrder(doc);
}

async function listOrders({ status = '', search = '' } = {}) {
  const filter = {};
  if (status && status !== 'All') {
    filter.status = status;
  }
  if (search && search.trim()) {
    const rx = new RegExp(escapeRegex(search.trim()), 'i');
    filter.$or = [
      { order_code: rx },
      { customer_name: rx },
      { customer_phone: rx },
      { customer_pincode: rx },
      { customer_address: rx },
    ];
  }
  const rows = await cols().orders.find(filter).sort({ id: -1 }).toArray();
  return rows.map(hydrateOrder);
}

async function updateOrder(id, { status, admin_note, whatsapp_status }) {
  const existing = await getOrderById(id);
  if (!existing) throw new Error('Order not found.');

  const nextStatus = status !== undefined ? String(status).trim() : existing.status;
  if (!VALID_ORDER_STATUSES.includes(nextStatus)) {
    throw new Error('Invalid order status.');
  }
  const nextNote = admin_note !== undefined ? String(admin_note).trim() : existing.admin_note;
  const nextWaStatus = whatsapp_status !== undefined ? String(whatsapp_status).trim() : existing.whatsapp_status;

  await cols().orders.updateOne(
    { id: Number(id) },
    { $set: { status: nextStatus, admin_note: nextNote, whatsapp_status: nextWaStatus, updated_at: nowIso() } }
  );
  return getOrderById(id);
}

async function deleteOrder(id) {
  const res = await cols().orders.deleteOne({ id: Number(id) });
  return res.deletedCount > 0;
}

async function deleteOrdersByIds(ids) {
  const cleanIds = [...new Set((Array.isArray(ids) ? ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  if (cleanIds.length === 0) return 0;
  const res = await cols().orders.deleteMany({ id: { $in: cleanIds } });
  return res.deletedCount || 0;
}

async function deleteAllOrders() {
  const res = await cols().orders.deleteMany({});
  return res.deletedCount || 0;
}

async function getOrdersByIds(ids) {
  const cleanIds = [...new Set((Array.isArray(ids) ? ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  if (cleanIds.length === 0) return [];
  const rows = await cols().orders.find({ id: { $in: cleanIds } }).sort({ id: 1 }).toArray();
  return rows.map(hydrateOrder);
}

async function markOrdersTelegramSent(ids) {
  const cleanIds = [...new Set((Array.isArray(ids) ? ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  if (cleanIds.length === 0) return 0;
  const res = await cols().orders.updateMany(
    { id: { $in: cleanIds } },
    { $set: { telegram_sent: true, updated_at: nowIso() } }
  );
  return res.modifiedCount || 0;
}

async function getDashboardStats() {
  const c = cols();
  const [totalProducts, activeProducts, outOfStockProducts, totalCustomers, recentOrders, orderAgg] = await Promise.all([
    c.products.countDocuments({}),
    c.products.countDocuments({ is_active: true }),
    c.products.countDocuments({ in_stock: false }),
    c.customers.countDocuments({}),
    c.orders.find({}).sort({ id: -1 }).limit(6).toArray(),
    c.orders
      .aggregate([
        {
          $group: {
            _id: null,
            total_orders: { $sum: 1 },
            pending_orders: { $sum: { $cond: [{ $eq: ['$status', 'Pending'] }, 1, 0] } },
            confirmed_orders: { $sum: { $cond: [{ $eq: ['$status', 'Confirmed'] }, 1, 0] } },
            in_transit_orders: { $sum: { $cond: [{ $in: ['$status', ['Shipped', 'Out for Delivery']] }, 1, 0] } },
            delivered_orders: { $sum: { $cond: [{ $eq: ['$status', 'Delivered'] }, 1, 0] } },
            total_revenue: { $sum: { $cond: [{ $ne: ['$status', 'Cancelled'] }, '$total_amount', 0] } },
          },
        },
      ])
      .toArray(),
  ]);

  const st = orderAgg[0] || {};
  return {
    total_products: totalProducts,
    active_products: activeProducts,
    out_of_stock_products: outOfStockProducts,
    total_orders: Number(st.total_orders) || 0,
    pending_orders: Number(st.pending_orders) || 0,
    confirmed_orders: Number(st.confirmed_orders) || 0,
    in_transit_orders: Number(st.in_transit_orders) || 0,
    delivered_orders: Number(st.delivered_orders) || 0,
    total_revenue: Number(st.total_revenue) || 0,
    total_customers: totalCustomers,
    recent_orders: recentOrders.map(hydrateOrder),
  };
}

// --- PERSISTENT UPLOADED MEDIA STORAGE (Survives Render Free Restarts!) ---
async function saveMedia(filename, mimeType, buffer) {
  await cols().media.updateOne(
    { filename },
    {
      $set: {
        filename,
        mimeType,
        data: new Binary(buffer),
        size: buffer.length,
        created_at: nowIso(),
      },
    },
    { upsert: true }
  );
}

async function getMedia(filename) {
  const doc = await cols().media.findOne({ filename });
  if (!doc || !doc.data) return null;
  const buf = Buffer.isBuffer(doc.data)
    ? doc.data
    : doc.data.buffer
      ? Buffer.from(doc.data.buffer)
      : Buffer.from(doc.data);
  return { mimeType: doc.mimeType || 'image/jpeg', buffer: buf };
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
