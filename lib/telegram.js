// Telegram Bot API helpers — used to notify the shop owner about new orders.

const API = 'https://api.telegram.org';

export async function sendTelegramMessage(token, chatId, text) {
  if (!token || !chatId) return { ok: false, error: 'not_configured' };
  try {
    const res = await fetch(`${API}/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: 'HTML',
        disable_web_page_preview: true
      }),
      signal: AbortSignal.timeout(12000)
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) {
      return { ok: false, error: data?.description || `HTTP ${res.status}` };
    }
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

export async function fetchTelegramChatId(token) {
  if (!token) return { ok: false, error: 'no_token' };
  try {
    const res = await fetch(`${API}/bot${token}/getUpdates?limit=20`, {
      signal: AbortSignal.timeout(12000)
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) {
      return { ok: false, error: data?.description || `HTTP ${res.status}` };
    }
    const updates = Array.isArray(data.result) ? data.result : [];
    const chats = [];
    for (const update of updates.reverse()) {
      const chat = update.message?.chat || update.channel_post?.chat || update.my_chat_member?.chat;
      if (chat?.id && !chats.some((item) => String(item.id) === String(chat.id))) {
        chats.push({
          id: String(chat.id),
          title: chat.title || [chat.first_name, chat.last_name].filter(Boolean).join(' ') || chat.username || ''
        });
      }
    }
    if (!chats.length) {
      return { ok: false, error: 'no_chats' };
    }
    return { ok: true, chat: chats[0], chats };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

export function formatOrderMessage(order, settings) {
  const method = order.fulfillment === 'delivery' ? 'Haydovchi orqali' : 'Olib ketish';
  const lines = (order.items || [])
    .map((item) => `• ${item.qty} × ${item.name?.uz || item.name} — ${formatSom(item.price * item.qty)}`)
    .join('\n');
  const driver = order.driver ? `\n🚚 Haydovchi: ${order.driver.name} (${order.driver.phone})` : '';
  const pickup = new Date(order.pickupAt).toLocaleString('uz-UZ', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Tashkent'
  });
  return [
    `🆕 <b>Yangi buyurtma ${order.code}</b>`,
    '',
    `👤 ${order.customer.name}`,
    `📞 ${order.customer.phone}`,
    `📍 ${order.customer.address}`,
    `🕒 ${pickup}`,
    `📦 ${method}${driver}`,
    '',
    lines,
    '',
    `💰 <b>Jami: ${formatSom(order.total)}</b>`
  ].join('\n');
}

export function formatSom(value) {
  return `${Number(value || 0).toLocaleString('ru-RU').replace(/\u00A0/g, ' ')} so'm`;
}
