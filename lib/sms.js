// SMS delivery. Works with Eskiz.uz out of the box.
// Configure with environment variables:
//   ESKIZ_EMAIL, ESKIZ_PASSWORD, ESKIZ_FROM (sender nickname, default "4546")
// Without them the server runs in dev mode: the code is printed to the console.

const AUTH_URL = 'https://notify.eskiz.uz/api/auth/login';
const SEND_URL = 'https://notify.eskiz.uz/api/message/sms/send';
const TTL_MS = 20 * 60 * 1000;

let token = null;
let tokenExpiresAt = 0;

export function smsConfigured() {
  return Boolean(process.env.ESKIZ_EMAIL && process.env.ESKIZ_PASSWORD);
}

export function devModeAllowed() {
  return process.env.SMS_DEV_MODE !== '0';
}

async function getToken() {
  if (token && tokenExpiresAt > Date.now()) return token;
  const res = await fetch(AUTH_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: process.env.ESKIZ_EMAIL,
      password: process.env.ESKIZ_PASSWORD
    }),
    signal: AbortSignal.timeout(15000)
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.data?.token) {
    throw new Error(`Eskiz auth failed: ${res.status}`);
  }
  token = data.data.token;
  tokenExpiresAt = Date.now() + TTL_MS;
  return token;
}

// digits: 998XXXXXXXXX
export async function sendSmsCode(digits, code) {
  const message = `Al Baraka: tasdiqlash kodi ${code}. Kod 5 daqiqa amal qiladi.`;
  if (!smsConfigured()) {
    console.log(`[sms:dev] ${formatForLog(digits)} -> ${message}`);
    return { sent: false, dev: true };
  }
  try {
    const auth = await getToken();
    const res = await fetch(SEND_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${auth}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        mobile_phone: digits,
        message,
        from: process.env.ESKIZ_FROM || '4546'
      }),
      signal: AbortSignal.timeout(15000)
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || data?.status === 'error') {
      console.log(`[sms:error] ${res.status} ${JSON.stringify(data)}`);
      return { sent: false, dev: false };
    }
    return { sent: true, dev: false };
  } catch (error) {
    console.log(`[sms:error] ${error.message}`);
    return { sent: false, dev: false };
  }
}

function formatForLog(digits) {
  return `+${digits}`;
}
