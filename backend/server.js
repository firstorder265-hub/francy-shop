const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const db = require('./src/db');
const {
  SESSION_COOKIE_NAME,
  parseCookies,
  buildSessionCookie,
  buildClearSessionCookie,
} = require('./src/auth');
const { saveBase64Image, saveRawBufferImage, MAX_UPLOAD_BYTES } = require('./src/upload');
const {
  buildOrderSummaryText,
  buildCustomerStatusMessage,
  buildWhatsAppUrl,
  sendAutomatedWhatsApp,
} = require('./src/whatsapp');
const {
  formatOrdersForTelegram,
  sendOrdersToTelegramBot,
  detectTelegramChats,
} = require('./src/telegram');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '';
const FRONTEND_DIR = process.env.FRONTEND_DIR
  ? path.resolve(process.env.FRONTEND_DIR)
  : path.resolve(__dirname, '..', 'frontend');
const BUNDLED_UPLOADS_DIR = path.join(__dirname, 'uploads');
const UPLOADS_DIR = process.env.UPLOADS_DIR
  ? path.resolve(process.env.UPLOADS_DIR)
  : BUNDLED_UPLOADS_DIR;
const ALLOWED_ORIGINS = String(process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

// Ensure custom persistent UPLOADS_DIR also has starter product images if empty
if (process.env.UPLOADS_DIR) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  if (fs.existsSync(BUNDLED_UPLOADS_DIR)) {
    for (const file of fs.readdirSync(BUNDLED_UPLOADS_DIR)) {
      const dest = path.join(UPLOADS_DIR, file);
      if (!fs.existsSync(dest)) {
        fs.copyFileSync(path.join(BUNDLED_UPLOADS_DIR, file), dest);
      }
    }
  }
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function getCorsHeaders(req) {
  const origin = req.headers.origin;
  let allowOrigin = '*';
  if (origin) {
    if (ALLOWED_ORIGINS.length === 0 || ALLOWED_ORIGINS.includes(origin)) {
      allowOrigin = origin;
    } else {
      allowOrigin = ALLOWED_ORIGINS[0];
    }
  }
  const headers = {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    Vary: 'Origin',
  };
  if (allowOrigin !== '*') {
    headers['Access-Control-Allow-Credentials'] = 'true';
  }
  return headers;
}

function sendJson(res, statusCode, payload, extraHeaders = {}, req = null) {
  const body = JSON.stringify(payload);
  const cors = req ? getCorsHeaders(req) : {};
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...cors,
    ...extraHeaders,
  });
  res.end(body);
}

