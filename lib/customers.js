import crypto from 'node:crypto';
import { parseCookies } from './auth.js';

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const CODE_TTL_MS = 5 * 60 * 1000;
const RESEND_MS = 45 * 1000;
const MAX_SENDS_PER_HOUR = 5;
const MAX_VERIFY_ATTEMPTS = 5;

const sessions = new Map(); // token -> { digits, expiresAt }
const codes = new Map(); // digits -> { code, expiresAt, attempts, sends: [ts] }
const ipSends = new Map(); // ip -> [ts]

export function normalizeDigits(value) {
  return String(value || '').replace(/\D/g, '');
}

// 998901234567 -> +998 90 123 45 67
export function formatPhone(digits) {
  const d = normalizeDigits(digits);
  if (d.length === 12 && d.startsWith('998')) {
    return `+998 ${d.slice(3, 5)} ${d.slice(5, 8)} ${d.slice(8, 10)} ${d.slice(10, 12)}`;
  }
  if (d.length === 9) {
    return `+998 ${d.slice(0, 2)} ${d.slice(2, 5)} ${d.slice(5, 7)} ${d.slice(7, 9)}`;
  }
  return `+${d}`;
}

export function validPhone(digits) {
  const d = normalizeDigits(digits);
  return d.length === 12 && d.startsWith('998') || d.length === 9;
}

// Returns { ok, error, code, retryAfter }
export function requestCode(digits, ip = '') {
  const d = normalizeDigits(digits);
  const now = Date.now();
  const entry = codes.get(d) || { sends: [] };
  entry.sends = entry.sends.filter((ts) => now - ts < 60 * 60 * 1000);

  if (entry.sends.length >= MAX_SENDS_PER_HOUR) {
    return { ok: false, error: 'too_many_requests' };
  }
  const last = entry.sends[entry.sends.length - 1];
  if (last && now - last < RESEND_MS) {
    return { ok: false, error: 'too_soon', retryAfter: Math.ceil((RESEND_MS - (now - last)) / 1000) };
  }

  if (ip) {
    const list = (ipSends.get(ip) || []).filter((ts) => now - ts < 60 * 60 * 1000);
    if (list.length >= 12) return { ok: false, error: 'too_many_requests' };
    list.push(now);
    ipSends.set(ip, list);
  }

  const code = String(crypto.randomInt(100000, 1000000));
  entry.sends.push(now);
  entry.code = code;
  entry.expiresAt = now + CODE_TTL_MS;
  entry.attempts = 0;
  codes.set(d, entry);
  return { ok: true, code, retryAfter: Math.ceil(RESEND_MS / 1000) };
}

export function verifyCode(digits, code) {
  const d = normalizeDigits(digits);
  const entry = codes.get(d);
  const submitted = String(code || '').replace(/\D/g, '');
  if (!entry || !entry.code) return { ok: false, error: 'code_expired' };
  if (entry.expiresAt < Date.now()) {
    codes.delete(d);
    return { ok: false, error: 'code_expired' };
  }
  if (entry.attempts >= MAX_VERIFY_ATTEMPTS) {
    codes.delete(d);
    return { ok: false, error: 'too_many_attempts' };
  }
  if (submitted !== entry.code) {
    entry.attempts += 1;
    return { ok: false, error: 'code_invalid', left: MAX_VERIFY_ATTEMPTS - entry.attempts };
  }
  codes.delete(d);
  return { ok: true };
}

export function createCustomerSession(digits) {
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, { digits: normalizeDigits(digits), expiresAt: Date.now() + SESSION_TTL_MS });
  return { token, maxAge: Math.floor(SESSION_TTL_MS / 1000) };
}

export function readCustomerSession(req) {
  const token = parseCookies(req).ab_cid;
  if (!token) return null;
  const session = sessions.get(token);
  if (!session) return null;
  if (session.expiresAt < Date.now()) {
    sessions.delete(token);
    return null;
  }
  return { ...session, token };
}

export function destroyCustomerSession(req) {
  const token = parseCookies(req).ab_cid;
  if (token) sessions.delete(token);
}

setInterval(() => {
  const now = Date.now();
  for (const [token, session] of sessions) {
    if (session.expiresAt < now) sessions.delete(token);
  }
  for (const [digits, entry] of codes) {
    if (entry.expiresAt < now) codes.delete(digits);
  }
  for (const [ip, list] of ipSends) {
    const fresh = list.filter((ts) => now - ts < 60 * 60 * 1000);
    if (fresh.length) ipSends.set(ip, fresh);
    else ipSends.delete(ip);
  }
}, 10 * 60 * 1000).unref();
