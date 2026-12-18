function getTodayDateString() {
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = now.getFullYear();
  return `${dd}-${mm}-${yyyy}`;
}

function formatSingleOrderBlock(order, indexNumber, currency = '₹') {
  const price = `${currency}${Number(order.total_amount || 0).toLocaleString('en-IN')}`;
  return [
    `${indexNumber} Order`,
    `Price: ${price}`,
    `Name: ${order.customer_name || ''}`,
    `Pincode: ${order.customer_pincode || ''}`,
    `Address: ${order.customer_address || ''}`,
    `Number: ${order.customer_phone || ''}`,
  ].join('\n');
}

function formatOrdersForTelegram(orders, currency = '₹') {
  const dateHeader = `Date: ${getTodayDateString()}`;
  const blocks = orders.map((order, idx) => formatSingleOrderBlock(order, idx + 1, currency));
  return {
    dateHeader,
    blocks,
    fullText: [dateHeader, ...blocks].join('\n\n'),
  };
}

function chunkTelegramBlocks(blocks, maxLength = 3800, header = '') {
  const chunks = [];
  let current = header ? header : '';

  for (const block of blocks) {
    if (!current) {
      current = block;
      continue;
    }
    const candidate = `${current}\n\n${block}`;
    if (candidate.length <= maxLength) {
      current = candidate;
    } else {
      chunks.push(current);
      current = header ? `${header}\n\n${block}` : block;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

async function sendOrdersToTelegramBot(orders, settings) {
  const botToken = String(settings.telegram_bot_token || '').trim();
  const chatId = String(settings.telegram_chat_id || '').trim();
  const currency = settings.currency_symbol || '₹';

  if (!botToken || !chatId) {
    throw new Error('Telegram Bot Token aur Chat ID pehle Settings me save karein (ya Copy / Open in Telegram use karein).');
  }

  const { dateHeader, blocks, fullText } = formatOrdersForTelegram(orders, currency);
  const chunks = chunkTelegramBlocks(blocks, 3800, dateHeader);
  const endpoint = `https://api.telegram.org/bot${encodeURIComponent(botToken)}/sendMessage`;

  for (const chunk of chunks) {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: chunk,
        disable_web_page_preview: true,
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      throw new Error(data.description || `Telegram API error (HTTP ${res.status})`);
    }
  }

  return {
    sentCount: orders.length,
    chunksSent: chunks.length,
    text: fullText,
  };
}

async function detectTelegramChats(botToken) {
  const token = String(botToken || '').trim();
  if (!token) {
    throw new Error('Pehle Telegram Bot Token daalein.');
  }

  const endpoint = `https://api.telegram.org/bot${encodeURIComponent(token)}/getUpdates`;
  const res = await fetch(endpoint);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) {
    throw new Error(data.description || 'Invalid Telegram Bot Token.');
  }

  const seen = new Map();
  for (const update of data.result || []) {
    const msg = update.message || update.channel_post || update.edited_message || update.my_chat_member;
    const chat = msg && msg.chat;
    if (!chat || chat.id === undefined) continue;
    const idStr = String(chat.id);
    const label = chat.title || [chat.first_name, chat.last_name].filter(Boolean).join(' ') || chat.username || idStr;
    seen.set(idStr, { id: idStr, label, type: chat.type || 'chat' });
  }

  return Array.from(seen.values());
}

module.exports = {
  formatSingleOrderBlock,
  formatOrdersForTelegram,
  chunkTelegramBlocks,
  sendOrdersToTelegramBot,
  detectTelegramChats,
};