function readRawBody(req, limitBytes = 12 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > limitBytes) {
        reject(new Error('Request payload is too large.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJsonBody(req, limitBytes = 12 * 1024 * 1024) {
  const raw = await readRawBody(req, limitBytes);
  if (!raw.length) return {};
  try {
    return JSON.parse(raw.toString('utf8'));
  } catch {
    throw new Error('Invalid JSON request body.');
  }
}

function extractSessionToken(req) {
  const authHeader = String(req.headers.authorization || '').trim();
  if (/^Bearer\s+/i.test(authHeader)) {
    const bearer = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (bearer) return bearer;
  }
  const cookies = parseCookies(req.headers.cookie || '');
  return cookies[SESSION_COOKIE_NAME] || '';
}

function getAuthenticatedAdmin(req) {
  const token = extractSessionToken(req);
  return db.getSessionAdmin(token);
}

function enrichOrderWithWhatsApp(order, settings) {
  const summaryText = buildOrderSummaryText(order, settings);
  const storeWhatsappUrl = buildWhatsAppUrl(settings.store_whatsapp, summaryText);

  const statusMessages = {
    Confirmed: buildCustomerStatusMessage(order, settings, 'Confirmed'),
    Shipped: buildCustomerStatusMessage(order, settings, 'Shipped'),
    'Out for Delivery': buildCustomerStatusMessage(order, settings, 'Out for Delivery'),
    Delivered: buildCustomerStatusMessage(order, settings, 'Delivered'),
    Cancelled: buildCustomerStatusMessage(order, settings, 'Cancelled'),
  };

  const customerWhatsappUrls = {};
  for (const [status, msg] of Object.entries(statusMessages)) {
    customerWhatsappUrls[status] = buildWhatsAppUrl(order.customer_phone, msg);
  }

  return {
    ...order,
    whatsapp_summary_text: summaryText,
    store_whatsapp_url: storeWhatsappUrl,
    customer_whatsapp_url: customerWhatsappUrls[order.status] || customerWhatsappUrls.Confirmed,
    customer_whatsapp_urls: customerWhatsappUrls,
  };
}

function serveStaticFile(req, res, pathname) {
  let relativePath = pathname;
  if (relativePath === '/' || /^\/index\.html$/i.test(relativePath)) {
    relativePath = '/index.html';
  } else if (/^\/admin(\/.*|\.html)?$/i.test(relativePath)) {
    relativePath = '/admin.html';
  }

  const decoded = decodeURIComponent(relativePath).replace(/^\/+/, '');
  let safePath;
  if (decoded.startsWith('uploads/')) {
    const uploadRel = decoded.slice('uploads/'.length);
    safePath = path.resolve(UPLOADS_DIR, uploadRel);
    if (!safePath.startsWith(path.resolve(UPLOADS_DIR))) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }
  } else {
    if (!fs.existsSync(FRONTEND_DIR)) {
      return sendJson(res, 200, {
        ok: true,
        service: 'francy-shop-backend',
        message: 'Backend API is running. Deploy frontend/ separately or point API_BASE_URL to this server.',
        health: '/api/health',
      }, {}, req);
    }
    safePath = path.resolve(FRONTEND_DIR, decoded);
    if (!safePath.startsWith(path.resolve(FRONTEND_DIR))) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }
  }

  if (!fs.existsSync(safePath) || !fs.statSync(safePath).isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }

  const ext = path.extname(safePath).toLowerCase();
  const mime = MIME_TYPES[ext] || 'application/octet-stream';
  const cacheControl = pathname.startsWith('/uploads/') ? 'public, max-age=604800' : 'no-cache';

  res.writeHead(200, {
    'Content-Type': mime,
    'Cache-Control': cacheControl,
    ...getCorsHeaders(req),
  });

  if (req.method === 'HEAD') {
    res.end();
    return;
  }

  fs.createReadStream(safePath).pipe(res);
}

