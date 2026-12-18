(() => {
  const API_BASE = String(window.API_BASE_URL || '').replace(/\/+$/, '');
  const apiUrl = (p) => `${API_BASE}${p}`;
  const mediaUrl = (u) => {
    if (!u) return '';
    if (/^https?:\/\//i.test(u) || u.startsWith('data:')) return u;
    return u.startsWith('/uploads/') && API_BASE ? `${API_BASE}${u}` : u;
  };
  const PRESET_SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'Free Size', '28', '30', '32', '34', '36'];
  const ORDER_STATUSES = ['Pending', 'Confirmed', 'Shipped', 'Out for Delivery', 'Delivered', 'Cancelled'];

  const state = {
    authenticated: false,
    admin: null,
    activeTab: 'dashboard',
    stats: null,
    products: [],
    productsTotalCount: 0,
    orders: [],
    customers: [],
    settings: {},
    orderFilterStatus: 'All',
    orderSearch: '',
    productSearch: '',
    productPageSize: 24,
    bulkFiles: [],
    selectedOrderIds: new Set(),
    telegramModalOrderIds: [],
    editorImages: [],
    editorSizes: new Set(['S', 'M', 'L', 'XL']),
  };

  const $ = (sel) => document.querySelector(sel);

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatMoney(amount) {
    const sym = state.settings.currency_symbol || '₹';
    return `${sym}${Number(amount || 0).toLocaleString('en-IN')}`;
  }

  function showToast(message, type = 'info') {
    const container = $('#toastContainer');
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.25s ease';
      setTimeout(() => el.remove(), 260);
    }, 2800);
  }

  const TOKEN_KEY = 'vastra_admin_token_v1';

  function getSavedToken() {
    try {
      return sessionStorage.getItem(TOKEN_KEY) || localStorage.getItem(TOKEN_KEY) || '';
    } catch {
      return '';
    }
  }

  function saveToken(token) {
    try {
      if (token) {
        sessionStorage.setItem(TOKEN_KEY, token);
        localStorage.setItem(TOKEN_KEY, token);
      } else {
        sessionStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(TOKEN_KEY);
      }
    } catch {}
  }

  function setLoginError(msg) {
    const box = $('#loginErrorBox');
    if (!box) return;
    if (!msg) {
      box.classList.add('hidden');
      box.innerHTML = '';
    } else {
      box.classList.remove('hidden');
      box.innerHTML = msg;
    }
  }

  async function api(url, options = {}) {
    const token = getSavedToken();
    const headers = {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    };
    const res = await fetch(apiUrl(url), {
      credentials: API_BASE ? 'omit' : 'same-origin',
      ...options,
      headers,
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && url !== '/api/admin/login' && url !== '/api/admin/me') {
      saveToken('');
      showLogin();
      throw new Error('Session expired. Please login again.');
    }
    if (!res.ok) {
      throw new Error(data.error || 'Request failed');
    }
    return data;
  }

  let pendingDeleteAction = null;

  function openDeleteConfirm({ title, message, confirmLabel = 'Haan, Delete Karein', onConfirm }) {
    pendingDeleteAction = onConfirm;
    $('#confirmDeleteTitle').textContent = title || 'Confirm Delete';
    $('#confirmDeleteMsg').textContent = message || 'Kya aap ise permanently delete karna chahte hain?';
    const btn = $('#proceedConfirmDelete');
    btn.disabled = false;
    btn.textContent = confirmLabel;
    $('#confirmDeleteBackdrop').classList.add('open');
  }

  function closeDeleteConfirm() {
    pendingDeleteAction = null;
    $('#confirmDeleteBackdrop').classList.remove('open');
  }

  // --- AUTH ---
  function showLogin() {
    state.authenticated = false;
    $('#loginView').classList.remove('hidden');
    $('#adminShell').classList.add('hidden');
  }

  function showAdminShell() {
    state.authenticated = true;
    $('#loginView').classList.add('hidden');
    $('#adminShell').classList.remove('hidden');
  }

  async function checkSession() {
    if (window.location.protocol === 'file:') {
      showLogin();
      setLoginError(
        'Aapne admin.html file directly open ki hai. Admin Panel chalane ke liye browser mein <a href="http://localhost:3000/admin" style="text-decoration:underline; color:inherit;">http://localhost:3000/admin</a> open karein.'
      );
      return;
    }
    try {
      const data = await api('/api/admin/me');
      if (data.authenticated) {
        state.admin = data.admin;
        showAdminShell();
        await refreshAllData();
      } else {
        showLogin();
      }
    } catch {
      showLogin();
    }
  }

  async function refreshAllData() {
    const prodParams = new URLSearchParams({
      limit: String(state.productPageSize),
      offset: '0',
      search: state.productSearch.trim(),
    });
    const [dashData, prodData, orderData, custData, settingsData] = await Promise.all([
      api('/api/admin/dashboard'),
      api(`/api/admin/products?${prodParams.toString()}`),
      api('/api/admin/orders'),
      api('/api/admin/customers'),
      api('/api/admin/settings'),
    ]);

    state.stats = dashData.stats;
    state.products = prodData.products || [];
    state.productsTotalCount = Number(prodData.totalCount ?? state.stats.total_products ?? state.products.length) || 0;
    state.orders = orderData.orders || [];
    const existingOrderIds = new Set(state.orders.map((o) => o.id));
    state.selectedOrderIds = new Set([...state.selectedOrderIds].filter((id) => existingOrderIds.has(id)));
    state.customers = custData.customers || [];
    state.settings = settingsData.settings || {};

    $('#sidebarStoreName').textContent = state.settings.store_name || 'Vastra Studio';
    $('#navProductsCount').textContent = (state.stats.total_products || 0).toLocaleString('en-IN');
    $('#navPendingCount').textContent = String(state.stats.pending_orders || 0);
    $('#navCustomersCount').textContent = String(state.customers.length);

    const mobileDot = $('#mobileOrdersDot');
    if (mobileDot) {
      const pending = Number(state.stats.pending_orders) || 0;
      mobileDot.textContent = String(pending);
      mobileDot.classList.toggle('hidden', pending === 0);
    }

    renderCurrentTab();
  }

  // --- NAVIGATION ---
  function closeMobileSidebar() {
    $('#adminSidebar')?.classList.remove('mobile-open');
    $('#sidebarBackdrop')?.classList.remove('open');
  }

  function switchTab(tab) {
    state.activeTab = tab;
    const titles = {
      dashboard: 'Dashboard',
      products: 'Clothes & Upload',
      orders: 'COD Orders',
      customers: 'Saved Addresses',
      settings: 'Store, WA & Telegram',
    };
    $('#pageTitle').textContent = titles[tab] || 'Admin Panel';

    document.querySelectorAll('.nav-item, .mobile-tab-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tab);
    });
    ['dashboard', 'products', 'orders', 'customers', 'settings'].forEach((t) => {
      $(`#tab-${t}`).classList.toggle('hidden', t !== tab);
    });

    closeMobileSidebar();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    renderCurrentTab();
  }

  function renderCurrentTab() {
    if (state.activeTab === 'dashboard') renderDashboard();
    else if (state.activeTab === 'products') renderProductsTab();
    else if (state.activeTab === 'orders') renderOrdersTab();
    else if (state.activeTab === 'customers') renderCustomersTab();
    else if (state.activeTab === 'settings') renderSettingsTab();
  }

  // --- TAB 1: DASHBOARD ---
  function renderDashboard() {
    const s = state.stats;
    if (!s) return;

    const recentHtml =
      s.recent_orders.length === 0
        ? `<p style="color:var(--muted); font-size:14px;">Abhi tak koi order nahi aaya hai. Storefront link customers ko share karein!</p>`
        : s.recent_orders
            .map(
              (o) => `
          <div class="order-item-row" style="justify-content:space-between; flex-wrap:wrap; padding:12px 14px;">
            <div>
              <strong>${escapeHtml(o.order_code)}</strong> — ${escapeHtml(o.customer_name)} (${escapeHtml(o.customer_phone)})
              <div style="font-size:12px; color:var(--muted);">
                ${o.items.map((i) => `${escapeHtml(i.title)} (${escapeHtml(i.size)} × ${i.qty})`).join(', ')}
              </div>
            </div>
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <strong>${formatMoney(o.total_amount)} COD</strong>
              <span class="pill ${o.status === 'Delivered' ? 'pill-green' : o.status === 'Cancelled' ? 'pill-red' : 'pill-amber'}">${escapeHtml(o.status)}</span>
              <a href="${escapeHtml(o.customer_whatsapp_url)}" target="_blank" rel="noopener" class="btn btn-whatsapp btn-sm">WhatsApp</a>
              <button type="button" class="btn btn-danger btn-sm" data-dash-del-order="${o.id}" data-dash-del-code="${escapeHtml(o.order_code)}">Delete</button>
            </div>
          </div>
        `
            )
            .join('');

    $('#tab-dashboard').innerHTML = `
      <div class="kpi-grid">
        <div class="kpi-card">
          <div class="kpi-label">Total COD Revenue</div>
          <div class="kpi-value">${formatMoney(s.total_revenue)}</div>
          <div class="kpi-sub">Excluding cancelled orders</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Total Orders</div>
          <div class="kpi-value">${s.total_orders}</div>
          <div class="kpi-sub">${s.pending_orders} Pending • ${s.delivered_orders} Delivered</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Uploaded Clothes</div>
          <div class="kpi-value">${s.active_products} / ${s.total_products}</div>
          <div class="kpi-sub">Live on storefront</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Saved Customers</div>
          <div class="kpi-value">${s.total_customers}</div>
          <div class="kpi-sub">Addresses stored safely</div>
        </div>
      </div>

      <div class="panel-card">
        <div class="panel-head">
          <h3>Quick Store Actions</h3>
          <span class="pill pill-green">Payment Mode: 100% Cash on Delivery</span>
        </div>
        <div style="display:flex; flex-wrap:wrap; gap:10px;">
          <button type="button" class="btn btn-telegram" id="dashSendAllTgBtn">✈️ Send ALL Orders to Telegram (${state.orders.length})</button>
          <button type="button" class="btn btn-accent" id="dashAddClothBtn">+ Upload New Cloth</button>
          <button type="button" class="btn btn-primary" id="dashViewOrdersBtn">Manage Orders (${s.pending_orders} Pending)</button>
          <button type="button" class="btn btn-outline" id="dashCopyStoreLinkBtn">Copy Store Link for WhatsApp</button>
          <a href="/" target="_blank" rel="noopener" class="btn btn-outline">Open Storefront ↗</a>
        </div>
      </div>

      <div class="panel-card">
        <div class="panel-head">
          <h3>Recent COD Orders</h3>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            ${state.orders.length > 0 ? `<button type="button" class="btn btn-danger btn-sm" id="dashDeleteAllOrdersBtn">🗑 Delete All Orders (${state.orders.length})</button>` : ''}
            <button type="button" class="btn btn-outline btn-sm" id="dashSeeAllOrders">View All Orders &rarr;</button>
          </div>
        </div>
        ${recentHtml}
      </div>
    `;

    $('#dashSendAllTgBtn')?.addEventListener('click', () => {
      if (state.orders.length === 0) {
        showToast('Abhi koi order nahi hai!', 'error');
        return;
      }
      openTelegramModal(state.orders.map((o) => o.id));
    });
    $('#dashAddClothBtn')?.addEventListener('click', () => openProductEditor(null));
    $('#dashViewOrdersBtn')?.addEventListener('click', () => switchTab('orders'));
    $('#dashSeeAllOrders')?.addEventListener('click', () => switchTab('orders'));
    $('#dashDeleteAllOrdersBtn')?.addEventListener('click', () => {
      openDeleteConfirm({
        title: `Delete ALL ${state.orders.length} Orders?`,
        message: `Kya aap sabhi ${state.orders.length} orders ko ek sath permanently delete karna chahte hain? Delete hone ke baad yeh wapas nahi aayenge.`,
        confirmLabel: 'Haan, Sabhi Delete Karein',
        onConfirm: async () => {
          const res = await api('/api/admin/orders/bulk-delete', {
            method: 'POST',
            body: JSON.stringify({ all: true }),
          });
          state.selectedOrderIds.clear();
          showToast(res.message || 'Sabhi orders delete ho gaye!', 'success');
          await refreshAllData();
        },
      });
    });
    $('#dashCopyStoreLinkBtn')?.addEventListener('click', async () => {
      const storeUrl = `${window.location.origin}/`;
      try {
        await navigator.clipboard.writeText(storeUrl);
        showToast(`Store link copied: ${storeUrl}`, 'success');
      } catch {
        showToast(storeUrl);
      }
    });

    $('#tab-dashboard').querySelectorAll('[data-dash-del-order]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.dashDelOrder;
        const code = btn.dataset.dashDelCode;
        openDeleteConfirm({
          title: `Delete Order ${code}?`,
          message: `Kya aap order ${code} ko permanently delete karna chahte hain?`,
          onConfirm: async () => {
            await api(`/api/admin/orders/${id}`, { method: 'DELETE' });
            showToast(`Order ${code} deleted.`, 'success');
            await refreshAllData();
          },
        });
      });
    });
  }

  // --- TAB 2: PRODUCTS (AUTOMATIC INFINITE SCROLL FOR 5,000+ CLOTHES) ---
  let adminProdSearchTimer = null;
  let adminLoadingMoreProds = false;
  let adminProdObserver = null;

  function buildAdminProductCardHtml(p) {
    return `
      <div class="admin-product-card">
        <div class="admin-product-top">
          <img class="admin-product-thumb" src="${escapeHtml(mediaUrl(p.images[0] || ''))}" alt="${escapeHtml(p.title)}" loading="lazy" decoding="async" />
          <div class="admin-product-meta">
            <div style="display:flex; gap:5px; flex-wrap:wrap;">
              <span class="pill">${escapeHtml(p.category)}</span>
              <span class="pill ${p.in_stock ? 'pill-green' : 'pill-red'}">${p.in_stock ? 'In Stock' : 'Out of Stock'}</span>
              ${p.images.length > 1 ? `<span class="pill">📷 ${p.images.length}</span>` : ''}
              ${!p.is_active ? `<span class="pill pill-amber">Hidden</span>` : ''}
            </div>
            <h4>${escapeHtml(p.title)}</h4>
            <div>
              <strong>${formatMoney(p.price)}</strong>
              ${p.mrp > p.price ? `<span style="text-decoration:line-through; color:var(--muted); font-size:12.5px; margin-left:6px;">${formatMoney(p.mrp)}</span>` : ''}
            </div>
            <div class="sizes-mini-wrap">
              ${p.sizes.map((sz) => `<span class="size-mini">${escapeHtml(sz)}</span>`).join('')}
            </div>
          </div>
        </div>
        <div class="admin-product-foot">
          <div style="display:flex; gap:6px;">
            <button type="button" class="btn btn-outline btn-sm" data-edit-prod="${p.id}">Edit</button>
            <button type="button" class="btn btn-outline btn-sm" data-copy-prod="${p.id}">Copy Link</button>
          </div>
          <div style="display:flex; gap:6px;">
            <button type="button" class="btn btn-outline btn-sm" data-toggle-stock="${p.id}">
              ${p.in_stock ? 'Mark OOS' : 'Restock'}
            </button>
            <button type="button" class="btn btn-danger btn-sm" data-del-prod="${p.id}">Delete</button>
          </div>
        </div>
      </div>
    `;
  }

  function bindAdminProductCardEvents(rootEl) {
    rootEl.querySelectorAll('[data-edit-prod]').forEach((btn) => {
      if (btn.dataset.bound) return;
      btn.dataset.bound = '1';
      btn.addEventListener('click', () => {
        const prod = state.products.find((p) => p.id === Number(btn.dataset.editProd));
        if (prod) openProductEditor(prod);
      });
    });

    rootEl.querySelectorAll('[data-copy-prod]').forEach((btn) => {
      if (btn.dataset.bound) return;
      btn.dataset.bound = '1';
      btn.addEventListener('click', async () => {
        const link = `${window.location.origin}/?product=${btn.dataset.copyProd}`;
        try {
          await navigator.clipboard.writeText(link);
          showToast('Product link copied! Share it on WhatsApp.', 'success');
        } catch {
          showToast(link);
        }
      });
    });

    rootEl.querySelectorAll('[data-toggle-stock]').forEach((btn) => {
      if (btn.dataset.bound) return;
      btn.dataset.bound = '1';
      btn.addEventListener('click', async () => {
        const prod = state.products.find((p) => p.id === Number(btn.dataset.toggleStock));
        if (!prod) return;
        try {
          await api(`/api/admin/products/${prod.id}`, {
            method: 'PUT',
            body: JSON.stringify({ ...prod, in_stock: !prod.in_stock }),
          });
          showToast('Stock status updated!', 'success');
          await refreshAllData();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });

    rootEl.querySelectorAll('[data-del-prod]').forEach((btn) => {
      if (btn.dataset.bound) return;
      btn.dataset.bound = '1';
      btn.addEventListener('click', () => {
        const prod = state.products.find((p) => p.id === Number(btn.dataset.delProd));
        openDeleteConfirm({
          title: 'Delete Cloth?',
          message: `Kya aap "${prod ? prod.title : 'this cloth'}" ko store se permanently delete karna chahte hain?`,
          onConfirm: async () => {
            await api(`/api/admin/products/${btn.dataset.delProd}`, { method: 'DELETE' });
            showToast('Cloth deleted from store.', 'success');
            await refreshAllData();
          },
        });
      });
    });
  }

  async function loadAdminProductsPage({ append = false } = {}) {
    if (append && (adminLoadingMoreProds || state.products.length >= state.productsTotalCount)) return;
    if (append) adminLoadingMoreProds = true;
    try {
      const offset = append ? state.products.length : 0;
      const params = new URLSearchParams({
        limit: String(state.productPageSize),
        offset: String(offset),
        search: state.productSearch.trim(),
      });
      const data = await api(`/api/admin/products?${params.toString()}`);
      const fetched = data.products || [];
      state.productsTotalCount = Number(data.totalCount ?? fetched.length) || 0;
      if (append) {
        const seen = new Set(state.products.map((p) => p.id));
        const newlyAdded = [];
        for (const p of fetched) {
          if (!seen.has(p.id)) {
            state.products.push(p);
            newlyAdded.push(p);
          }
        }
        const grid = $('#adminProductGrid');
        if (grid && newlyAdded.length > 0) {
          grid.insertAdjacentHTML('beforeend', newlyAdded.map(buildAdminProductCardHtml).join(''));
          bindAdminProductCardEvents(grid);
        }
      } else {
        state.products = fetched;
        renderProductsTab();
      }
    } finally {
      adminLoadingMoreProds = false;
    }
  }

  function renderProductsTab() {
    if (adminProdObserver) {
      adminProdObserver.disconnect();
      adminProdObserver = null;
    }

    const visible = state.products;
    const totalFiltered = state.productsTotalCount;
    const totalAll = state.stats ? state.stats.total_products : totalFiltered;

    const cards =
      visible.length === 0
        ? `<div class="panel-card" style="text-align:center; padding:48px;">
            <h3>No clothes found</h3>
            <p style="color:var(--muted);">Click "Upload New Cloth" or "Bulk Upload Photos" to add clothes.</p>
            <button type="button" class="btn btn-accent" id="emptyAddClothBtn">+ Upload New Cloth</button>
          </div>`
        : `<div class="admin-product-grid" id="adminProductGrid">
            ${visible.map(buildAdminProductCardHtml).join('')}
          </div>
          <div id="adminProdSentinel" aria-hidden="true" style="height:2px; margin-top:20px;"></div>`;

    $('#tab-products').innerHTML = `
      <div class="toolbar-row">
        <div>
          <strong style="font-size:15px;">All Clothes (${totalAll.toLocaleString('en-IN')})</strong>
          <div style="font-size:12.5px; color:var(--muted);">Niche scroll karte hi sabhi ${totalFiltered.toLocaleString('en-IN')} kapde apne aap aate jayenge.</div>
        </div>
        <div style="display:flex; gap:8px; flex-wrap:wrap; width:100%;">
          <input type="text" class="search-input" id="adminProductSearch" placeholder="Search clothes..." value="${escapeHtml(state.productSearch)}" style="flex:1; min-width:160px;" />
          <button type="button" class="btn btn-primary btn-sm" id="openBulkUploadBtn">⚡ Bulk Upload</button>
          <button type="button" class="btn btn-accent btn-sm" id="prodTabAddBtn">+ Upload Cloth</button>
          ${totalAll > 0 ? `<button type="button" class="btn btn-danger btn-sm" id="deleteAllProductsBtn">🗑 Delete All (${totalAll.toLocaleString('en-IN')})</button>` : ''}
        </div>
      </div>
      ${cards}
    `;

    $('#prodTabAddBtn')?.addEventListener('click', () => openProductEditor(null));
    $('#emptyAddClothBtn')?.addEventListener('click', () => openProductEditor(null));
    $('#openBulkUploadBtn')?.addEventListener('click', openBulkUploadModal);
    $('#deleteAllProductsBtn')?.addEventListener('click', () => {
      openDeleteConfirm({
        title: `Delete ALL ${totalAll.toLocaleString('en-IN')} Clothes?`,
        message: `Kya aap store ke sabhi ${totalAll.toLocaleString('en-IN')} kapde ek sath delete karna chahte hain?`,
        confirmLabel: 'Haan, Sabhi Delete Karein',
        onConfirm: async () => {
          const res = await api('/api/admin/products/delete-all', { method: 'POST' });
          state.productSearch = '';
          showToast(res.message || 'Sabhi kapde delete ho gaye!', 'success');
          await refreshAllData();
        },
      });
    });

    $('#adminProductSearch')?.addEventListener('input', (e) => {
      state.productSearch = e.target.value;
      clearTimeout(adminProdSearchTimer);
      adminProdSearchTimer = setTimeout(async () => {
        await loadAdminProductsPage({ append: false });
        const inp = $('#adminProductSearch');
        if (inp) {
          inp.focus();
          inp.setSelectionRange(inp.value.length, inp.value.length);
        }
      }, 240);
    });

    const grid = $('#adminProductGrid');
    if (grid) bindAdminProductCardEvents(grid);

    const sentinel = $('#adminProdSentinel');
    if (sentinel && 'IntersectionObserver' in window) {
      adminProdObserver = new IntersectionObserver(
        (entries) => {
          if (state.activeTab === 'products' && entries.some((e) => e.isIntersecting)) {
            loadAdminProductsPage({ append: true });
          }
        },
        { rootMargin: '900px 0px' }
      );
      adminProdObserver.observe(sentinel);
    }
  }

  // --- TAB 3: ORDERS ---
  function getTodayDateString() {
    const now = new Date();
    const dd = String(now.getDate()).padStart(2, '0');
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const yyyy = now.getFullYear();
    return `${dd}-${mm}-${yyyy}`;
  }

  function formatOrdersTelegramText(orders) {
    const sym = state.settings.currency_symbol || '₹';
    const dateHeader = `Date: ${getTodayDateString()}`;
    const blocks = orders.map((o, idx) => {
      const price = `${sym}${Number(o.total_amount || 0).toLocaleString('en-IN')}`;
      return [
        `${idx + 1} Order`,
        `Price: ${price}`,
        `Name: ${o.customer_name || ''}`,
        `Pincode: ${o.customer_pincode || ''}`,
        `Address: ${o.customer_address || ''}`,
        `Number: ${o.customer_phone || ''}`,
      ].join('\n');
    });
    return [dateHeader, ...blocks].join('\n\n');
  }

  function openTelegramModal(orderIds) {
    const idSet = new Set(orderIds.map(Number));
    // Sort oldest to newest (id ASC) so 1 Order, 2 Order, 3 Order follows arrival sequence
    const chosen = state.orders
      .filter((o) => idSet.has(o.id))
      .sort((a, b) => a.id - b.id);

    if (chosen.length === 0) {
      showToast('Kripya pehle kam se kam 1 order select karein!', 'error');
      return;
    }

    state.telegramModalOrderIds = chosen.map((o) => o.id);
    const formatted = formatOrdersTelegramText(chosen);
    $('#telegramModalTitle').textContent = `Send ${chosen.length} ${chosen.length === 1 ? 'Order' : 'Orders'} to Telegram`;
    $('#telegramModalCount').textContent = `Total Counting: 1 Order to ${chosen.length} Order`;
    $('#telegramPreviewText').textContent = formatted;

    const hasBot = Boolean((state.settings.telegram_bot_token || '').trim() && (state.settings.telegram_chat_id || '').trim());
    const directBtn = $('#tgDirectSendBtn');
    directBtn.disabled = false;
    directBtn.textContent = hasBot
      ? `✈️ Direct Send ${chosen.length} Order${chosen.length === 1 ? '' : 's'} via Telegram Bot`
      : '⚙️ Setup Telegram Bot (Settings me Token & Chat ID daalein)';

    $('#telegramBotStatusHint').innerHTML = hasBot
      ? `✅ <strong>Telegram Bot Connected</strong> (Chat ID: <code>${escapeHtml(state.settings.telegram_chat_id)}</code>) — 1 click me saare ${chosen.length} orders seedhe Telegram par chale jayenge.`
      : `💡 Bina Bot setup ke bhi aap niche <strong>Open in Telegram App</strong> ya <strong>Copy All</strong> se turant bhej sakte hain. Bohot zyada orders (50–500) ek click me bhejne ke liye Settings me Telegram Bot connect kar lein.`;

    // Update quick-switch pill labels inside modal
    const allCount = state.orders.length;
    const activeCount = state.orders.filter((o) => o.status !== 'Cancelled').length;
    const unsentCount = state.orders.filter((o) => !o.telegram_sent).length;
    if ($('#tgSwitchAllBtn')) $('#tgSwitchAllBtn').textContent = `Sabhi Orders (${allCount})`;
    if ($('#tgSwitchActiveBtn')) $('#tgSwitchActiveBtn').textContent = `Active Orders (${activeCount})`;
    if ($('#tgSwitchUnsentBtn')) $('#tgSwitchUnsentBtn').textContent = `Sirf Naye / Unsent (${unsentCount})`;

    // Telegram share link (safe length for URL)
    const shareText = formatted.length > 3500 ? `${formatted.slice(0, 3500)}\n... (use Copy All, Save .txt, or Telegram Bot for full list)` : formatted;
    $('#tgShareLinkBtn').href = `https://t.me/share/url?url=&text=${encodeURIComponent(shareText)}`;

    $('#telegramModalBackdrop').classList.add('open');
  }

  function closeTelegramModal() {
    $('#telegramModalBackdrop').classList.remove('open');
  }

  function renderOrdersTab() {
    let filtered = [...state.orders];
    if (state.orderFilterStatus !== 'All') {
      filtered = filtered.filter((o) => o.status === state.orderFilterStatus);
    }
    if (state.orderSearch.trim()) {
      const q = state.orderSearch.trim().toLowerCase();
      filtered = filtered.filter(
        (o) =>
          o.order_code.toLowerCase().includes(q) ||
          o.customer_name.toLowerCase().includes(q) ||
          o.customer_phone.includes(q) ||
          o.customer_pincode.includes(q) ||
          o.customer_address.toLowerCase().includes(q)
      );
    }

    const unsentCount = filtered.filter((o) => !o.telegram_sent).length;
    const pendingCount = filtered.filter((o) => o.status === 'Pending').length;
    const selectedCount = state.selectedOrderIds.size;
    const allFilteredSelected = filtered.length > 0 && filtered.every((o) => state.selectedOrderIds.has(o.id));

    const filterButtons = ['All', ...ORDER_STATUSES]
      .map(
        (st) => `
      <button type="button" class="filter-pill ${state.orderFilterStatus === st ? 'active' : ''}" data-order-filter="${escapeHtml(st)}">
        ${escapeHtml(st)}
      </button>
    `
      )
      .join('');

    const ordersHtml =
      filtered.length === 0
        ? `<div class="panel-card" style="text-align:center; padding:44px; color:var(--muted);">No orders found matching this filter.</div>`
        : filtered
            .map(
              (o, idx) => {
                const isSelected = state.selectedOrderIds.has(o.id);
                return `
          <article class="order-card ${isSelected ? 'selected-order' : ''}" data-order-id="${o.id}">
            <div class="order-header">
              <div style="display:flex; align-items:flex-start; gap:10px;">
                <label class="order-select-label" title="Select for Telegram">
                  <input type="checkbox" class="order-select-check" data-select-order="${o.id}" ${isSelected ? 'checked' : ''} />
                </label>
                <div>
                  <span class="pill" style="background:var(--ink); color:#fff; margin-right:6px;">${idx + 1} Order</span>
                  <strong style="font-size:16.5px;">${escapeHtml(o.order_code)}</strong>
                  <span class="pill pill-green" style="margin-left:6px;">COD: ${formatMoney(o.total_amount)}</span>
                  ${o.telegram_sent ? `<span class="pill pill-tg" style="margin-left:6px;">✈️ Telegram Sent</span>` : ''}
                  <div style="font-size:12px; color:var(--muted); margin-top:3px;">Booked on: ${escapeHtml(o.created_at)}</div>
                </div>
              </div>

              <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                <button type="button" class="btn btn-telegram btn-sm" data-single-tg="${o.id}">✈️ Telegram</button>
                <select class="status-select" data-order-status="${o.id}">
                  ${ORDER_STATUSES.map(
                    (st) => `<option value="${escapeHtml(st)}" ${o.status === st ? 'selected' : ''}>${escapeHtml(st)}</option>`
                  ).join('')}
                </select>
                <button type="button" class="btn btn-danger btn-sm" data-del-order="${o.id}">Delete</button>
              </div>
            </div>

            <div class="order-grid">
              <div>
                <div style="font-size:12px; font-weight:700; text-transform:uppercase; color:var(--muted); margin-bottom:8px;">Selected Clothes &amp; Sizes</div>
                ${o.items
                  .map(
                    (item) => `
                  <div class="order-item-row">
                    <img src="${escapeHtml(mediaUrl(item.image || ''))}" alt="${escapeHtml(item.title)}" />
                    <div style="flex:1;">
                      <div style="font-weight:700; font-size:13.5px;">${escapeHtml(item.title)}</div>
                      <div style="font-size:12.5px; color:var(--ink-soft);">
                        Size: <strong>${escapeHtml(item.size)}</strong> • Qty: <strong>${item.qty}</strong> • ${formatMoney(item.price * item.qty)}
                      </div>
                    </div>
                  </div>
                `
                  )
                  .join('')}
                <div style="font-size:13px; margin-top:8px; color:var(--ink-soft);">
                  Subtotal: ${formatMoney(o.subtotal)} • Delivery: ${o.delivery_charge === 0 ? 'FREE' : formatMoney(o.delivery_charge)} • <strong>COD Total: ${formatMoney(o.total_amount)}</strong>
                </div>
              </div>

              <div>
                <div style="font-size:12px; font-weight:700; text-transform:uppercase; color:var(--muted); margin-bottom:8px;">Customer Saved Delivery Address</div>
                <div class="address-box">
                  <p><strong>👤 Name:</strong> ${escapeHtml(o.customer_name)}</p>
                  <p><strong>📞 Mobile:</strong> ${escapeHtml(o.customer_phone)}</p>
                  <p><strong>📮 Pincode:</strong> ${escapeHtml(o.customer_pincode)}</p>
                  <p><strong>🏠 Address:</strong> ${escapeHtml(o.customer_address)}</p>
                </div>

                <div style="display:flex; gap:6px; margin-top:10px;">
                  <input type="text" placeholder="Add courier / note..." value="${escapeHtml(o.admin_note)}" data-order-note="${o.id}" style="flex:1; padding:7px 10px; border-radius:8px; border:1px solid var(--border-strong); font-size:12.5px;" />
                  <button type="button" class="btn btn-outline btn-sm" data-save-note="${o.id}">Save Note</button>
                </div>
              </div>
            </div>

            <div class="wa-action-bar">
              <span style="font-size:12.5px; font-weight:700; color:var(--wa-dark);">📲 Send WhatsApp Info to Customer (${escapeHtml(o.customer_phone)}):</span>
              <div class="wa-btn-group">
                <a href="${escapeHtml(o.customer_whatsapp_urls.Confirmed)}" target="_blank" rel="noopener" class="btn btn-whatsapp btn-sm">Confirm on WhatsApp</a>
                <a href="${escapeHtml(o.customer_whatsapp_urls.Shipped)}" target="_blank" rel="noopener" class="btn btn-outline btn-sm">Shipped Update</a>
                <a href="${escapeHtml(o.customer_whatsapp_urls['Out for Delivery'])}" target="_blank" rel="noopener" class="btn btn-outline btn-sm">Out for Delivery</a>
                <a href="${escapeHtml(o.customer_whatsapp_urls.Delivered)}" target="_blank" rel="noopener" class="btn btn-outline btn-sm">Delivered</a>
              </div>
            </div>
          </article>
        `;
              }
            )
            .join('');

    $('#tab-orders').innerHTML = `
      <div class="bulk-tg-bar">
        <div class="bulk-tg-left">
          <label class="order-select-label" style="font-size:13px; font-weight:700;">
            <input type="checkbox" class="order-select-check" id="selectAllOrdersCheck" ${allFilteredSelected ? 'checked' : ''} />
            Select All (${filtered.length})
          </label>
          <button type="button" class="btn btn-outline btn-sm" id="selectUnsentTgBtn">Select New / Unsent (${unsentCount})</button>
          <button type="button" class="btn btn-outline btn-sm" id="selectPendingOrdersBtn">Select Pending (${pendingCount})</button>
          ${selectedCount > 0 ? `<button type="button" class="btn btn-outline btn-sm" id="clearSelectedOrdersBtn">Clear (${selectedCount})</button>` : ''}
        </div>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          ${
            selectedCount > 0
              ? `<button type="button" class="btn btn-outline btn-sm" id="openBulkTelegramBtn">✈️ Send Selected (${selectedCount})</button>
                 <button type="button" class="btn btn-danger btn-sm" id="deleteSelectedOrdersBtn">🗑 Delete Selected (${selectedCount})</button>`
              : ''
          }
          <button type="button" class="btn btn-telegram btn-sm" id="sendAllFilteredTgBtn" ${filtered.length === 0 ? 'disabled style="opacity:0.55;"' : ''}>
            ✈️ Send ALL to Telegram (${filtered.length})
          </button>
          <button type="button" class="btn btn-danger btn-sm" id="deleteAllOrdersBtn" ${state.orders.length === 0 ? 'disabled style="opacity:0.55;"' : ''}>
            🗑 Delete ALL Orders (${state.orders.length})
          </button>
        </div>
      </div>

      <div class="toolbar-row">
        <div class="filter-pills">${filterButtons}</div>
        <input type="text" class="search-input" id="adminOrderSearch" placeholder="Search Order ID, Name, Phone, Pincode..." value="${escapeHtml(state.orderSearch)}" />
      </div>
      ${ordersHtml}
    `;

    $('#selectAllOrdersCheck')?.addEventListener('change', (e) => {
      if (e.target.checked) {
        filtered.forEach((o) => state.selectedOrderIds.add(o.id));
      } else {
        filtered.forEach((o) => state.selectedOrderIds.delete(o.id));
      }
      renderOrdersTab();
    });

    $('#selectUnsentTgBtn')?.addEventListener('click', () => {
      state.selectedOrderIds.clear();
      filtered.filter((o) => !o.telegram_sent).forEach((o) => state.selectedOrderIds.add(o.id));
      renderOrdersTab();
      if (state.selectedOrderIds.size === 0) {
        showToast('Saare orders pehle hi Telegram par bheje ja chuke hain!');
      }
    });

    $('#selectPendingOrdersBtn')?.addEventListener('click', () => {
      state.selectedOrderIds.clear();
      filtered.filter((o) => o.status === 'Pending').forEach((o) => state.selectedOrderIds.add(o.id));
      renderOrdersTab();
    });

    $('#clearSelectedOrdersBtn')?.addEventListener('click', () => {
      state.selectedOrderIds.clear();
      renderOrdersTab();
    });

    $('#openBulkTelegramBtn')?.addEventListener('click', () => {
      openTelegramModal([...state.selectedOrderIds]);
    });

    $('#sendAllFilteredTgBtn')?.addEventListener('click', () => {
      openTelegramModal(filtered.map((o) => o.id));
    });

    $('#deleteSelectedOrdersBtn')?.addEventListener('click', () => {
      const ids = [...state.selectedOrderIds];
      if (ids.length === 0) return;
      openDeleteConfirm({
        title: `Delete ${ids.length} Selected Order${ids.length === 1 ? '' : 's'}?`,
        message: `Kya aap select kiye hue ${ids.length} order${ids.length === 1 ? '' : 's'} ko permanently delete karna chahte hain?`,
        confirmLabel: 'Haan, Delete Karein',
        onConfirm: async () => {
          const res = await api('/api/admin/orders/bulk-delete', {
            method: 'POST',
            body: JSON.stringify({ orderIds: ids }),
          });
          state.selectedOrderIds.clear();
          showToast(res.message || 'Selected orders delete ho gaye!', 'success');
          await refreshAllData();
        },
      });
    });

    $('#deleteAllOrdersBtn')?.addEventListener('click', () => {
      if (state.orders.length === 0) return;
      openDeleteConfirm({
        title: `Delete ALL ${state.orders.length} Orders?`,
        message: `Kya aap sabhi ${state.orders.length} orders ko ek sath permanently delete karna chahte hain? Delete hone ke baad yeh wapas nahi aayenge.`,
        confirmLabel: 'Haan, Sabhi Delete Karein',
        onConfirm: async () => {
          const res = await api('/api/admin/orders/bulk-delete', {
            method: 'POST',
            body: JSON.stringify({ all: true }),
          });
          state.selectedOrderIds.clear();
          showToast(res.message || 'Sabhi orders delete ho gaye!', 'success');
          await refreshAllData();
        },
      });
    });

    $('#tab-orders').querySelectorAll('[data-select-order]').forEach((chk) => {
      chk.addEventListener('change', () => {
        const id = Number(chk.dataset.selectOrder);
        if (chk.checked) state.selectedOrderIds.add(id);
        else state.selectedOrderIds.delete(id);
        renderOrdersTab();
      });
    });

    $('#tab-orders').querySelectorAll('[data-single-tg]').forEach((btn) => {
      btn.addEventListener('click', () => {
        openTelegramModal([Number(btn.dataset.singleTg)]);
      });
    });

    $('#tab-orders').querySelectorAll('[data-order-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.orderFilterStatus = btn.dataset.orderFilter;
        renderOrdersTab();
      });
    });

    $('#adminOrderSearch')?.addEventListener('input', (e) => {
      state.orderSearch = e.target.value;
      renderOrdersTab();
      const input = $('#adminOrderSearch');
      if (input) {
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
      }
    });

    $('#tab-orders').querySelectorAll('[data-order-status]').forEach((sel) => {
      sel.addEventListener('change', async () => {
        const id = sel.dataset.orderStatus;
        try {
          await api(`/api/admin/orders/${id}`, {
            method: 'PATCH',
            body: JSON.stringify({ status: sel.value }),
          });
          showToast(`Order status updated to "${sel.value}"!`, 'success');
          await refreshAllData();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });

    $('#tab-orders').querySelectorAll('[data-save-note]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.saveNote;
        const input = $(`[data-order-note="${id}"]`);
        try {
          await api(`/api/admin/orders/${id}`, {
            method: 'PATCH',
            body: JSON.stringify({ admin_note: input ? input.value : '' }),
          });
          showToast('Order note saved & included in WhatsApp messages!', 'success');
          await refreshAllData();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });

    $('#tab-orders').querySelectorAll('[data-del-order]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const order = state.orders.find((o) => o.id === Number(btn.dataset.delOrder));
        const label = order ? order.order_code : `#${btn.dataset.delOrder}`;
        openDeleteConfirm({
          title: `Delete Order ${label}?`,
          message: `Kya aap order ${label} ko permanently delete karna chahte hain?`,
          onConfirm: async () => {
            await api(`/api/admin/orders/${btn.dataset.delOrder}`, { method: 'DELETE' });
            showToast(`Order ${label} deleted.`, 'success');
            await refreshAllData();
          },
        });
      });
    });
  }

  // --- TAB 4: SAVED CUSTOMER ADDRESSES ---
  function renderCustomersTab() {
    const rows =
      state.customers.length === 0
        ? `<tr><td colspan="6" style="text-align:center; padding:32px; color:var(--muted);">No saved customer addresses yet.</td></tr>`
        : state.customers
            .map(
              (c) => `
          <tr>
            <td data-label="Name"><strong>${escapeHtml(c.name)}</strong></td>
            <td data-label="Mobile">${escapeHtml(c.phone)}</td>
            <td data-label="Pincode"><span class="pill">${escapeHtml(c.pincode)}</span></td>
            <td data-label="Address" style="max-width:300px;">${escapeHtml(c.address)}</td>
            <td data-label="Orders">${c.order_count} orders • <strong>${formatMoney(c.total_spent)}</strong></td>
            <td data-label="Actions">
              <div style="display:flex; gap:6px; flex-wrap:wrap; justify-content:flex-end;">
                <a href="https://wa.me/91${escapeHtml(c.phone)}?text=${encodeURIComponent(
                  `Namaste ${c.name} ji! ${state.settings.store_name || 'Vastra Studio'} se sampark karne ke liye dhanyavaad.`
                )}" target="_blank" rel="noopener" class="btn btn-whatsapp btn-sm">WhatsApp</a>
                <button type="button" class="btn btn-danger btn-sm" data-del-customer="${escapeHtml(c.phone)}" data-del-cust-name="${escapeHtml(c.name)}">Delete</button>
              </div>
            </td>
          </tr>
        `
            )
            .join('');

    $('#tab-customers').innerHTML = `
      <div class="panel-card">
        <div class="panel-head">
          <h3>Saved Customer Address Book (${state.customers.length})</h3>
          <span class="pill">Auto-saved Number, Name, Pincode &amp; Address</span>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Customer Name</th>
                <th>Mobile Number</th>
                <th>Pincode</th>
                <th>Saved Delivery Address</th>
                <th>Orders &amp; COD Total</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      </div>
    `;

    $('#tab-customers').querySelectorAll('[data-del-customer]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const phone = btn.dataset.delCustomer;
        const name = btn.dataset.delCustName;
        openDeleteConfirm({
          title: 'Delete Saved Address?',
          message: `Kya aap ${name} (${phone}) ka saved address delete karna chahte hain?`,
          onConfirm: async () => {
            await api(`/api/admin/customers/${encodeURIComponent(phone)}`, { method: 'DELETE' });
            showToast('Customer address deleted.', 'success');
            await refreshAllData();
          },
        });
      });
    });
  }

  // --- TAB 5: STORE & WHATSAPP SETTINGS ---
  function renderSettingsTab() {
    const s = state.settings;
    const mode = s.whatsapp_auto_mode || 'wa_link';

    $('#tab-settings').innerHTML = `
      <form id="settingsForm" class="panel-card">
        <div class="panel-head">
          <h3>Store &amp; WhatsApp Configuration</h3>
          <span class="pill pill-green">100% COD Enabled</span>
        </div>

        <div class="form-grid-2">
          <div class="form-group">
            <label for="stName">Store Name *</label>
            <input type="text" id="stName" value="${escapeHtml(s.store_name || '')}" required />
          </div>
          <div class="form-group">
            <label for="stWa">Store WhatsApp Number (with 91 country code) *</label>
            <input type="text" id="stWa" value="${escapeHtml(s.store_whatsapp || '')}" placeholder="e.g. 919876543210" required />
            <div class="hint">Customer order details isi WhatsApp number par bheje jayenge.</div>
          </div>
        </div>

        <div class="form-group">
          <label for="stTagline">Store Tagline</label>
          <input type="text" id="stTagline" value="${escapeHtml(s.store_tagline || '')}" />
        </div>

        <div class="form-group">
          <label for="stAnnouncement">Top Announcement Bar Text</label>
          <input type="text" id="stAnnouncement" value="${escapeHtml(s.announcement_text || '')}" />
        </div>

        <div class="form-grid-3">
          <div class="form-group">
            <label for="stAddress">Shop Address</label>
            <input type="text" id="stAddress" value="${escapeHtml(s.store_address || '')}" />
          </div>
          <div class="form-group">
            <label for="stDelivery">COD Delivery Charge (₹)</label>
            <input type="number" id="stDelivery" min="0" value="${escapeHtml(s.delivery_charge || '0')}" />
          </div>
          <div class="form-group">
            <label for="stFreeAbove">Free Delivery Above (₹)</label>
            <input type="number" id="stFreeAbove" min="0" value="${escapeHtml(s.free_delivery_above || '999')}" />
          </div>
        </div>

        <hr style="border:none; border-top:1px solid var(--border); margin:20px 0;" />

        <div class="form-group">
          <label for="stWaMode">WhatsApp Notification Mode</label>
          <select id="stWaMode">
            <option value="wa_link" ${mode === 'wa_link' ? 'selected' : ''}>Instant WhatsApp Click-to-Chat (Free — Works Immediately)</option>
            <option value="meta_cloud" ${mode === 'meta_cloud' ? 'selected' : ''}>Meta WhatsApp Cloud API (Automatic Server Push + Click-to-Chat)</option>
            <option value="webhook" ${mode === 'webhook' ? 'selected' : ''}>Custom Webhook (Interakt / WATI / n8n / Make)</option>
          </select>
        </div>

        <div id="metaApiFields" class="${mode === 'meta_cloud' ? '' : 'hidden'} form-grid-2">
          <div class="form-group">
            <label for="stMetaPhoneId">Meta Phone Number ID</label>
            <input type="text" id="stMetaPhoneId" value="${escapeHtml(s.whatsapp_meta_phone_id || '')}" placeholder="e.g. 109876543210987" />
          </div>
          <div class="form-group">
            <label for="stMetaToken">Meta Permanent Access Token</label>
            <input type="password" id="stMetaToken" value="${escapeHtml(s.whatsapp_meta_token || '')}" placeholder="EAAG..." />
          </div>
        </div>

        <div id="webhookFields" class="${mode === 'webhook' ? '' : 'hidden'} form-group">
          <label for="stWebhookUrl">Custom WhatsApp Webhook URL</label>
          <input type="url" id="stWebhookUrl" value="${escapeHtml(s.whatsapp_webhook_url || '')}" placeholder="https://your-automation-webhook.example/order" />
        </div>

        <hr style="border:none; border-top:1px solid var(--border); margin:22px 0;" />

        <div class="panel-head" style="margin-bottom:10px;">
          <h3>✈️ Telegram Bulk Orders Setup (Optional — Free)</h3>
          <span class="pill pill-tg">Counting + Price, Name, Pincode, Address, Number</span>
        </div>
        <p style="margin:0 0 14px; font-size:12.5px; color:var(--muted);">
          1) Telegram par <strong>@BotFather</strong> se <code>/newbot</code> banakar Token copy karein.<br />
          2) Apne naye bot (ya Telegram group jahan bot add ho) me <strong>hi</strong> likh kar bhejein.<br />
          3) Yahan Token paste karein aur <strong>Auto-Find Chat ID</strong> button dabayein — Chat ID apne aap fill ho jayegi!
        </p>

        <div class="form-grid-2">
          <div class="form-group">
            <label for="stTgToken">Telegram Bot Token</label>
            <input type="text" id="stTgToken" value="${escapeHtml(s.telegram_bot_token || '')}" placeholder="e.g. 123456789:AAH..." />
          </div>
          <div class="form-group">
            <label for="stTgChatId">Telegram Chat ID / Group ID</label>
            <div style="display:flex; gap:8px; flex-wrap:wrap;">
              <input type="text" id="stTgChatId" value="${escapeHtml(s.telegram_chat_id || '')}" placeholder="e.g. 987654321 or -100..." style="flex:1; min-width:160px;" />
              <button type="button" class="btn btn-telegram btn-sm" id="detectTgChatBtn" style="white-space:nowrap;">Auto-Find Chat ID</button>
            </div>
            <div class="hint" id="tgDetectHint"></div>
          </div>
        </div>

        <hr style="border:none; border-top:1px solid var(--border); margin:22px 0;" />

        <div class="panel-head" style="margin-bottom:10px;">
          <h3>📣 Meta Pixel (Facebook &amp; Instagram Sales Ads)</h3>
          <span class="pill pill-green">Auto-Tracks Purchase (COD)</span>
        </div>
        <div class="form-group">
          <label for="stMetaPixel">Meta Pixel ID (Optional — for lower Ad cost)</label>
          <input type="text" id="stMetaPixel" value="${escapeHtml(s.meta_pixel_id || '')}" placeholder="e.g. 123456789012345" />
          <div class="hint">Meta Events Manager se apna Pixel ID yahan paste karein — website automatically PageView, ViewContent, AddToCart, InitiateCheckout aur Purchase (COD Order) track karegi!</div>
        </div>

        <button type="submit" class="btn btn-primary">Save Store Settings</button>
      </form>

      <form id="changePasswordForm" class="panel-card">
        <div class="panel-head">
          <h3>Change Admin Password</h3>
        </div>
        <div class="form-grid-2">
          <div class="form-group">
            <label for="cpCurrent">Current Password</label>
            <input type="password" id="cpCurrent" required />
          </div>
          <div class="form-group">
            <label for="cpNew">New Password (min 6 characters)</label>
            <input type="password" id="cpNew" minlength="6" required />
          </div>
        </div>
        <button type="submit" class="btn btn-outline">Update Password</button>
      </form>
    `;

    $('#stWaMode').addEventListener('change', (e) => {
      $('#metaApiFields').classList.toggle('hidden', e.target.value !== 'meta_cloud');
      $('#webhookFields').classList.toggle('hidden', e.target.value !== 'webhook');
    });

    $('#detectTgChatBtn')?.addEventListener('click', async () => {
      const token = $('#stTgToken').value.trim();
      const hint = $('#tgDetectHint');
      if (!token) {
        showToast('Pehle Telegram Bot Token paste karein!', 'error');
        return;
      }
      hint.textContent = 'Telegram chat dhoondh rahe hain...';
      try {
        const res = await api('/api/admin/telegram/detect-chat', {
          method: 'POST',
          body: JSON.stringify({ botToken: token }),
        });
        if (!res.chats || res.chats.length === 0) {
          hint.textContent = 'Koi chat nahi mili. Pehle apne Telegram bot ko "hi" bhejein, phir dobara click karein.';
          return;
        }
        const latest = res.chats[res.chats.length - 1];
        $('#stTgChatId').value = latest.id;
        hint.textContent = `✓ Chat mil gayi: ${latest.label} (${latest.id}) — ab "Save Store Settings" click karein!`;
        showToast(`Telegram Chat ID mil gayi: ${latest.id}`, 'success');
      } catch (err) {
        hint.textContent = err.message;
        showToast(err.message, 'error');
      }
    });

    $('#settingsForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await api('/api/admin/settings', {
          method: 'PUT',
          body: JSON.stringify({
            store_name: $('#stName').value.trim(),
            store_whatsapp: $('#stWa').value.trim(),
            store_tagline: $('#stTagline').value.trim(),
            announcement_text: $('#stAnnouncement').value.trim(),
            store_address: $('#stAddress').value.trim(),
            delivery_charge: $('#stDelivery').value.trim(),
            free_delivery_above: $('#stFreeAbove').value.trim(),
            whatsapp_auto_mode: $('#stWaMode').value,
            whatsapp_meta_phone_id: $('#stMetaPhoneId').value.trim(),
            whatsapp_meta_token: $('#stMetaToken').value.trim(),
            whatsapp_webhook_url: $('#stWebhookUrl').value.trim(),
            telegram_bot_token: $('#stTgToken').value.trim(),
            telegram_chat_id: $('#stTgChatId').value.trim(),
            meta_pixel_id: $('#stMetaPixel').value.trim(),
          }),
        });
        showToast('Store, WhatsApp & Telegram settings saved!', 'success');
        await refreshAllData();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    $('#changePasswordForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await api('/api/admin/change-password', {
          method: 'POST',
          body: JSON.stringify({
            currentPassword: $('#cpCurrent').value,
            newPassword: $('#cpNew').value,
          }),
        });
        $('#cpCurrent').value = '';
        $('#cpNew').value = '';
        showToast('Admin password changed successfully!', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  }

  // --- PRODUCT EDITOR MODAL (UPLOAD + EDIT CLOTH) ---
  function openProductEditor(product) {
    $('#productEditorTitle').textContent = product ? 'Edit Cloth Details' : 'Upload New Cloth';
    $('#peId').value = product ? String(product.id) : '';
    $('#peTitle').value = product ? product.title : '';
    $('#peCategory').value = product ? product.category : 'Men';
    $('#pePrice').value = product ? String(product.price) : '';
    $('#peMrp').value = product ? String(product.mrp) : '';
    $('#peBadge').value = product ? product.badge : '';
    $('#peColor').value = product ? product.color : '';
    $('#peFabric').value = product ? product.fabric : '';
    $('#peDescription').value = product ? product.description : '';
    $('#peInStock').checked = product ? Boolean(product.in_stock) : true;
    $('#peIsActive').checked = product ? Boolean(product.is_active) : true;
    $('#deleteInsideEditorBtn')?.classList.toggle('hidden', !product);

    state.editorImages = product ? [...product.images] : [];
    const prodSizes = product ? product.sizes : ['S', 'M', 'L', 'XL'];
    state.editorSizes = new Set(prodSizes.filter((s) => PRESET_SIZES.includes(s)));
    const extraSizes = prodSizes.filter((s) => !PRESET_SIZES.includes(s));
    $('#peCustomSizes').value = extraSizes.join(', ');
    $('#peImageUrlInput').value = '';

    renderEditorThumbs();
    renderEditorSizeChips();
    $('#productEditorBackdrop').classList.add('open');
  }

  function closeProductEditor() {
    $('#productEditorBackdrop').classList.remove('open');
  }

  function openBulkUploadModal() {
    state.bulkFiles = [];
    $('#bulkFileInput').value = '';
    $('#bulkFilesSummary').textContent = 'Click to Select 10, 50, 100+ Cloth Photos';
    $('#bulkProgressBox').classList.add('hidden');
    $('#bulkProgressBar').style.width = '0%';
    $('#startBulkUploadBtn').disabled = false;
    $('#startBulkUploadBtn').textContent = '⚡ Start Bulk Upload';
    $('#bulkUploadBackdrop').classList.add('open');
  }

  function closeBulkUploadModal() {
    $('#bulkUploadBackdrop').classList.remove('open');
  }

  async function uploadRawImageFile(file) {
    const token = getSavedToken();
    const res = await fetch(apiUrl('/api/admin/upload'), {
      method: 'POST',
      credentials: API_BASE ? 'omit' : 'same-origin',
      headers: {
        'Content-Type': file.type || 'image/jpeg',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: file,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.url) {
      throw new Error(data.error || `Upload failed for ${file.name}`);
    }
    return data.url;
  }

  function renderEditorThumbs() {
    const wrap = $('#peThumbList');
    wrap.innerHTML = state.editorImages
      .map(
        (url, idx) => `
      <div class="uploaded-thumb-item">
        <img src="${escapeHtml(mediaUrl(url))}" alt="Product photo ${idx + 1}" />
        <button type="button" class="thumb-remove" data-remove-img="${idx}" title="Remove photo">&times;</button>
      </div>
    `
      )
      .join('');

    wrap.querySelectorAll('[data-remove-img]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.editorImages.splice(Number(btn.dataset.removeImg), 1);
        renderEditorThumbs();
      });
    });
  }

  function renderEditorSizeChips() {
    const wrap = $('#peSizeChips');
    wrap.innerHTML = PRESET_SIZES.map(
      (sz) => `
      <button type="button" class="size-toggle-chip ${state.editorSizes.has(sz) ? 'active' : ''}" data-pick-size="${escapeHtml(sz)}">
        ${escapeHtml(sz)}
      </button>
    `
    ).join('');

    wrap.querySelectorAll('[data-pick-size]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sz = btn.dataset.pickSize;
        if (state.editorSizes.has(sz)) state.editorSizes.delete(sz);
        else state.editorSizes.add(sz);
        renderEditorSizeChips();
      });
    });
  }

  function fileToDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('Could not read file.'));
      reader.readAsDataURL(file);
    });
  }

  async function handleFileUploads(files) {
    if (!files || files.length === 0) return;
    showToast(`Uploading ${files.length} image(s)...`);
    for (const file of Array.from(files)) {
      if (!file.type.startsWith('image/')) {
        showToast(`Skipped "${file.name}" (not an image).`, 'error');
        continue;
      }
      try {
        const dataUrl = await fileToDataUrl(file);
        const res = await api('/api/admin/upload', {
          method: 'POST',
          body: JSON.stringify({ image: dataUrl }),
        });
        if (res.url) {
          state.editorImages.push(res.url);
          renderEditorThumbs();
        }
      } catch (err) {
        showToast(err.message, 'error');
      }
    }
    showToast('Photo upload complete!', 'success');
  }

  // --- GLOBAL EVENTS ---
  function bindEvents() {
    $('#togglePwdBtn')?.addEventListener('click', () => {
      const pwd = $('#loginPassword');
      const isHidden = pwd.type === 'password';
      pwd.type = isHidden ? 'text' : 'password';
      $('#togglePwdBtn').textContent = isHidden ? 'Hide' : 'Show';
    });

    $('#adminLoginForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      setLoginError('');
      const btn = $('#loginSubmitBtn');
      btn.disabled = true;
      btn.textContent = 'Signing in...';
      try {
        const data = await api('/api/admin/login', {
          method: 'POST',
          body: JSON.stringify({
            username: $('#loginUsername').value.trim(),
            password: $('#loginPassword').value,
          }),
        });
        if (data.token) saveToken(data.token);
        state.admin = data.admin;
        showAdminShell();
        await refreshAllData();
        showToast('Welcome to Vastra Admin Panel!', 'success');
      } catch (err) {
        setLoginError(escapeHtml(err.message));
        showToast(err.message, 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Sign In to Admin Panel';
      }
    });

    $('#logoutBtn').addEventListener('click', async () => {
      await api('/api/admin/logout', { method: 'POST' }).catch(() => {});
      saveToken('');
      showLogin();
      showToast('Logged out.');
    });

    document.querySelectorAll('.nav-item, .mobile-tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    $('#mobileMenuBtn').addEventListener('click', () => {
      const opening = !$('#adminSidebar').classList.contains('mobile-open');
      $('#adminSidebar').classList.toggle('mobile-open', opening);
      $('#sidebarBackdrop')?.classList.toggle('open', opening);
    });
    $('#sidebarBackdrop')?.addEventListener('click', closeMobileSidebar);
    $('#sidebarCloseBtn')?.addEventListener('click', closeMobileSidebar);

    $('#topbarSendAllTgBtn')?.addEventListener('click', () => {
      if (state.orders.length === 0) {
        showToast('Abhi koi order nahi hai!', 'error');
        return;
      }
      openTelegramModal(state.orders.map((o) => o.id));
    });

    $('#quickAddClothBtn').addEventListener('click', () => openProductEditor(null));
    $('#closeProductEditor').addEventListener('click', closeProductEditor);
    $('#cancelProductEditor').addEventListener('click', closeProductEditor);

    // Bulk Upload modal listeners
    $('#closeBulkUpload')?.addEventListener('click', closeBulkUploadModal);
    $('#cancelBulkUpload')?.addEventListener('click', closeBulkUploadModal);
    $('#bulkUploadDropzone')?.addEventListener('click', () => $('#bulkFileInput')?.click());
    $('#bulkFileInput')?.addEventListener('change', (e) => {
      state.bulkFiles = Array.from(e.target.files || []).filter((f) => f.type.startsWith('image/'));
      $('#bulkFilesSummary').textContent =
        state.bulkFiles.length > 0
          ? `✅ ${state.bulkFiles.length} photo${state.bulkFiles.length === 1 ? '' : 's'} selected — ready to upload!`
          : 'Click to Select 10, 50, 100+ Cloth Photos';
    });

    $('#bulkUploadForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (state.bulkFiles.length === 0) {
        showToast('Pehle kam se kam 1 photo select karein!', 'error');
        return;
      }

      const mode = $('#bulkMode').value;
      const prefix = $('#bulkTitlePrefix').value.trim() || 'Fashion Cloth';
      const category = $('#bulkCategory').value.trim() || 'Full Combo';
      const price = Number($('#bulkPrice').value) || 999;
      const mrp = Number($('#bulkMrp').value) || price;
      const sizes = $('#bulkSizes')
        .value.split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      const btn = $('#startBulkUploadBtn');
      btn.disabled = true;
      btn.textContent = 'Uploading...';
      $('#bulkProgressBox').classList.remove('hidden');

      try {
        const total = state.bulkFiles.length;
        const uploadedUrls = [];

        for (let i = 0; i < total; i++) {
          const file = state.bulkFiles[i];
          $('#bulkProgressText').textContent = `Uploading photo ${i + 1} / ${total}...`;
          $('#bulkProgressBar').style.width = `${Math.round(((i + 1) / total) * 100)}%`;

          const url = await uploadRawImageFile(file);
          uploadedUrls.push(url);

          if (mode === 'separate') {
            await api('/api/admin/products', {
              method: 'POST',
              body: JSON.stringify({
                title: `${prefix} #${i + 1}`,
                category,
                price,
                mrp,
                sizes: sizes.length ? sizes : ['S', 'M', 'L', 'XL'],
                images: [url],
                badge: 'New Arrival',
                in_stock: true,
                is_active: true,
              }),
            });
          }
        }

        if (mode === 'single_combo' && uploadedUrls.length > 0) {
          $('#bulkProgressText').textContent = `Publishing combo with ${uploadedUrls.length} photos...`;
          await api('/api/admin/products', {
            method: 'POST',
            body: JSON.stringify({
              title: prefix,
              category,
              price,
              mrp,
              sizes: sizes.length ? sizes : ['S', 'M', 'L', 'XL'],
              images: uploadedUrls,
              badge: 'Full Combo',
              in_stock: true,
              is_active: true,
            }),
          });
        }

        closeBulkUploadModal();
        showToast(`✅ ${uploadedUrls.length} photos live upload ho gayi!`, 'success');
        await refreshAllData();
      } catch (err) {
        showToast(err.message, 'error');
        btn.disabled = false;
        btn.textContent = '⚡ Start Bulk Upload';
      }
    });

    $('#deleteInsideEditorBtn')?.addEventListener('click', () => {
      const id = $('#peId').value;
      const title = $('#peTitle').value.trim() || 'this cloth';
      if (!id) return;
      openDeleteConfirm({
        title: 'Delete Cloth?',
        message: `Kya aap "${title}" ko store se permanently delete karna chahte hain?`,
        onConfirm: async () => {
          await api(`/api/admin/products/${id}`, { method: 'DELETE' });
          closeProductEditor();
          showToast('Cloth deleted from store.', 'success');
          await refreshAllData();
        },
      });
    });

    $('#closeTelegramModal')?.addEventListener('click', closeTelegramModal);

    $('#tgSwitchAllBtn')?.addEventListener('click', () => {
      openTelegramModal(state.orders.map((o) => o.id));
    });
    $('#tgSwitchActiveBtn')?.addEventListener('click', () => {
      const ids = state.orders.filter((o) => o.status !== 'Cancelled').map((o) => o.id);
      if (ids.length === 0) return showToast('Koi active order nahi hai.', 'error');
      openTelegramModal(ids);
    });
    $('#tgSwitchUnsentBtn')?.addEventListener('click', () => {
      const ids = state.orders.filter((o) => !o.telegram_sent).map((o) => o.id);
      if (ids.length === 0) return showToast('Saare orders pehle hi Telegram par bheje ja chuke hain!');
      openTelegramModal(ids);
    });

    $('#tgDownloadBtn')?.addEventListener('click', () => {
      const text = $('#telegramPreviewText').textContent || '';
      if (!text) return;
      const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `telegram-orders-${new Date().toISOString().slice(0, 10)}.txt`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast('Orders .txt file download ho gayi — ab Telegram me share kar dein!', 'success');
    });

    $('#tgDirectSendBtn')?.addEventListener('click', async () => {
      const hasBot = Boolean((state.settings.telegram_bot_token || '').trim() && (state.settings.telegram_chat_id || '').trim());
      if (!hasBot) {
        closeTelegramModal();
        switchTab('settings');
        showToast('Telegram Bot Token aur Chat ID yahan save karein!');
        return;
      }

      const btn = $('#tgDirectSendBtn');
      btn.disabled = true;
      btn.textContent = 'Telegram par bhej rahe hain...';
      try {
        const res = await api('/api/admin/telegram/send', {
          method: 'POST',
          body: JSON.stringify({ orderIds: state.telegramModalOrderIds }),
        });
        state.selectedOrderIds.clear();
        closeTelegramModal();
        showToast(res.message || 'Orders Telegram par bhej diye gaye!', 'success');
        await refreshAllData();
      } catch (err) {
        showToast(err.message, 'error');
        btn.disabled = false;
        btn.textContent = `✈️ Direct Send ${state.telegramModalOrderIds.length} Orders via Telegram Bot`;
      }
    });

    $('#tgShareLinkBtn')?.addEventListener('click', async () => {
      if (state.telegramModalOrderIds.length > 0) {
        await api('/api/admin/telegram/mark-sent', {
          method: 'POST',
          body: JSON.stringify({ orderIds: state.telegramModalOrderIds }),
        }).catch(() => {});
        state.selectedOrderIds.clear();
        await refreshAllData();
      }
    });

    $('#tgCopyBtn')?.addEventListener('click', async () => {
      const text = $('#telegramPreviewText').textContent;
      try {
        await navigator.clipboard.writeText(text);
        if (state.telegramModalOrderIds.length > 0) {
          await api('/api/admin/telegram/mark-sent', {
            method: 'POST',
            body: JSON.stringify({ orderIds: state.telegramModalOrderIds }),
          }).catch(() => {});
          state.selectedOrderIds.clear();
          await refreshAllData();
        }
        showToast('Saare orders counting ke sath copy ho gaye — ab Telegram me paste kar dein!', 'success');
      } catch {
        showToast('Copy failed — text manually select karein.', 'error');
      }
    });

    $('#closeConfirmDelete')?.addEventListener('click', closeDeleteConfirm);
    $('#cancelConfirmDelete')?.addEventListener('click', closeDeleteConfirm);
    $('#proceedConfirmDelete')?.addEventListener('click', async () => {
      if (!pendingDeleteAction) return;
      const btn = $('#proceedConfirmDelete');
      btn.disabled = true;
      btn.textContent = 'Deleting...';
      try {
        await pendingDeleteAction();
        closeDeleteConfirm();
      } catch (err) {
        showToast(err.message, 'error');
        btn.disabled = false;
        btn.textContent = 'Haan, Delete Karein';
      }
    });

    // Upload dropzone
    const dz = $('#uploadDropzone');
    const fileInput = $('#peFileInput');
    dz.addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', (e) => {
      handleFileUploads(e.target.files);
      fileInput.value = '';
    });
    dz.addEventListener('dragover', (e) => {
      e.preventDefault();
      dz.classList.add('dragover');
    });
    dz.addEventListener('dragleave', () => dz.classList.remove('dragover'));
    dz.addEventListener('drop', (e) => {
      e.preventDefault();
      dz.classList.remove('dragover');
      handleFileUploads(e.dataTransfer.files);
    });

    $('#addImageUrlBtn').addEventListener('click', () => {
      const url = $('#peImageUrlInput').value.trim();
      if (!url) return;
      state.editorImages.push(url);
      $('#peImageUrlInput').value = '';
      renderEditorThumbs();
    });

    $('#productEditorForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const customSizes = $('#peCustomSizes')
        .value.split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const sizes = [...new Set([...state.editorSizes, ...customSizes])];

      if (state.editorImages.length === 0) {
        showToast('Please upload at least one cloth photo.', 'error');
        return;
      }
      if (sizes.length === 0) {
        showToast('Please select at least one size.', 'error');
        return;
      }

      const payload = {
        title: $('#peTitle').value.trim(),
        category: $('#peCategory').value.trim(),
        price: Number($('#pePrice').value),
        mrp: Number($('#peMrp').value) || Number($('#pePrice').value),
        badge: $('#peBadge').value,
        color: $('#peColor').value.trim(),
        fabric: $('#peFabric').value.trim(),
        description: $('#peDescription').value.trim(),
        sizes,
        images: state.editorImages,
        in_stock: $('#peInStock').checked,
        is_active: $('#peIsActive').checked,
      };

      const id = $('#peId').value;
      const btn = $('#saveProductBtn');
      btn.disabled = true;
      btn.textContent = 'Saving...';

      try {
        if (id) {
          await api(`/api/admin/products/${id}`, {
            method: 'PUT',
            body: JSON.stringify(payload),
          });
          showToast('Cloth updated live on storefront!', 'success');
        } else {
          await api('/api/admin/products', {
            method: 'POST',
            body: JSON.stringify(payload),
          });
          showToast('New cloth uploaded & live on storefront!', 'success');
        }
        closeProductEditor();
        await refreshAllData();
      } catch (err) {
        showToast(err.message, 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Save & Publish Cloth';
      }
    });
  }

  bindEvents();
  checkSession();
})();
