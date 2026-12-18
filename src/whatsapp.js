function normalizeWhatsAppPhone(rawPhone) {
  const digits = String(rawPhone || '').replace(/\D+/g, '');
  if (!digits) return '';
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) return `91${digits.slice(1)}`;
  return digits;
}

function formatMoney(amount, currency = '₹') {
  return `${currency}${Number(amount || 0).toLocaleString('en-IN')}`;
}

function buildOrderSummaryText(order, settings = {}) {
  const storeName = settings.store_name || 'Vastra Studio';
  const currency = settings.currency_symbol || '₹';
  const items = Array.isArray(order.items) ? order.items : [];

  const itemLines = items.map((item, idx) => {
    const lineTotal = Number(item.price) * Number(item.qty);
    return `${idx + 1}. *${item.title}*\n   Size: *${item.size}* | Qty: ${item.qty} | ${formatMoney(lineTotal, currency)}`;
  });

  const deliveryLine =
    Number(order.delivery_charge) > 0
      ? `Delivery: ${formatMoney(order.delivery_charge, currency)}`
      : 'Delivery: FREE';

  return [
    `🛍️ *NEW ORDER BOOKED — ${storeName}*`,
    `━━━━━━━━━━━━━━━━━━━━`,
    `🧾 *Order ID:* ${order.order_code}`,
    `📦 *Status:* ${order.status}`,
    `💵 *Payment Mode:* Cash on Delivery (COD)`,
    ``,
    `👕 *Selected Products:*`,
    ...itemLines,
    ``,
    `Subtotal: ${formatMoney(order.subtotal, currency)}`,
    deliveryLine,
    `💰 *Total Payable (COD): ${formatMoney(order.total_amount, currency)}*`,
    ``,
    `📍 *Delivery Details:*`,
    `👤 Name: ${order.customer_name}`,
    `📞 Mobile: ${order.customer_phone}`,
    `📮 Pincode: ${order.customer_pincode}`,
    `🏠 Address: ${order.customer_address}`,
    `━━━━━━━━━━━━━━━━━━━━`,
    `Thank you for shopping with *${storeName}*! Aapka order confirm ho gaya hai.`,
  ].join('\n');
}

function buildCustomerStatusMessage(order, settings = {}, customStatus = null) {
  const storeName = settings.store_name || 'Vastra Studio';
  const currency = settings.currency_symbol || '₹';
  const status = customStatus || order.status || 'Confirmed';
  const items = Array.isArray(order.items) ? order.items : [];

  const itemsText = items
    .map((item, i) => `${i + 1}. ${item.title} (Size: ${item.size}, Qty: ${item.qty})`)
    .join('\n');

  let headline = `✅ Aapka order *${order.order_code}* book & confirm ho gaya hai!`;
  if (status === 'Shipped') {
    headline = `🚚 Great news! Aapka order *${order.order_code}* ship/dispatch ho gaya hai!`;
  } else if (status === 'Out for Delivery') {
    headline = `📦 Aapka order *${order.order_code}* aaj delivery ke liye nikal chuka hai! Kripya ${formatMoney(order.total_amount, currency)} Cash ready rakhein.`;
  } else if (status === 'Delivered') {
    headline = `🎉 Aapka order *${order.order_code}* successfully deliver ho gaya hai! ${storeName} se shopping karne ke liye dhanyavaad!`;
  } else if (status === 'Cancelled') {
    headline = `ℹ️ Aapka order *${order.order_code}* cancel kar diya gaya hai. Kisi bhi sahayata ke liye reply karein.`;
  }

  return [
    `Namaste *${order.customer_name}* ji! 🙏`,
    headline,
    ``,
    `🛍️ *Order Details (${storeName}):*`,
    itemsText,
    ``,
    `💵 *Payment:* Cash on Delivery (COD)`,
    `💰 *Total Payable:* ${formatMoney(order.total_amount, currency)}`,
    `📍 *Address:* ${order.customer_address}, Pincode: ${order.customer_pincode}`,
    order.admin_note ? `📝 *Note:* ${order.admin_note}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

function buildWhatsAppUrl(phone, message) {
  const normalized = normalizeWhatsAppPhone(phone);
  const encoded = encodeURIComponent(message);
  if (!normalized) {
    return `https://wa.me/?text=${encoded}`;
  }
  return `https://wa.me/${normalized}?text=${encoded}`;
}

async function sendAutomatedWhatsApp(order, settings) {
  const mode = settings.whatsapp_auto_mode || 'wa_link';
  const customerPhone = normalizeWhatsAppPhone(order.customer_phone);
  const storePhone = normalizeWhatsAppPhone(settings.store_whatsapp);
  const customerMessage = buildCustomerStatusMessage(order, settings, 'Confirmed');
  const adminMessage = buildOrderSummaryText(order, settings);

  if (mode === 'meta_cloud' && settings.whatsapp_meta_phone_id && settings.whatsapp_meta_token) {
    const endpoint = `https://graph.facebook.com/v20.0/${encodeURIComponent(settings.whatsapp_meta_phone_id)}/messages`;
    const headers = {
      Authorization: `Bearer ${settings.whatsapp_meta_token}`,
      'Content-Type': 'application/json',
    };

    const results = [];
    const targets = [
      { to: customerPhone, body: customerMessage },
      storePhone && storePhone !== customerPhone ? { to: storePhone, body: adminMessage } : null,
    ].filter(Boolean);

    for (const target of targets) {
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to: target.to,
            type: 'text',
            text: { preview_url: false, body: target.body },
          }),
        });
        results.push({ to: target.to, ok: res.ok, status: res.status });
      } catch (err) {
        results.push({ to: target.to, ok: false, error: err.message });
      }
    }

    const anyOk = results.some((r) => r.ok);
    return {
      status: anyOk ? 'auto_sent' : 'auto_failed',
      mode,
      results,
    };
  }

  if (mode === 'webhook' && settings.whatsapp_webhook_url) {
    try {
      const res = await fetch(settings.whatsapp_webhook_url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event: 'order.created',
          order,
          customerPhone,
          storePhone,
          customerMessage,
          adminMessage,
        }),
      });
      return {
        status: res.ok ? 'auto_sent' : 'auto_failed',
        mode,
        httpStatus: res.status,
      };
    } catch (err) {
      return {
        status: 'auto_failed',
        mode,
        error: err.message,
      };
    }
  }

  return {
    status: 'ready',
    mode: 'wa_link',
  };
}

module.exports = {
  normalizeWhatsAppPhone,
  buildOrderSummaryText,
  buildCustomerStatusMessage,
  buildWhatsAppUrl,
  sendAutomatedWhatsApp,
};