async function handleApi(req, res, url) {
  const pathname = url.pathname;
  const method = req.method;

  try {
    // --- HEALTH CHECK ---
    if (method === 'GET' && pathname === '/api/health') {
      return sendJson(res, 200, { ok: true, status: 'running' });
    }

    // --- PUBLIC STOREFRONT APIs ---
    if (method === 'GET' && pathname === '/api/store') {
      const settings = db.getPublicSettings();
      const limit = Number(url.searchParams.get('limit')) || 24;
      const offset = Number(url.searchParams.get('offset')) || 0;
      const category = url.searchParams.get('category') || '';
      const search = url.searchParams.get('search') || '';
      const sort = url.searchParams.get('sort') || 'newest';
      const products = db.listProducts({ includeInactive: false, category, search, sort, limit, offset });
      const totalCount = db.countProducts({ includeInactive: false, category, search });
      const categories = db.getActiveCategories();
      return sendJson(res, 200, { settings, products, totalCount, categories });
    }

    if (method === 'GET' && pathname === '/api/products') {
      const category = url.searchParams.get('category') || '';
      const search = url.searchParams.get('search') || '';
      const sort = url.searchParams.get('sort') || 'newest';
      const limit = Number(url.searchParams.get('limit')) || 24;
      const offset = Number(url.searchParams.get('offset')) || 0;
      const products = db.listProducts({ includeInactive: false, category, search, sort, limit, offset });
      const totalCount = db.countProducts({ includeInactive: false, category, search });
      return sendJson(res, 200, { products, totalCount });
    }

    const singleProductMatch = pathname.match(/^\/api\/products\/(\d+)$/);
    if (method === 'GET' && singleProductMatch) {
      const product = db.getProductById(singleProductMatch[1]);
      if (!product || !product.is_active) {
        return sendJson(res, 404, { error: 'Product not found.' });
      }
      return sendJson(res, 200, { product });
    }

    if (method === 'GET' && pathname === '/api/customer-address') {
      const phone = url.searchParams.get('phone') || '';
      const customer = db.getCustomerByPhone(phone);
      return sendJson(res, 200, { found: Boolean(customer), customer });
    }

    if (method === 'POST' && pathname === '/api/customer-address') {
      const body = await readJsonBody(req, 1024 * 1024);
      const customer = db.upsertCustomer(body);
      return sendJson(res, 200, {
        message: 'Address saved successfully!',
        customer,
      });
    }

    if (method === 'POST' && pathname === '/api/orders') {
      const body = await readJsonBody(req, 2 * 1024 * 1024);
      const order = db.createOrder(body);
      const settings = db.getSettings();

      const waDispatch = await sendAutomatedWhatsApp(order, settings);
      let finalOrder = order;
      if (waDispatch.status !== 'ready') {
        finalOrder = db.updateOrder(order.id, { whatsapp_status: waDispatch.status });
      }

      const enriched = enrichOrderWithWhatsApp(finalOrder, settings);
      return sendJson(res, 201, {
        message: 'Order booked successfully with Cash on Delivery!',
        order: enriched,
        whatsapp_dispatch: waDispatch,
      });
    }

    // --- ADMIN AUTH APIs ---
    if (method === 'GET' && pathname === '/api/admin/me') {
      const admin = getAuthenticatedAdmin(req);
      return sendJson(res, 200, { authenticated: Boolean(admin), admin });
    }

    if (method === 'POST' && pathname === '/api/admin/login') {
      const body = await readJsonBody(req, 64 * 1024);
      const admin = db.verifyAdminLogin(body.username, body.password);
      if (!admin) {
        return sendJson(res, 401, { error: 'Invalid username or password.' });
      }
      const { token } = db.createSession(admin.id);
      return sendJson(
        res,
        200,
        { authenticated: true, admin, token },
        { 'Set-Cookie': buildSessionCookie(token) }
      );
    }

    if (method === 'POST' && pathname === '/api/admin/logout') {
      db.deleteSession(extractSessionToken(req));
      return sendJson(
        res,
        200,
        { ok: true },
        { 'Set-Cookie': buildClearSessionCookie() }
      );
    }

    // --- PROTECTED ADMIN ROUTES ---
    if (pathname.startsWith('/api/admin/')) {
      const admin = getAuthenticatedAdmin(req);
      if (!admin) {
        return sendJson(res, 401, { error: 'Admin login required.' });
      }

      if (method === 'POST' && pathname === '/api/admin/change-password') {
        const body = await readJsonBody(req, 64 * 1024);
        db.changeAdminPassword(admin.id, body.currentPassword, body.newPassword);
        return sendJson(res, 200, { message: 'Password updated successfully.' });
      }

      if (method === 'GET' && pathname === '/api/admin/dashboard') {
        const stats = db.getDashboardStats();
        const settings = db.getSettings();
        stats.recent_orders = stats.recent_orders.map((o) => enrichOrderWithWhatsApp(o, settings));
        return sendJson(res, 200, { stats, settings: db.getPublicSettings() });
      }

      if (method === 'GET' && pathname === '/api/admin/products') {
        const limit = Number(url.searchParams.get('limit')) || 24;
        const offset = Number(url.searchParams.get('offset')) || 0;
        const search = url.searchParams.get('search') || '';
        const products = db.listProducts({ includeInactive: true, search, limit, offset });
        const totalCount = db.countProducts({ includeInactive: true, search });
        return sendJson(res, 200, { products, totalCount });
      }

      if (method === 'POST' && pathname === '/api/admin/products/delete-all') {
        const count = db.deleteAllProducts();
        return sendJson(res, 200, {
          message: `All ${count.toLocaleString('en-IN')} products deleted!`,
          deletedCount: count,
        });
      }

      if (method === 'POST' && pathname === '/api/admin/products') {
        const body = await readJsonBody(req, 2 * 1024 * 1024);
        const product = db.createProduct(body);
        return sendJson(res, 201, { message: 'Product uploaded successfully!', product });
      }

      const adminProductMatch = pathname.match(/^\/api\/admin\/products\/(\d+)$/);
      if (adminProductMatch && method === 'PUT') {
        const body = await readJsonBody(req, 2 * 1024 * 1024);
        const product = db.updateProduct(adminProductMatch[1], body);
        return sendJson(res, 200, { message: 'Product updated successfully!', product });
      }

      if (adminProductMatch && method === 'DELETE') {
        const deleted = db.deleteProduct(adminProductMatch[1]);
        if (!deleted) return sendJson(res, 404, { error: 'Product not found.' });
        return sendJson(res, 200, { message: 'Product deleted.' });
      }

      if (method === 'POST' && pathname === '/api/admin/upload') {
        const contentType = String(req.headers['content-type'] || '').toLowerCase();
        if (contentType.startsWith('image/')) {
          const buffer = await readRawBody(req, MAX_UPLOAD_BYTES + 1024);
          const urlPath = saveRawBufferImage(buffer, contentType, UPLOADS_DIR);
          return sendJson(res, 201, { url: urlPath });
        }

        const body = await readJsonBody(req, 12 * 1024 * 1024);
        if (Array.isArray(body.images)) {
          const urls = body.images.map((img) => saveBase64Image(img, UPLOADS_DIR));
          return sendJson(res, 201, { urls });
        }
        const urlPath = saveBase64Image(body.image, UPLOADS_DIR);
        return sendJson(res, 201, { url: urlPath });
      }

      if (method === 'GET' && pathname === '/api/admin/orders') {
        const status = url.searchParams.get('status') || '';
        const search = url.searchParams.get('search') || '';
        const settings = db.getSettings();
        const orders = db.listOrders({ status, search }).map((o) => enrichOrderWithWhatsApp(o, settings));
        return sendJson(res, 200, { orders, statuses: db.VALID_ORDER_STATUSES });
      }

      const adminOrderMatch = pathname.match(/^\/api\/admin\/orders\/(\d+)$/);
      if (adminOrderMatch && method === 'PATCH') {
        const body = await readJsonBody(req, 256 * 1024);
        const updated = db.updateOrder(adminOrderMatch[1], body);
        const settings = db.getSettings();
        return sendJson(res, 200, {
          message: 'Order updated successfully!',
          order: enrichOrderWithWhatsApp(updated, settings),
        });
      }

      if (adminOrderMatch && method === 'DELETE') {
        const deleted = db.deleteOrder(adminOrderMatch[1]);
        if (!deleted) return sendJson(res, 404, { error: 'Order not found.' });
        return sendJson(res, 200, { message: 'Order deleted.' });
      }

      if (method === 'POST' && pathname === '/api/admin/orders/bulk-delete') {
        const body = await readJsonBody(req, 256 * 1024);
        if (body.all === true) {
          const count = db.deleteAllOrders();
          return sendJson(res, 200, {
            message: `${count} order${count === 1 ? '' : 's'} permanently delete ho gaye!`,
            deletedCount: count,
          });
        }
        const count = db.deleteOrdersByIds(body.orderIds);
        if (count === 0) {
          return sendJson(res, 400, { error: 'Koi order select nahi kiya gaya.' });
        }
        return sendJson(res, 200, {
          message: `${count} selected order${count === 1 ? '' : 's'} permanently delete ho gaye!`,
          deletedCount: count,
        });
      }

      if (method === 'POST' && pathname === '/api/admin/telegram/send') {
        const body = await readJsonBody(req, 512 * 1024);
        const orders = db.getOrdersByIds(body.orderIds);
        if (orders.length === 0) {
          return sendJson(res, 400, { error: 'Kripya kam se kam 1 order select karein.' });
        }
        const settings = db.getSettings();
        const result = await sendOrdersToTelegramBot(orders, settings);
        db.markOrdersTelegramSent(orders.map((o) => o.id));
        return sendJson(res, 200, {
          message: `${result.sentCount} order${result.sentCount === 1 ? '' : 's'} Telegram par successfully bhej diye gaye!`,
          ...result,
        });
      }

      if (method === 'POST' && pathname === '/api/admin/telegram/mark-sent') {
        const body = await readJsonBody(req, 256 * 1024);
        const count = db.markOrdersTelegramSent(body.orderIds);
        return sendJson(res, 200, { message: `${count} order(s) marked as sent to Telegram.`, count });
      }

      if (method === 'POST' && pathname === '/api/admin/telegram/detect-chat') {
        const body = await readJsonBody(req, 64 * 1024);
        const settings = db.getSettings();
        const token = body.botToken || settings.telegram_bot_token;
        const chats = await detectTelegramChats(token);
        return sendJson(res, 200, { chats });
      }

      if (method === 'GET' && pathname === '/api/admin/customers') {
        const customers = db.listCustomers();
        return sendJson(res, 200, { customers });
      }

      const adminCustomerMatch = pathname.match(/^\/api\/admin\/customers\/(\d+)$/);
      if (adminCustomerMatch && method === 'DELETE') {
        const deleted = db.deleteCustomer(adminCustomerMatch[1]);
        if (!deleted) return sendJson(res, 404, { error: 'Customer address not found.' });
        return sendJson(res, 200, { message: 'Customer address deleted.' });
      }

      if (method === 'GET' && pathname === '/api/admin/settings') {
        return sendJson(res, 200, { settings: db.getSettings() });
      }

      if (method === 'PUT' && pathname === '/api/admin/settings') {
        const body = await readJsonBody(req, 256 * 1024);
        const settings = db.updateSettings(body);
        return sendJson(res, 200, { message: 'Settings saved successfully!', settings });
      }
    }

    return sendJson(res, 404, { error: 'API route not found.' });
  } catch (err) {
    const statusCode = /not found/i.test(err.message) ? 404 : 400;
    return sendJson(res, statusCode, { error: err.message || 'Request failed.' });
  }
}

