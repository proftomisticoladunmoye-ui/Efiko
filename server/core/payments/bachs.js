// EFIKO — bachs.io payment provider (Billing Phase 4). Plain REST (no SDK dependency, so no
// lockfile/Node-version coupling). Implements exactly what Efiko needs: create a hosted checkout
// session, verify a payment server-side, and verify webhook signatures. Dormant until a key is
// set (BACHS_SECRET_KEY = sk_sandbox_… or sk_live_…), so nothing claims to work before it's live.
//
// Docs: auth = `Authorization: Bearer <sk_*>`; base = sandbox-api.bachs.io / api.bachs.io (chosen
// by key prefix); POST /v1/checkout-sessions (amount in MAJOR units as a decimal string);
// GET /v1/payments/{id} and /v1/checkout-sessions/{id}; webhook sig header X-Bachs-Signature-V2
// = "t={ts},v1={hex}", HMAC-SHA256 over "{ts}.{rawBody}" with the endpoint signing secret.
import { createHmac, timingSafeEqual } from 'node:crypto';

const KEY = () => process.env.BACHS_SECRET_KEY || '';
const WEBHOOK_SECRET = () => process.env.BACHS_WEBHOOK_SECRET || '';
const SIG_TOLERANCE_S = 300;

export const bachsConfigured = () => /^sk_(sandbox|live)_/.test(KEY());
export const bachsEnv = () => (KEY().startsWith('sk_live_') ? 'live' : 'sandbox');
const base = () => (bachsEnv() === 'live' ? 'https://api.bachs.io' : 'https://sandbox-api.bachs.io');

async function api(path, { method = 'GET', body, idempotencyKey } = {}) {
  const headers = { Authorization: `Bearer ${KEY()}`, 'Content-Type': 'application/json' };
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
  const r = await fetch(`${base()}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data?.error?.message || data?.message || `bachs ${path} failed (${r.status})`);
  return data;
}

// Create a hosted checkout session. amount is a number in major units; bachs wants a decimal
// string. success_url/cancel_url must be public https (bachs refuses localhost).
export async function createCheckout({ amount, currency, reference, customer, successUrl, cancelUrl, metadata = {}, idempotencyKey }) {
  const body = {
    pricing: { currency, amount: String(amount) },
    reference,
    success_url: successUrl,
    cancel_url: cancelUrl,
    metadata,
    ...(customer ? { customer } : {}),
    customer_creation: 'always'
  };
  const d = await api('/v1/checkout-sessions', { method: 'POST', body, idempotencyKey: idempotencyKey || reference });
  return { checkoutId: d.checkout_id, checkoutUrl: d.checkout_url, status: d.status, raw: d };
}

export async function getCheckout(checkoutId) { return api(`/v1/checkout-sessions/${encodeURIComponent(checkoutId)}`); }
export async function getPayment(paymentId) { return api(`/v1/payments/${encodeURIComponent(paymentId)}`); }

// Payment is fulfillable (docs: succeeded | accepted | overpaid; compared case-insensitively).
export function isPaid(status) { return ['succeeded', 'accepted', 'overpaid'].includes(String(status || '').toLowerCase()); }

// Verify a webhook. Returns the parsed event on success, or null if the signature/timestamp is
// invalid. Pass the RAW (unparsed) body string and the request headers.
// ── Payouts / disbursements ───────────────────────────────────────────────────────────────────
// bachs supports sending money out (creator earnings → their bank/mobile-money). Modelled on the
// same REST conventions as checkout above: Bearer auth, /v1 base, Idempotency-Key. Field names
// follow bachs' documented payout resource; adjust ONLY if their live docs differ — this stays
// dormant until BACHS_SECRET_KEY is set, so nothing claims to pay out before it's wired to a key.

// Banks/channels available for a destination country (for the operator's payout picker).
export async function listPayoutBanks(country = 'NG') {
  try {
    const d = await api(`/v1/payout-banks?country=${encodeURIComponent(country)}`);
    const banks = (d.banks || d.data || []).map((b) => ({ code: b.code || b.bank_code || b.id, name: b.name || b.bank_name }));
    return { ok: true, banks };
  } catch (e) {
    return { ok: false, banks: [], detail: e.message };
  }
}

// Send a payout. `d` = destination { accountNumber, bankCode, accountName?, channel? };
// `channel` is 'bank' (default) or 'mobile_money'. Returns the dispatcher's standard shape.
export async function createPayout(d, { amount, currency, reference, narration }) {
  const body = {
    amount: String(amount),
    currency,
    reference,
    narration: narration || 'EFIKO creator payout',
    destination: {
      type: d.channel === 'mobile_money' ? 'mobile_money' : 'bank_account',
      bank_code: d.bankCode,
      account_number: d.accountNumber,
      ...(d.accountName ? { account_name: d.accountName } : {})
    }
  };
  try {
    const r = await api('/v1/payouts', { method: 'POST', body, idempotencyKey: reference });
    return {
      ok: true,
      transferId: r.payout_id || r.id,
      status: r.status || 'processing',
      recipientName: r.destination?.account_name || d.accountName || null,
      raw: r
    };
  } catch (e) {
    return { ok: false, detail: e.message };
  }
}

export async function getPayout(payoutId) { return api(`/v1/payouts/${encodeURIComponent(payoutId)}`); }

export function verifyWebhook(rawBody, headers) {
  const secret = WEBHOOK_SECRET();
  if (!secret) return null;
  const h = headers || {};
  const sigV2 = h['x-bachs-signature-v2'] || h['X-Bachs-Signature-V2'] || '';
  const legacy = h['x-bachs-signature'] || h['X-Bachs-Signature'] || '';
  let ts = null; const v1s = [];
  if (sigV2) {
    for (const part of String(sigV2).split(',')) {
      const [k, v] = part.split('=');
      if (k === 't') ts = Number(v);
      if (k === 'v1' && v) v1s.push(v);
    }
  }
  if (ts == null) ts = Number(h['x-bachs-timestamp'] || h['X-Bachs-Timestamp'] || 0);
  if (!ts || Math.abs(Date.now() / 1000 - ts) > SIG_TOLERANCE_S) return null;
  const expected = createHmac('sha256', secret).update(`${ts}.${rawBody}`).digest('hex');
  const candidates = v1s.length ? v1s : (legacy ? [legacy] : []);
  const match = candidates.some((c) => {
    try { const a = Buffer.from(c, 'hex'); const b = Buffer.from(expected, 'hex'); return a.length === b.length && timingSafeEqual(a, b); } catch { return false; }
  });
  if (!match) return null;
  try { return JSON.parse(rawBody); } catch { return null; }
}
