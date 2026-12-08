// EFIKO — Efiko Credits wallet + immutable ledger (Billing Phase 3). Replaces the old daily
// allowance with a MONTHLY wallet made of separate buckets (subscription / purchased /
// promotional / admin) and an append-only transaction ledger that is never overwritten. Every
// chargeable AI operation deducts here; balances are always reconciled to the ledger.
//
// Deduction priority: subscription credits first (they expire at cycle end), then promotional,
// then purchased, then admin. No negative balances. Costs are admin-configurable.
import { randomBytes } from 'node:crypto';
import { kvGet, kvPut, kvAll } from './kv.js';
import { getSubscription } from './subscriptions.js';
import { getPlan } from './plans.js';

const WALLETS = 'credit_wallets';        // fast per-user balance summary (reconciled to the ledger)
const LEDGER = 'credit_transactions';    // append-only; one record per transaction
const CONFIG = 'config';
const COSTS_KEY = 'credit_costs';
const BUCKETS = ['subscription', 'promotional', 'purchased', 'admin']; // also the deduction order

// Configurable credit costs per operation (spec Part 4.2). Seeded; admin-overridable.
const DEFAULT_COSTS = {
  assist: 10,                 // short AI explanation / chat / teach-back feedback
  detailed_explanation: 25,
  problem_solving: 40,
  generation: 30,             // whiteboard / full-lesson generation
  voice: 20,
  pdf_analysis: 50,
  extended_document: 100
};
export async function getCosts() { const c = await kvGet(CONFIG, COSTS_KEY); return { ...DEFAULT_COSTS, ...(c?.costs || {}) }; }
export async function saveCosts(costs) { await kvPut(CONFIG, COSTS_KEY, { costs, updatedAt: Date.now() }); return getCosts(); }
export async function costOf(operation) { return (await getCosts())[operation] ?? DEFAULT_COSTS.assist; }

const freshWallet = (userId) => ({ userId, subscription: 0, promotional: 0, purchased: 0, admin: 0, lastAllocPeriod: null, updatedAt: Date.now() });
const sum = (w) => w.subscription + w.promotional + w.purchased + w.admin;
async function getRaw(userId) { return (await kvGet(WALLETS, userId)) || freshWallet(userId); }

async function writeLedger(entry) {
  const rec = { id: `ct_${randomBytes(8).toString('hex')}`, createdAt: Date.now(), ...entry };
  await kvPut(LEDGER, rec.id, rec);
  return rec;
}

// Which monthly allocation window we're in (free = calendar month; paid = the billing period).
function periodKey(sub) {
  if (!sub || sub.planId === 'free') { const d = new Date(); return `free-${d.getUTCFullYear()}-${d.getUTCMonth()}`; }
  return `${sub.planId}-${sub.currentPeriodStart || 0}`;
}

// Grant this period's subscription credits once (idempotent per period); expire last period's.
export async function ensureAllocation(userId) {
  const w = await getRaw(userId);
  const sub = await getSubscription(userId);
  const plan = (await getPlan(sub.planId)) || (await getPlan('free'));
  const pk = periodKey(sub);
  if (w.lastAllocPeriod === pk) return w;
  if (w.subscription > 0) {
    await writeLedger({ userId, transaction_type: 'expiration', amount: -w.subscription, bucket: 'subscription', source: 'cycle', operation: 'expire', balance_before: sum(w), balance_after: sum(w) - w.subscription });
    w.subscription = 0;
  }
  const grant = plan?.monthlyCredits || 0;
  const before = sum(w);
  w.subscription = grant;
  w.lastAllocPeriod = pk;
  w.updatedAt = Date.now();
  await kvPut(WALLETS, userId, w);
  await writeLedger({ userId, transaction_type: 'allocation', amount: grant, bucket: 'subscription', source: 'subscription', operation: 'allocate', plan: plan?.id, balance_before: before, balance_after: sum(w) });
  return w;
}

export async function getWallet(userId) {
  const w = await ensureAllocation(userId);
  const sub = await getSubscription(userId);
  const plan = (await getPlan(sub.planId)) || (await getPlan('free'));
  return { available: sum(w), subscription: w.subscription, promotional: w.promotional, purchased: w.purchased, admin: w.admin, allocation: plan?.monthlyCredits || 0, planId: sub.planId };
}

// Deduct for an operation. Idempotent per key (a retried request never double-charges).
export async function charge(userId, amount, { operation = 'assist', idempotencyKey = null } = {}) {
  if (!(amount > 0)) return { ok: true, available: (await getWallet(userId)).available };
  if (idempotencyKey) {
    const dup = (await kvAll(LEDGER)).find((e) => e.idempotency_key === idempotencyKey && e.transaction_type === 'deduction');
    if (dup) return { ok: true, available: dup.balance_after, duplicate: true };
  }
  const w = await ensureAllocation(userId);
  const before = sum(w);
  if (before < amount) return { ok: false, error: 'insufficient', available: before };
  let remaining = amount;
  for (const b of BUCKETS) { if (remaining <= 0) break; const take = Math.min(w[b], remaining); w[b] -= take; remaining -= take; }
  w.updatedAt = Date.now();
  await kvPut(WALLETS, userId, w);
  await writeLedger({ userId, transaction_type: 'deduction', amount: -amount, operation, source: 'ai', balance_before: before, balance_after: sum(w), idempotency_key: idempotencyKey });
  return { ok: true, available: sum(w) };
}

// Add credits to a bucket (purchase / promo / admin grant). expiresAt optional.
export async function credit(userId, amount, { bucket = 'purchased', source = 'purchase', operation = 'purchase', expiresAt = null } = {}) {
  if (!(amount > 0)) return getWallet(userId);
  if (!BUCKETS.includes(bucket)) bucket = 'purchased';
  const w = await ensureAllocation(userId);
  const before = sum(w);
  w[bucket] += amount; w.updatedAt = Date.now();
  await kvPut(WALLETS, userId, w);
  await writeLedger({ userId, transaction_type: source === 'promo' ? 'adjustment' : 'purchase', amount, bucket, source, operation, expires_at: expiresAt, balance_before: before, balance_after: sum(w) });
  return getWallet(userId);
}

// Reverse a deduction (failed AI op). Idempotent: a key is refunded at most once.
export async function refund(userId, idempotencyKey) {
  if (!idempotencyKey) return { ok: false };
  const all = await kvAll(LEDGER);
  const ded = all.find((e) => e.idempotency_key === idempotencyKey && e.transaction_type === 'deduction' && e.userId === userId);
  if (!ded) return { ok: false };
  if (all.find((e) => e.idempotency_key === idempotencyKey && e.transaction_type === 'refund')) return { ok: true, duplicate: true };
  const amt = Math.abs(ded.amount);
  const w = await getRaw(userId);
  const before = sum(w);
  w.subscription += amt; w.updatedAt = Date.now();
  await kvPut(WALLETS, userId, w);
  await writeLedger({ userId, transaction_type: 'refund', amount: amt, operation: ded.operation, source: 'refund', idempotency_key: idempotencyKey, balance_before: before, balance_after: sum(w) });
  return { ok: true };
}

export async function ledger(userId, limit = 50) {
  return (await kvAll(LEDGER)).filter((e) => e.userId === userId).sort((a, b) => b.createdAt - a.createdAt).slice(0, limit);
}