const server = http.createServer((req, res) => {
  const hostHeader = req.headers.host || `localhost:${PORT}`;
  const url = new URL(req.url || '/', `http://${hostHeader}`);

  if (req.method === 'OPTIONS') {
    res.writeHead(204, getCorsHeaders(req));
    res.end();
    return;
  }

  // Attach CORS headers automatically to all JSON API responses
  const origWriteHead = res.writeHead.bind(res);
  res.writeHead = (statusCode, headers) => {
    const cors = getCorsHeaders(req);
    return origWriteHead(statusCode, { ...cors, ...(headers || {}) });
  };

  if (url.pathname.startsWith('/api/')) {
    handleApi(req, res, url);
    return;
  }

  if (req.method === 'GET' || req.method === 'HEAD') {
    serveStaticFile(req, res, url.pathname);
    return;
  }

  res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Method Not Allowed');
});

function getLocalNetworkUrl(port) {
  const ifaces = os.networkInterfaces();
  for (const entries of Object.values(ifaces)) {
    for (const info of entries || []) {
      if (info.family === 'IPv4' && !info.internal) {
        return `http://${info.address}:${port}`;
      }
    }
  }
  return null;
}

const onListening = () => {
  const lanUrl = getLocalNetworkUrl(PORT);
  const hasFrontend = fs.existsSync(FRONTEND_DIR);
  console.log(`\n✨ Francy Shop Backend running!`);
  console.log(`   Backend API: http://localhost:${PORT}/api/health`);
  if (hasFrontend) {
    console.log(`   Storefront : http://localhost:${PORT}/`);
    console.log(`   Admin Panel: http://localhost:${PORT}/admin`);
  }
  if (lanUrl) {
    console.log(`   Mobile/WiFi: ${lanUrl}/`);
  }
  console.log('');
};

if (HOST) {
  server.listen(PORT, HOST, onListening);
} else {
  server.listen(PORT, onListening);
}
