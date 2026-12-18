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

const ALLOWED_SETTING_KEYS = [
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

const VALID_ORDER_STATUSES = ['Pending', 'Confirmed', 'Shipped', 'Out for Delivery', 'Delivered', 'Cancelled'];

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
    category: 'Men',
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

function normalizePhone10(phone) {
  const digits = String(phone || '').replace(/\D+/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits;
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
    sizes,
    images,
    badge: String(data.badge || '').trim(),
    in_stock: !(data.in_stock === false || data.in_stock === 0),
    is_active: !(data.is_active === false || data.is_active === 0),
  };
}

function sanitizeCustomerInput({ phone, name, pincode, address }) {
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

  return {
    phone: cleanPhone,
    name: cleanName,
    pincode: cleanPincode,
    address: cleanAddress,
  };
}

function toPublicSettings(s) {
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

module.exports = {
  DEFAULT_SETTINGS,
  ALLOWED_SETTING_KEYS,
  VALID_ORDER_STATUSES,
  SEED_PRODUCTS,
  normalizePhone10,
  sanitizeProductInput,
  sanitizeCustomerInput,
  toPublicSettings,
};
