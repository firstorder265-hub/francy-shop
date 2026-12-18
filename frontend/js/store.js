(() => {
  const API_BASE = String(window.API_BASE_URL || '').replace(/\/+$/, '');
  const apiUrl = (p) => `${API_BASE}${p}`;
  const mediaUrl = (u) => {
    if (!u) return '';
    if (/^https?:\/\//i.test(u) || u.startsWith('data:')) return u;
    return u.startsWith('/uploads/') && API_BASE ? `${API_BASE}${u}` : u;
  };
  const hydrateMedia = (p) => (p ? { ...p, images: (p.images || []).map(mediaUrl) } : p);

  const CART_KEY = 'vastra_cart_v1';
  const ADDR_KEY = 'vastra_saved_address_v1';

  const state = {
    settings: {
      store_name: 'Vastra Studio',
      store_tagline: 'Curated Contemporary & Ethnic Clothing — 100% Cash on Delivery',
      store_whatsapp: '919876543210',
      store_phone_display: '+91 98765 43210',
      store_address: '',
      currency_symbol: '₹',
      delivery_charge: 0,
      free_delivery_above: 999,
      announcement_text: '',
    },
    products: [],
    totalProductsCount: 0,
    pageSize: 36,
    loadingMore: false,
    categories: ['All'],
    categoryThumbs: {},
    activeCategory: 'All',
    search: '',
    sort: 'newest',
    cardSelectedSizes: {}, // { [productId]: 'M' }
    cart: [], // [{ productId, title, size, qty, price, mrp, image }]
    savedAddress: {
      phone: '',
      name: '',
      pincode: '',
      address: '',
    },
    drawerMode: 'bag', // 'bag' | 'checkout'
    detailProduct: null,
    detailSize: '',
    detailQty: 1,
    detailImgIdx: 0,
    showSizeGuide: false,
    lastBookedOrder: null,
  };

  // --- META PIXEL (FACEBOOK / INSTAGRAM ADS TRACKING) ---
  let pixelInitializedId = '';

  function initMetaPixel(rawPixelId) {
    const pixelId = String(rawPixelId || '').replace(/\D+/g, '');
    if (!pixelId || pixelInitializedId === pixelId) return;
    pixelInitializedId = pixelId;

    if (!window.fbq) {
      const n = (window.fbq = function () {
        n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments);
      });
      if (!window._fbq) window._fbq = n;
      n.push = n;
      n.loaded = true;
      n.version = '2.0';
      n.queue = [];
      const s = document.createElement('script');
      s.async = true;
      s.src = 'https://connect.facebook.net/en_US/fbevents.js';
      document.head.appendChild(s);
    }

    window.fbq('init', pixelId);
    window.fbq('track', 'PageView');
  }

  function trackPixelEvent(eventName, params = {}) {
    try {
      if (pixelInitializedId && typeof window.fbq === 'function') {
        window.fbq('track', eventName, params);
      }
    } catch {}
  }

  // --- HELPERS ---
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
    }, 2600);
  }

  function loadLocalState() {
    try {
      const savedCart = JSON.parse(localStorage.getItem(CART_KEY) || '[]');
      if (Array.isArray(savedCart)) state.cart = savedCart;
    } catch {}
    try {
      const savedAddr = JSON.parse(localStorage.getItem(ADDR_KEY) || 'null');
      if (savedAddr && typeof savedAddr === 'object') {
        state.savedAddress = {
          phone: savedAddr.phone || '',
          name: savedAddr.name || '',
          pincode: savedAddr.pincode || '',
          address: savedAddr.address || '',
        };
      }
    } catch {}
  }

  function persistCart() {
    localStorage.setItem(CART_KEY, JSON.stringify(state.cart));
    updateBagBadge();
  }

  function persistAddressLocally(addr) {
    state.savedAddress = {
      phone: String(addr.phone || '').replace(/\D+/g, '').slice(-10),
      name: String(addr.name || '').trim(),
      pincode: String(addr.pincode || '').replace(/\D+/g, '').slice(0, 6),
      address: String(addr.address || '').trim(),
    };
    localStorage.setItem(ADDR_KEY, JSON.stringify(state.savedAddress));
  }

  function computeCartTotals() {
    const subtotal = state.cart.reduce((sum, item) => sum + Number(item.price) * Number(item.qty), 0);
    const totalQty = state.cart.reduce((sum, item) => sum + Number(item.qty), 0);
    let delivery = Number(state.settings.delivery_charge) || 0;
    const freeAbove = Number(state.settings.free_delivery_above) || 0;
    if (subtotal === 0 || (freeAbove > 0 && subtotal >= freeAbove)) {
      delivery = 0;
    }
    return { subtotal, delivery, total: subtotal + delivery, totalQty };
  }

  function updateBagBadge() {
    const { totalQty, total } = computeCartTotals();
    $('#bagCount').textContent = String(totalQty);

    const mobileBar = $('#mobileBagBar');
    if (mobileBar) {
      const show = totalQty > 0;
      mobileBar.classList.toggle('visible', show);
      document.body.classList.toggle('has-mobile-bag', show);
      if (show) {
        $('#mobileBagBarCount').textContent = `${totalQty} ${totalQty === 1 ? 'item' : 'items'} in Bag`;
        $('#mobileBagBarTotal').textContent = `${formatMoney(total)} • Cash on Delivery`;
      }
    }
  }

  // --- MODAL & DRAWER CONTROL ---
  function closeAllOverlays() {
    $('#backdrop').classList.remove('open');
    document.querySelectorAll('.modal.open').forEach((m) => m.classList.remove('open'));
    $('#bagDrawer').classList.remove('open');
    document.body.style.overflow = '';
  }

  function openModal(id) {
    closeAllOverlays();
    $('#backdrop').classList.add('open');
    const el = document.getElementById(id);
    if (el) el.classList.add('open');
    document.body.style.overflow = 'hidden';
  }

  function openBagDrawer(mode = 'bag') {
    closeAllOverlays();
    state.drawerMode = mode;
    $('#backdrop').classList.add('open');
    $('#bagDrawer').classList.add('open');
    document.body.style.overflow = 'hidden';
    renderDrawer();
  }

  // --- STORE INITIALIZATION & SERVER-SIDE PAGINATION ---
  async function loadStore() {
    try {
      const res = await fetch(apiUrl(`/api/store?limit=${state.pageSize}&offset=0`));
      if (!res.ok) throw new Error('Unable to load store');
      const data = await res.json();
      state.settings = { ...state.settings, ...(data.settings || {}) };
      state.products = Array.isArray(data.products) ? data.products.map(hydrateMedia) : [];
      state.totalProductsCount = Number(data.totalCount ?? state.products.length) || 0;
      state.categories = Array.isArray(data.categories) ? data.categories : ['All'];

      // Refresh prices for cart items that are in the current page
      const productMap = new Map(state.products.map((p) => [p.id, p]));
      state.cart = state.cart.map((item) => {
        const p = productMap.get(item.productId);
        if (!p) return { ...item, image: mediaUrl(item.image) };
        return {
          ...item,
          title: p.title,
          price: p.price,
          mrp: p.mrp,
          image: p.images[0] || mediaUrl(item.image),
        };
      });
      persistCart();

      applySettingsToUI();
      renderCategories();
      renderProducts();

      // Deep-link support: /?product=123 (fetches from server even if past page 1)
      const params = new URLSearchParams(window.location.search);
      const pid = Number(params.get('product'));
      if (pid) {
        if (productMap.has(pid)) {
          openProductDetail(pid);
        } else {
          const singleRes = await fetch(apiUrl(`/api/products/${pid}`)).catch(() => null);
          if (singleRes && singleRes.ok) {
            const singleData = await singleRes.json();
            if (singleData.product) {
              const hydrated = hydrateMedia(singleData.product);
              state.products.unshift(hydrated);
              openProductDetail(hydrated.id);
            }
          }
        }
      }
    } catch (err) {
      $('#productGrid').innerHTML = `
        <div class="empty-state">
          <h3>Unable to load collection</h3>
          <p>${escapeHtml(err.message)}</p>
          <button class="btn btn-primary" onclick="location.reload()">Try Again</button>
        </div>
      `;
    }
  }

  let fetchSeq = 0;
  async function fetchProductsPage({ append = false } = {}) {
    if (append && (state.loadingMore || state.products.length >= state.totalProductsCount)) {
      return;
    }
    const seq = ++fetchSeq;
    const offset = append ? state.products.length : 0;
    const params = new URLSearchParams({
      limit: String(state.pageSize),
      offset: String(offset),
      category: state.activeCategory === 'All' ? '' : state.activeCategory,
      search: state.search.trim(),
      sort: state.sort,
    });

    if (append) {
      state.loadingMore = true;
    }

    try {
      const res = await fetch(apiUrl(`/api/products?${params.toString()}`));
      if (!res.ok) throw new Error('Could not load products');
      const data = await res.json();
      if (seq !== fetchSeq) return; // Ignore stale response

      const fetched = Array.isArray(data.products) ? data.products.map(hydrateMedia) : [];
      state.totalProductsCount = Number(data.totalCount ?? fetched.length) || 0;
      if (append) {
        const seen = new Set(state.products.map((p) => p.id));
        const newlyAdded = [];
        for (const p of fetched) {
          if (!seen.has(p.id)) {
            state.products.push(p);
            newlyAdded.push(p);
          }
        }
        if (newlyAdded.length > 0) {
          appendProductCards(newlyAdded);
        }
      } else {
        state.products = fetched;
        renderProducts();
      }
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      state.loadingMore = false;
      checkInfiniteScrollFill();
    }
  }

  let infiniteObserver = null;
  function setupInfiniteScroll() {
    const sentinel = $('#infiniteSentinel');
    if (!sentinel) return;
    if ('IntersectionObserver' in window) {
      infiniteObserver = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            fetchProductsPage({ append: true });
          }
        },
        { rootMargin: '1200px 0px' }
      );
      infiniteObserver.observe(sentinel);
    }
    window.addEventListener('scroll', checkInfiniteScrollFill, { passive: true });
  }

  function checkInfiniteScrollFill() {
    if (state.loadingMore || state.products.length >= state.totalProductsCount) return;
    const sentinel = $('#infiniteSentinel');
    if (!sentinel) return;
    const rect = sentinel.getBoundingClientRect();
    if (rect.top <= window.innerHeight + 1200) {
      fetchProductsPage({ append: true });
    }
  }

  function applySettingsToUI() {
    const s = state.settings;
    document.title = `${s.store_name} — Fashion Store (Cash on Delivery)`;
    $('#brandName').textContent = s.store_name;
    const markEl = $('#brandMark');
    if (markEl) {
      markEl.textContent = (s.store_name || 'F').trim().charAt(0).toUpperCase();
    }
    $('#footerBrand').textContent = s.store_name;
    $('#footerTagline').textContent = s.store_tagline || '';
    $('#footerAddress').textContent = s.store_address || '';
    $('#footerCopy').textContent = `© ${new Date().getFullYear()} ${s.store_name}. All rights reserved.`;
    if (s.announcement_text) {
      $('#announcementBar').textContent = s.announcement_text;
    }

    const waPhone = String(s.store_whatsapp || '').replace(/\D+/g, '');
    const waSupportUrl = `https://wa.me/${waPhone}?text=${encodeURIComponent(
      `Namaste ${s.store_name}! Mujhe aapke clothing collection ke baare mein jankari chahiye.`
    )}`;
    $('#waFloatBtn').href = waSupportUrl;
    $('#footerWaSupport').href = waSupportUrl;
    if (s.meta_pixel_id) {
      initMetaPixel(s.meta_pixel_id);
    }
  }

  function renderCategories() {
    const wrap = $('#categoryPills');
    for (const p of state.products) {
      if (p.category && !state.categoryThumbs[p.category] && p.images && p.images[0]) {
        state.categoryThumbs[p.category] = p.images[0];
      }
    }
    const firstPhoto =
      state.categoryThumbs['Full Combo'] ||
      Object.values(state.categoryThumbs)[0] ||
      (state.products[0] && state.products[0].images && state.products[0].images[0]) ||
      '';

    wrap.innerHTML = state.categories
      .map((cat) => {
        const imgUrl = cat === 'All' ? firstPhoto : state.categoryThumbs[cat] || firstPhoto;
        const active = state.activeCategory === cat;
        return `
          <button type="button" class="story-cat-btn ${active ? 'active' : ''}" data-cat="${escapeHtml(cat)}">
            <span class="story-ring">
              <span class="story-avatar">
                ${imgUrl ? `<img src="${escapeHtml(imgUrl)}" alt="${escapeHtml(cat)}" loading="lazy" />` : escapeHtml(cat.slice(0, 2).toUpperCase())}
              </span>
            </span>
            <span class="story-label">${escapeHtml(cat === 'All' ? 'All Styles' : cat)}</span>
          </button>
        `;
      })
      .join('');
  }

  function buildProductCardHtml(p) {
    const selectedSize = state.cardSelectedSizes[p.id] || '';
    const imgSrc = p.images[0] || '';
    const savings = p.mrp - p.price;

    return `
      <article class="product-card" data-product-id="${p.id}">
        <div class="product-media" data-open-detail="${p.id}">
          <img src="${escapeHtml(imgSrc)}" alt="${escapeHtml(p.title)}" loading="lazy" decoding="async" />
          <div class="card-badges">
            <div>
              ${!p.in_stock ? `<span class="badge-pill badge-oos">Out of Stock</span>` : p.badge ? `<span class="badge-pill">${escapeHtml(p.badge)}</span>` : ''}
            </div>
            ${p.discountPercent > 0 ? `<span class="badge-pill badge-discount">${p.discountPercent}% OFF</span>` : ''}
          </div>
          <span class="cod-tag-float">✓ Cash on Delivery</span>
          ${p.images.length > 1 ? `<span class="photo-count-float">📷 ${p.images.length} Photos</span>` : ''}
        </div>

        <div class="product-body">
          <div class="product-meta-row">
            <span>${escapeHtml(p.category)}</span>
            ${p.color ? `<span>${escapeHtml(p.color)}</span>` : ''}
          </div>
          <h3 class="product-title" data-open-detail="${p.id}">${escapeHtml(p.title)}</h3>

          <div class="price-row">
            <span class="price-current">${formatMoney(p.price)}</span>
            ${p.mrp > p.price ? `<span class="price-mrp">${formatMoney(p.mrp)}</span>` : ''}
            ${savings > 0 ? `<span class="price-save">Save ${formatMoney(savings)}</span>` : ''}
          </div>

          <div class="card-size-label">Select Size:</div>
          <div class="card-sizes">
            ${p.sizes
              .map(
                (sz) => `
              <button type="button" class="size-chip ${selectedSize === sz ? 'selected' : ''}" data-card-size="${escapeHtml(sz)}" data-pid="${p.id}" ${!p.in_stock ? 'disabled' : ''}>
                ${escapeHtml(sz)}
              </button>
            `
              )
              .join('')}
          </div>

          <div class="card-actions">
            <button type="button" class="card-btn" data-card-add="${p.id}" ${!p.in_stock ? 'disabled' : ''}>
              Add to Bag
            </button>
            <button type="button" class="card-btn card-btn-buy" data-card-buy="${p.id}" ${!p.in_stock ? 'disabled' : ''}>
              Order (COD)
            </button>
          </div>
        </div>
      </article>
    `;
  }

  function appendProductCards(newItems) {
    const grid = $('#productGrid');
    if (!grid || !newItems.length) return;
    grid.insertAdjacentHTML('beforeend', newItems.map(buildProductCardHtml).join(''));
  }

  function renderProducts() {
    const grid = $('#productGrid');
    const visibleItems = state.products;
    const total = state.totalProductsCount;
    $('#catalogCount').textContent = `${total.toLocaleString('en-IN')} ${total === 1 ? 'style' : 'styles'} available${
      state.activeCategory !== 'All' ? ` in ${state.activeCategory}` : ''
    }`;

    if (visibleItems.length === 0) {
      grid.innerHTML = `
        <div class="empty-state">
          <h3>No clothes matched your filter</h3>
          <p>Try choosing another category or clearing your search.</p>
          <button type="button" class="btn btn-primary" id="resetFiltersBtn">View All Clothes</button>
        </div>
      `;
      const resetBtn = $('#resetFiltersBtn');
      if (resetBtn) {
        resetBtn.addEventListener('click', () => {
          state.activeCategory = 'All';
          state.search = '';
          $('#desktopSearch').value = '';
          $('#mobileSearch').value = '';
          $('#clearDesktopSearch').classList.remove('visible');
          renderCategories();
          fetchProductsPage({ append: false });
        });
      }
      return;
    }

    grid.innerHTML = visibleItems.map(buildProductCardHtml).join('');
    checkInfiniteScrollFill();
  }

  // --- ADD TO CART ---
  function addToCart(product, size, qty = 1) {
    if (!product || !product.in_stock) {
      showToast('This product is currently out of stock.', 'error');
      return false;
    }
    if (!size) {
      showToast('Kripya pehle apna size select karein!', 'error');
      return false;
    }

    const existing = state.cart.find((c) => c.productId === product.id && c.size === size);
    if (existing) {
      existing.qty = Math.min(20, existing.qty + qty);
    } else {
      state.cart.push({
        productId: product.id,
        title: product.title,
        size,
        qty,
        price: product.price,
        mrp: product.mrp,
        image: product.images[0] || '',
      });
    }
    persistCart();
    trackPixelEvent('AddToCart', {
      content_ids: [String(product.id)],
      content_name: product.title,
      content_type: 'product',
      value: Number(product.price) * Number(qty),
      currency: 'INR',
    });
    return true;
  }

  // --- PRODUCT DETAIL MODAL ---
  function openProductDetail(productId) {
    const product = state.products.find((p) => p.id === Number(productId));
    if (!product) return;

    state.detailProduct = product;
    state.detailSize = state.cardSelectedSizes[product.id] || '';
    state.detailQty = 1;
    state.detailImgIdx = 0;
    state.showSizeGuide = false;

    renderProductDetail();
    openModal('productModal');
    trackPixelEvent('ViewContent', {
      content_ids: [String(product.id)],
      content_name: product.title,
      content_type: 'product',
      value: Number(product.price),
      currency: 'INR',
    });
  }

  // --- GALLERY & FULLSCREEN LIGHTBOX NAVIGATION ---
  function switchDetailProductByStep(step) {
    if (!state.detailProduct || state.products.length <= 1) return false;
    const currIdx = state.products.findIndex((item) => item.id === state.detailProduct.id);
    if (currIdx === -1) return false;
    const nextIdx = (currIdx + step + state.products.length) % state.products.length;
    const nextProd = state.products[nextIdx];
    state.detailProduct = nextProd;
    state.detailSize = state.cardSelectedSizes[nextProd.id] || '';
    state.detailQty = 1;
    state.detailImgIdx = 0;
    state.showSizeGuide = false;
    renderProductDetail();
    return true;
  }

  function stepDetailPhoto(step) {
    const p = state.detailProduct;
    if (!p) return;
    const images = p.images && p.images.length ? p.images : [''];
    if (images.length > 1) {
      state.detailImgIdx = (state.detailImgIdx + step + images.length) % images.length;
      renderProductDetail();
    } else {
      // Single-photo cloth: smoothly slide to next/previous cloth!
      switchDetailProductByStep(step);
    }
    if ($('#photoLightbox')?.classList.contains('open')) {
      syncLightboxView();
    }
  }

  function syncLightboxView() {
    const p = state.detailProduct;
    if (!p) return;
    const images = p.images && p.images.length ? p.images : [''];
    const activeImg = images[state.detailImgIdx] || images[0];
    const lbImg = $('#photoLightboxImg');
    if (lbImg) {
      lbImg.src = activeImg;
      lbImg.alt = p.title;
    }
    const cap = $('#lightboxCaption');
    if (cap) cap.textContent = `${p.title} • ${formatMoney(p.price)}`;
    const cnt = $('#lightboxCounter');
    if (cnt) {
      if (images.length > 1) {
        cnt.textContent = `Photo ${state.detailImgIdx + 1} / ${images.length}`;
      } else {
        const idx = state.products.findIndex((item) => item.id === p.id);
        cnt.textContent = idx >= 0 ? `Style ${idx + 1} / ${state.products.length}` : '1 / 1';
      }
    }
  }

  function openPhotoLightbox() {
    syncLightboxView();
    $('#photoLightbox')?.classList.add('open');
  }

  function attachSwipe(el, onLeft, onRight) {
    if (!el) return;
    let startX = 0;
    let startY = 0;
    let tracking = false;
    el.addEventListener(
      'touchstart',
      (e) => {
        if (!e.touches || e.touches.length !== 1) return;
        startX = e.touches[0].clientX;
        startY = e.touches[0].clientY;
        tracking = true;
      },
      { passive: true }
    );
    el.addEventListener(
      'touchend',
      (e) => {
        if (!tracking || !e.changedTouches || !e.changedTouches.length) return;
        tracking = false;
        const dx = e.changedTouches[0].clientX - startX;
        const dy = e.changedTouches[0].clientY - startY;
        if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.2) {
          if (dx < 0) onLeft();
          else onRight();
        }
      },
      { passive: true }
    );
  }

  function renderProductDetail() {
    const p = state.detailProduct;
    if (!p) return;

    const images = p.images.length ? p.images : [''];
    const activeImg = images[state.detailImgIdx] || images[0];
    const savings = p.mrp - p.price;
    const shareUrl = `${window.location.origin}/?product=${p.id}`;
    const waShareLink = `https://wa.me/?text=${encodeURIComponent(
      `Check out "${p.title}" (${formatMoney(p.price)}, Cash on Delivery) at ${state.settings.store_name}: ${shareUrl}`
    )}`;
    const canSlide = images.length > 1 || state.products.length > 1;
    const prodPos = state.products.findIndex((item) => item.id === p.id);

    $('#productModalContent').innerHTML = `
      <div class="detail-gallery">
        <div class="detail-main-wrap" id="detailMainWrap">
          <img src="${escapeHtml(activeImg)}" alt="${escapeHtml(p.title)}" class="detail-main-img" id="detailMainImg" title="Tap for full-screen photo" />
          ${
            canSlide
              ? `
            <button type="button" class="detail-nav-btn detail-nav-prev" id="detailPrevPhoto" aria-label="Previous photo">&lsaquo;</button>
            <button type="button" class="detail-nav-btn detail-nav-next" id="detailNextPhoto" aria-label="Next photo">&rsaquo;</button>
            <span class="detail-photo-counter">${images.length > 1 ? `${state.detailImgIdx + 1} / ${images.length}` : `${prodPos + 1} / ${state.products.length}`}</span>
          `
              : ''
          }
        </div>
        ${
          images.length > 1
            ? `
          <div class="detail-dots">
            ${images
              .map(
                (_, i) => `<button type="button" class="detail-dot ${i === state.detailImgIdx ? 'active' : ''}" data-thumb-idx="${i}" aria-label="Photo ${i + 1}"></button>`
              )
              .join('')}
          </div>
        `
            : ''
        }
        <div style="font-size:11.5px; color:var(--muted); text-align:center;">
          Swipe ya ‹ › click karein next photo ke liye • Photo tap karein full-screen ke liye
        </div>
        ${
          images.length > 1
            ? `
          <div class="detail-thumbs">
            ${images
              .map(
                (src, i) => `
              <button type="button" class="detail-thumb ${i === state.detailImgIdx ? 'active' : ''}" data-thumb-idx="${i}">
                <img src="${escapeHtml(src)}" alt="Preview ${i + 1}" />
              </button>
            `
              )
              .join('')}
          </div>
        `
            : ''
        }
        ${
          state.products.length > 1
            ? `
          <div class="detail-cloth-nav">
            <button type="button" id="detailPrevClothBtn">&larr; Previous Cloth</button>
            <button type="button" id="detailNextClothBtn">Next Cloth &rarr;</button>
          </div>
        `
            : ''
        }
      </div>

      <div class="detail-info">
        <div class="detail-category">${escapeHtml(p.category)}${p.badge ? ` • ${escapeHtml(p.badge)}` : ''}</div>
        <h2 class="detail-title" id="detailTitle">${escapeHtml(p.title)}</h2>

        <div class="detail-price-box">
          <span class="price-current">${formatMoney(p.price)}</span>
          ${p.mrp > p.price ? `<span class="price-mrp">${formatMoney(p.mrp)}</span>` : ''}
          ${savings > 0 ? `<span class="price-save">Save ${formatMoney(savings)} (${p.discountPercent}% OFF)</span>` : ''}
        </div>

        ${p.description ? `<p class="detail-desc">${escapeHtml(p.description)}</p>` : ''}

        <div class="detail-specs">
          ${p.fabric ? `<span class="spec-pill">Fabric: ${escapeHtml(p.fabric)}</span>` : ''}
          ${p.color ? `<span class="spec-pill">Color: ${escapeHtml(p.color)}</span>` : ''}
          <span class="spec-pill">${p.in_stock ? 'In Stock — Ready to Ship' : 'Out of Stock'}</span>
        </div>

        <div class="size-section" id="detailSizeSection">
          <div class="size-header">
            <label>Select Your Size *</label>
            <button type="button" class="size-guide-toggle" id="toggleSizeGuideBtn">
              ${state.showSizeGuide ? 'Hide Size Guide' : 'Size Guide'}
            </button>
          </div>

          <div class="detail-sizes">
            ${p.sizes
              .map(
                (sz) => `
              <button type="button" class="detail-size-btn ${state.detailSize === sz ? 'selected' : ''}" data-detail-size="${escapeHtml(sz)}" ${!p.in_stock ? 'disabled' : ''}>
                ${escapeHtml(sz)}
              </button>
            `
              )
              .join('')}
          </div>

          ${
            state.showSizeGuide
              ? `
            <div class="size-guide-box">
              <strong>Standard Indian Garment Size Guide (inches):</strong>
              <table>
                <thead><tr><th>Size</th><th>Chest</th><th>Waist</th><th>Length</th></tr></thead>
                <tbody>
                  <tr><td>S</td><td>36–38"</td><td>30"</td><td>27"</td></tr>
                  <tr><td>M</td><td>38–40"</td><td>32"</td><td>28"</td></tr>
                  <tr><td>L</td><td>40–42"</td><td>34"</td><td>29"</td></tr>
                  <tr><td>XL</td><td>42–44"</td><td>36"</td><td>30"</td></tr>
                  <tr><td>XXL</td><td>44–46"</td><td>38"</td><td>31"</td></tr>
                </tbody>
              </table>
            </div>
          `
              : ''
          }
        </div>

        <div class="qty-row">
          <span style="font-size:13px; font-weight:700;">Quantity:</span>
          <div class="qty-control">
            <button type="button" id="detailQtyMinus" ${!p.in_stock ? 'disabled' : ''}>−</button>
            <span>${state.detailQty}</span>
            <button type="button" id="detailQtyPlus" ${!p.in_stock ? 'disabled' : ''}>+</button>
          </div>
        </div>

        <div class="cod-banner-mini">
          <span>💵</span>
          <span>100% Cash on Delivery Available • Order details instantly shared on WhatsApp</span>
        </div>

        <div class="detail-cta-stack">
          <button type="button" class="btn btn-outline" id="detailAddBagBtn" ${!p.in_stock ? 'disabled' : ''}>
            Add to Bag
          </button>
          <button type="button" class="btn btn-primary" id="detailOrderNowBtn" ${!p.in_stock ? 'disabled' : ''}>
            Order Now (COD)
          </button>
        </div>

        <div class="share-row">
          <button type="button" class="share-mini-btn" id="copyProductLinkBtn">Copy Product Link</button>
          <a href="${waShareLink}" target="_blank" rel="noopener" class="share-mini-btn" style="color:var(--wa-dark);">Share on WhatsApp</a>
        </div>
      </div>
    `;

    // Bind detail events
    $('#detailMainImg')?.addEventListener('click', openPhotoLightbox);

    $('#detailPrevPhoto')?.addEventListener('click', (e) => {
      e.stopPropagation();
      stepDetailPhoto(-1);
    });
    $('#detailNextPhoto')?.addEventListener('click', (e) => {
      e.stopPropagation();
      stepDetailPhoto(1);
    });
    $('#detailPrevClothBtn')?.addEventListener('click', () => switchDetailProductByStep(-1));
    $('#detailNextClothBtn')?.addEventListener('click', () => switchDetailProductByStep(1));

    attachSwipe(
      $('#detailMainWrap'),
      () => stepDetailPhoto(1),
      () => stepDetailPhoto(-1)
    );

    $('#productModalContent').querySelectorAll('[data-thumb-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.detailImgIdx = Number(btn.dataset.thumbIdx);
        renderProductDetail();
      });
    });

    $('#productModalContent').querySelectorAll('[data-detail-size]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.detailSize = btn.dataset.detailSize;
        state.cardSelectedSizes[p.id] = state.detailSize;
        renderProductDetail();
        renderProducts();
      });
    });

    const guideBtn = $('#toggleSizeGuideBtn');
    if (guideBtn) {
      guideBtn.addEventListener('click', () => {
        state.showSizeGuide = !state.showSizeGuide;
        renderProductDetail();
      });
    }

    const minusBtn = $('#detailQtyMinus');
    const plusBtn = $('#detailQtyPlus');
    if (minusBtn) {
      minusBtn.addEventListener('click', () => {
        if (state.detailQty > 1) {
          state.detailQty -= 1;
          renderProductDetail();
        }
      });
    }
    if (plusBtn) {
      plusBtn.addEventListener('click', () => {
        if (state.detailQty < 20) {
          state.detailQty += 1;
          renderProductDetail();
        }
      });
    }

    const requireSize = () => {
      if (!state.detailSize) {
        const box = $('#detailSizeSection');
        if (box) {
          box.classList.remove('shake');
          void box.offsetWidth;
          box.classList.add('shake');
        }
        showToast('Kripya pehle apna size select karein!', 'error');
        return false;
      }
      return true;
    };

    $('#detailAddBagBtn')?.addEventListener('click', () => {
      if (!requireSize()) return;
      if (addToCart(p, state.detailSize, state.detailQty)) {
        showToast(`Added "${p.title}" (Size ${state.detailSize}) to bag!`, 'success');
        openBagDrawer('bag');
      }
    });

    $('#detailOrderNowBtn')?.addEventListener('click', () => {
      if (!requireSize()) return;
      if (addToCart(p, state.detailSize, state.detailQty)) {
        openBagDrawer('checkout');
      }
    });

    $('#copyProductLinkBtn')?.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(shareUrl);
        showToast('Product link copied!', 'success');
      } catch {
        showToast(shareUrl);
      }
    });
  }

  // --- BAG & COD CHECKOUT DRAWER ---
  function renderDrawer() {
    const isCheckout = state.drawerMode === 'checkout' && state.cart.length > 0;
    $('#drawerTitle').textContent = isCheckout ? 'Delivery Address & COD' : 'Your Shopping Bag';
    $('#drawerBackBtn').style.display = isCheckout ? 'inline-flex' : 'none';
    $('#stepTabBag').classList.toggle('active', !isCheckout);
    $('#stepTabCheckout').classList.toggle('active', isCheckout);

    if (!isCheckout) {
      renderBagStep();
    } else {
      renderCheckoutStep();
      const { total, totalQty } = computeCartTotals();
      trackPixelEvent('InitiateCheckout', {
        content_ids: state.cart.map((c) => String(c.productId)),
        content_type: 'product',
        num_items: totalQty,
        value: total,
        currency: 'INR',
      });
    }
  }

  function renderBagStep() {
    const body = $('#drawerBody');
    const footer = $('#drawerFooter');
    const { subtotal, delivery, total } = computeCartTotals();

    if (state.cart.length === 0) {
      body.innerHTML = `
        <div style="text-align:center; padding: 56px 12px;">
          <div style="font-size:42px; margin-bottom:10px;">🛍️</div>
          <h3 style="margin:0 0 6px; font-family:var(--font-serif); font-size:26px;">Your Bag is Empty</h3>
          <p style="margin:0 0 18px; color:var(--muted); font-size:14px;">
            Pasandida kapde select karein, apna size chunein aur bag mein add karein.
          </p>
          <button type="button" class="btn btn-primary" id="continueFromEmptyBag">Explore Clothes</button>
        </div>
      `;
      footer.innerHTML = '';
      $('#continueFromEmptyBag')?.addEventListener('click', closeAllOverlays);
      return;
    }

    body.innerHTML = state.cart
      .map(
        (item, idx) => `
        <div class="cart-item">
          <img src="${escapeHtml(item.image)}" alt="${escapeHtml(item.title)}" />
          <div class="cart-item-info">
            <h4 class="cart-item-title">${escapeHtml(item.title)}</h4>
            <div class="cart-item-meta">
              <span class="size-tag">Size: ${escapeHtml(item.size)}</span>
              <span>${formatMoney(item.price)} each</span>
            </div>
            <div class="cart-item-bottom">
              <div class="qty-control">
                <button type="button" data-cart-dec="${idx}">−</button>
                <span>${item.qty}</span>
                <button type="button" data-cart-inc="${idx}">+</button>
              </div>
              <div style="display:flex; align-items:center; gap:8px;">
                <strong>${formatMoney(item.price * item.qty)}</strong>
                <button type="button" class="cart-remove" data-cart-del="${idx}">Remove</button>
              </div>
            </div>
          </div>
        </div>
      `
      )
      .join('');

    footer.innerHTML = `
      <div class="summary-lines">
        <div class="summary-row"><span>Subtotal</span><span>${formatMoney(subtotal)}</span></div>
        <div class="summary-row"><span>COD Delivery</span><span>${delivery === 0 ? '<strong style="color:var(--success);">FREE</strong>' : formatMoney(delivery)}</span></div>
        <div class="summary-row total"><span>Payable on Delivery (COD)</span><span>${formatMoney(total)}</span></div>
      </div>
      <button type="button" class="btn btn-primary btn-block" id="goToCheckoutBtn">
        Fill Delivery Address &amp; Book (COD) &rarr;
      </button>
    `;

    body.querySelectorAll('[data-cart-dec]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.cartDec);
        if (state.cart[idx].qty > 1) {
          state.cart[idx].qty -= 1;
        } else {
          state.cart.splice(idx, 1);
        }
        persistCart();
        renderDrawer();
      });
    });

    body.querySelectorAll('[data-cart-inc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.cartInc);
        state.cart[idx].qty = Math.min(20, state.cart[idx].qty + 1);
        persistCart();
        renderDrawer();
      });
    });

    body.querySelectorAll('[data-cart-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.cart.splice(Number(btn.dataset.cartDel), 1);
        persistCart();
        renderDrawer();
      });
    });

    $('#goToCheckoutBtn')?.addEventListener('click', () => {
      state.drawerMode = 'checkout';
      renderDrawer();
    });
  }

  function renderCheckoutStep() {
    const body = $('#drawerBody');
    const footer = $('#drawerFooter');
    const { subtotal, delivery, total } = computeCartTotals();
    const addr = state.savedAddress;
    const hasSaved = Boolean(addr.phone && addr.name && addr.pincode && addr.address);

    body.innerHTML = `
      ${
        hasSaved
          ? `
        <div class="saved-addr-banner" id="savedAddrBanner">
          <span>✓ Saved address loaded for <strong>${escapeHtml(addr.phone)}</strong></span>
        </div>
      `
          : ''
      }

      <form id="checkoutForm">
        <div class="form-group">
          <label for="coPhone">Mobile Number (WhatsApp Number) *</label>
          <input type="tel" id="coPhone" name="phone" maxlength="10" inputmode="numeric" value="${escapeHtml(addr.phone)}" placeholder="10-digit mobile number (e.g. 9876543210)" required />
          <div class="field-hint" id="coPhoneHint">Order book hone par saari jankari WhatsApp par milegi.</div>
        </div>

        <div class="form-row-2">
          <div class="form-group">
            <label for="coName">Full Name *</label>
            <input type="text" id="coName" name="name" value="${escapeHtml(addr.name)}" placeholder="Aapka poora naam" required />
          </div>
          <div class="form-group">
            <label for="coPincode">Pincode *</label>
            <input type="text" id="coPincode" name="pincode" maxlength="6" inputmode="numeric" value="${escapeHtml(addr.pincode)}" placeholder="6-digit pincode" required />
          </div>
        </div>

        <div class="form-group">
          <label for="coAddress">Full Delivery Address *</label>
          <textarea id="coAddress" name="address" rows="3" placeholder="House/Flat No., Street, Area, Landmark, City, State" required>${escapeHtml(addr.address)}</textarea>
        </div>

        <div class="save-addr-row">
          <span style="font-size:12px; color:var(--muted);">Address automatically saves for future orders</span>
          <button type="button" class="btn btn-outline" id="saveAddressInlineBtn" style="padding:7px 14px; font-size:12.5px;">
            Save Address
          </button>
        </div>

        <div class="cod-payment-card">
          <div class="cod-radio-dot">✓</div>
          <div>
            <h4>Cash on Delivery (COD) — All Products</h4>
            <p>Aapko abhi koi payment nahi karna hai. Kapde ghar par milne par <strong>${formatMoney(total)}</strong> cash pay karein.</p>
          </div>
        </div>

        <div class="checkout-mini-items">
          <h5>Order Summary (${state.cart.length} ${state.cart.length === 1 ? 'item' : 'items'})</h5>
          ${state.cart
            .map(
              (item) => `
            <div class="checkout-mini-row">
              <span>${escapeHtml(item.title)} <strong>(${escapeHtml(item.size)} × ${item.qty})</strong></span>
              <span>${formatMoney(item.price * item.qty)}</span>
            </div>
          `
            )
            .join('')}
          <div class="checkout-mini-row" style="border-top:1px solid var(--border); margin-top:6px; padding-top:6px;">
            <span>Delivery Charges</span>
            <span>${delivery === 0 ? '<strong style="color:var(--success);">FREE</strong>' : formatMoney(delivery)}</span>
          </div>
        </div>
      </form>
    `;

    footer.innerHTML = `
      <div class="summary-row total" style="margin-bottom:12px;">
        <span>Total Payable (COD)</span>
        <span>${formatMoney(total)}</span>
      </div>
      <button type="button" class="btn btn-whatsapp btn-block" id="confirmCodOrderBtn">
        Book Order (Cash on Delivery) • ${formatMoney(total)}
      </button>
    `;

    // Auto-lookup saved address when 10 digits typed
    const phoneInput = $('#coPhone');
    phoneInput.addEventListener('input', async () => {
      phoneInput.value = phoneInput.value.replace(/\D+/g, '').slice(0, 10);
      if (phoneInput.value.length === 10) {
        await lookupSavedAddress(phoneInput.value, '#coName', '#coPincode', '#coAddress', '#coPhoneHint');
      }
    });

    const pincodeInput = $('#coPincode');
    pincodeInput.addEventListener('input', () => {
      pincodeInput.value = pincodeInput.value.replace(/\D+/g, '').slice(0, 6);
    });

    $('#saveAddressInlineBtn').addEventListener('click', async () => {
      const payload = readCheckoutAddressFields();
      try {
        const res = await fetch(apiUrl('/api/customer-address'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not save address');
        persistAddressLocally(data.customer);
        showToast('Aapka Number, Name, Pincode aur Address save ho gaya!', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    $('#confirmCodOrderBtn').addEventListener('click', submitCodOrder);
  }

  function readCheckoutAddressFields() {
    return {
      phone: ($('#coPhone')?.value || '').trim(),
      name: ($('#coName')?.value || '').trim(),
      pincode: ($('#coPincode')?.value || '').trim(),
      address: ($('#coAddress')?.value || '').trim(),
    };
  }

  async function lookupSavedAddress(phone10, nameSel, pinSel, addrSel, hintSel) {
    try {
      const res = await fetch(apiUrl(`/api/customer-address?phone=${encodeURIComponent(phone10)}`));
      const data = await res.json();
      if (data.found && data.customer) {
        const nameEl = $(nameSel);
        const pinEl = $(pinSel);
        const addrEl = $(addrSel);
        if (nameEl) nameEl.value = data.customer.name;
        if (pinEl) pinEl.value = data.customer.pincode;
        if (addrEl) addrEl.value = data.customer.address;
        persistAddressLocally(data.customer);
        const hintEl = $(hintSel);
        if (hintEl) {
          hintEl.textContent = '✓ Saved address mil gaya aur auto-fill kar diya gaya hai!';
          hintEl.style.color = 'var(--success)';
        }
      }
    } catch {}
  }

  async function submitCodOrder() {
    const addr = readCheckoutAddressFields();
    if (!/^\d{10}$/.test(addr.phone)) {
      showToast('Kripya sahi 10-digit Mobile Number daalein.', 'error');
      $('#coPhone')?.focus();
      return;
    }
    if (addr.name.length < 2) {
      showToast('Kripya apna poora naam daalein.', 'error');
      $('#coName')?.focus();
      return;
    }
    if (!/^\d{6}$/.test(addr.pincode)) {
      showToast('Kripya sahi 6-digit Pincode daalein.', 'error');
      $('#coPincode')?.focus();
      return;
    }
    if (addr.address.length < 6) {
      showToast('Kripya apna poora delivery address daalein.', 'error');
      $('#coAddress')?.focus();
      return;
    }

    const btn = $('#confirmCodOrderBtn');
    btn.disabled = true;
    btn.textContent = 'Booking Order...';

    try {
      const res = await fetch(apiUrl('/api/orders'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customer_phone: addr.phone,
          customer_name: addr.name,
          customer_pincode: addr.pincode,
          customer_address: addr.address,
          items: state.cart.map((c) => ({
            productId: c.productId,
            size: c.size,
            qty: c.qty,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not place order');

      persistAddressLocally({
        phone: data.order.customer_phone,
        name: data.order.customer_name,
        pincode: data.order.customer_pincode,
        address: data.order.customer_address,
      });

      state.cart = [];
      persistCart();
      state.lastBookedOrder = data.order;

      trackPixelEvent('Purchase', {
        content_ids: (data.order.items || []).map((i) => String(i.productId)),
        content_type: 'product',
        num_items: (data.order.items || []).reduce((sum, i) => sum + Number(i.qty || 1), 0),
        value: Number(data.order.total_amount || 0),
        currency: 'INR',
        order_id: data.order.order_code,
      });

      showOrderSuccessModal(data.order, data.whatsapp_dispatch);
    } catch (err) {
      showToast(err.message, 'error');
      btn.disabled = false;
      const { total } = computeCartTotals();
      btn.textContent = `Book Order (Cash on Delivery) • ${formatMoney(total)}`;
    }
  }

  function showOrderSuccessModal(order, waDispatch = {}) {
    const autoSentBadge =
      waDispatch && waDispatch.status === 'auto_sent'
        ? `<div style="margin-top:8px; font-size:12.5px; color:var(--wa-dark); font-weight:700;">✓ WhatsApp confirmation automatically sent to +91 ${escapeHtml(order.customer_phone)}!</div>`
        : '';

    $('#successModalContent').innerHTML = `
      <button type="button" class="modal-close" data-close-modal="successModal" aria-label="Close">&times;</button>
      <div class="success-hero">
        <div class="success-icon">✓</div>
        <h2>Order Booked Successfully!</h2>
        <p style="margin:0; font-size:13.5px; color:var(--muted);">
          Payment Mode: <strong style="color:var(--success);">Cash on Delivery (${formatMoney(order.total_amount)})</strong>
        </p>
        <div class="order-code-pill">Order ID: ${escapeHtml(order.order_code)}</div>
        ${autoSentBadge}
      </div>

      <div class="wa-preview-box">
        <div class="wa-preview-header">
          <span>📲 WhatsApp Order Details Ready</span>
          <span>Cash on Delivery</span>
        </div>
        <pre class="wa-preview-text">${escapeHtml(order.whatsapp_summary_text)}</pre>
      </div>

      <div class="success-actions">
        <a href="${escapeHtml(order.store_whatsapp_url)}" target="_blank" rel="noopener" class="btn btn-whatsapp btn-block" id="openWhatsAppOrderBtn">
          📲 WhatsApp par Poori Jankari Paayein / Bhejein
        </a>
        <div class="success-secondary-row">
          <button type="button" class="btn btn-outline" id="copyOrderSummaryBtn">Copy Details</button>
          <button type="button" class="btn btn-primary" id="continueAfterOrderBtn">Continue Shopping</button>
        </div>
      </div>
    `;

    openModal('successModal');

    $('#copyOrderSummaryBtn')?.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(order.whatsapp_summary_text);
        showToast('Order details copied!', 'success');
      } catch {
        showToast('Copy failed — please select text manually.', 'error');
      }
    });

    $('#continueAfterOrderBtn')?.addEventListener('click', closeAllOverlays);
  }

  // --- STANDALONE ADDRESS MODAL ---
  function openAddressModal() {
    $('#saPhone').value = state.savedAddress.phone || '';
    $('#saName').value = state.savedAddress.name || '';
    $('#saPincode').value = state.savedAddress.pincode || '';
    $('#saAddress').value = state.savedAddress.address || '';
    $('#saPhoneHint').textContent = '10-digit mobile number — order updates isi WhatsApp number par milenge';
    $('#saPhoneHint').style.color = '';
    openModal('addressModal');
  }

  // --- EVENT LISTENERS ---
  function bindEvents() {
    $('#backdrop').addEventListener('click', closeAllOverlays);

    document.addEventListener('click', (e) => {
      const closeTarget = e.target.closest('[data-close-modal]');
      if (closeTarget) {
        closeAllOverlays();
        return;
      }

      const catBtn = e.target.closest('[data-cat]');
      if (catBtn) {
        state.activeCategory = catBtn.dataset.cat;
        renderCategories();
        fetchProductsPage({ append: false });
        return;
      }

      const cardSizeBtn = e.target.closest('[data-card-size]');
      if (cardSizeBtn) {
        const pid = Number(cardSizeBtn.dataset.pid);
        const chosen = cardSizeBtn.dataset.cardSize;
        state.cardSelectedSizes[pid] = chosen;
        const card = cardSizeBtn.closest('.product-card');
        if (card) {
          card.querySelectorAll('[data-card-size]').forEach((b) => {
            b.classList.toggle('selected', b.dataset.cardSize === chosen);
          });
        }
        return;
      }

      const cardAddBtn = e.target.closest('[data-card-add]');
      if (cardAddBtn) {
        const pid = Number(cardAddBtn.dataset.cardAdd);
        const product = state.products.find((p) => p.id === pid);
        const sz = state.cardSelectedSizes[pid];
        if (!sz) {
          openProductDetail(pid);
          showToast('Kripya pehle apna size select karein!', 'info');
          return;
        }
        if (addToCart(product, sz, 1)) {
          showToast(`Added "${product.title}" (Size ${sz}) to bag!`, 'success');
        }
        return;
      }

      const cardBuyBtn = e.target.closest('[data-card-buy]');
      if (cardBuyBtn) {
        const pid = Number(cardBuyBtn.dataset.cardBuy);
        const product = state.products.find((p) => p.id === pid);
        const sz = state.cardSelectedSizes[pid];
        if (!sz) {
          openProductDetail(pid);
          showToast('Order karne se pehle apna size select karein!', 'info');
          return;
        }
        if (addToCart(product, sz, 1)) {
          openBagDrawer('checkout');
        }
        return;
      }

      const openDetailEl = e.target.closest('[data-open-detail]');
      if (openDetailEl) {
        openProductDetail(openDetailEl.dataset.openDetail);
      }
    });

    document.addEventListener('keydown', (e) => {
      const lbOpen = $('#photoLightbox')?.classList.contains('open');
      const modalOpen = $('#productModal')?.classList.contains('open');
      if (e.key === 'Escape') {
        if (lbOpen) {
          $('#photoLightbox').classList.remove('open');
        } else {
          closeAllOverlays();
        }
      } else if ((lbOpen || modalOpen) && e.key === 'ArrowRight') {
        stepDetailPhoto(1);
      } else if ((lbOpen || modalOpen) && e.key === 'ArrowLeft') {
        stepDetailPhoto(-1);
      }
    });

    $('#closePhotoLightbox')?.addEventListener('click', () => {
      $('#photoLightbox')?.classList.remove('open');
    });
    $('#lightboxPrevBtn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      stepDetailPhoto(-1);
    });
    $('#lightboxNextBtn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      stepDetailPhoto(1);
    });
    $('#photoLightbox')?.addEventListener('click', (e) => {
      if (e.target.id === 'photoLightbox' || e.target.id === 'lightboxStage') {
        $('#photoLightbox').classList.remove('open');
      }
    });
    attachSwipe(
      $('#photoLightbox'),
      () => stepDetailPhoto(1),
      () => stepDetailPhoto(-1)
    );

    // Search (debounced server search across all 5,000+ clothes)
    let searchTimer = null;
    const handleSearch = (val) => {
      state.search = val;
      $('#desktopSearch').value = val;
      $('#mobileSearch').value = val;
      $('#clearDesktopSearch').classList.toggle('visible', Boolean(val));
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => fetchProductsPage({ append: false }), 220);
    };

    $('#desktopSearch').addEventListener('input', (e) => handleSearch(e.target.value));
    $('#mobileSearch').addEventListener('input', (e) => handleSearch(e.target.value));
    $('#clearDesktopSearch').addEventListener('click', () => handleSearch(''));

    // Sort
    $('#sortSelect').addEventListener('change', (e) => {
      state.sort = e.target.value;
      fetchProductsPage({ append: false });
    });

    // Header / Footer buttons
    $('#openBagBtn').addEventListener('click', () => openBagDrawer('bag'));
    $('#mobileBagBarBtn')?.addEventListener('click', () => openBagDrawer('checkout'));
    $('#closeBagBtn').addEventListener('click', closeAllOverlays);
    $('#drawerBackBtn').addEventListener('click', () => {
      state.drawerMode = 'bag';
      renderDrawer();
    });

    $('#openAddressBtn').addEventListener('click', openAddressModal);
    $('#footerAddrBtn').addEventListener('click', openAddressModal);

    // Standalone address form
    $('#saPhone').addEventListener('input', async () => {
      const el = $('#saPhone');
      el.value = el.value.replace(/\D+/g, '').slice(0, 10);
      if (el.value.length === 10) {
        await lookupSavedAddress(el.value, '#saName', '#saPincode', '#saAddress', '#saPhoneHint');
      }
    });
    $('#saPincode').addEventListener('input', () => {
      $('#saPincode').value = $('#saPincode').value.replace(/\D+/g, '').slice(0, 6);
    });

    $('#standaloneAddressForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = $('#saSaveBtn');
      btn.disabled = true;
      btn.textContent = 'Saving...';
      try {
        const res = await fetch(apiUrl('/api/customer-address'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            phone: $('#saPhone').value.trim(),
            name: $('#saName').value.trim(),
            pincode: $('#saPincode').value.trim(),
            address: $('#saAddress').value.trim(),
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not save address');
        persistAddressLocally(data.customer);
        showToast('Delivery Address successfully saved!', 'success');
        closeAllOverlays();
      } catch (err) {
        showToast(err.message, 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Save My Address';
      }
    });
  }

  // Boot
  loadLocalState();
  updateBagBadge();
  bindEvents();
  setupInfiniteScroll();
  loadStore();
})();
