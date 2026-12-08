// EFIKO — AI Credits (Phase 3: thin compatibility layer over the monthly wallet). The old daily
// allowance is gone; credits now live in the ledger-backed wallet (server/core/wallet.js) with
// monthly allocation by plan. These wrappers keep the existing callers (chargeAI, /credits)
// working unchanged while the real logic lives in the wallet. Visitors still use the IP rate
// limiter (no wallet).
import { getWallet, charge, costOf } from './wallet.js';

/** Current credit state for the UI meter. balance = spendable now; allocation = monthly grant. */
export async function getCredits(userId) {
  const w = await getWallet(userId);
  return {
    balance: w.available,
    tier: w.planId,
    allocation: w.allocation,
    dailyGrant: w.allocation, // legacy field name the meter still reads; now the monthly allocation
    buckets: { subscription: w.subscription, promotional: w.promotional, purchased: w.purchased, admin: w.admin }
  };
}

/** Deduct `cost` for an operation. Returns { ok, balance, error? }. */
export async function spend(userId, cost, meta = {}) {
  const r = await charge(userId, cost, meta);
  return { ok: r.ok, balance: r.available, error: r.error };
}

export { costOf };
