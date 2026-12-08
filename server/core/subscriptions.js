// EFIKO — subscriptions (Billing Phase 2b). One record per user tracking their current plan,
// billing cycle and period. A user with no record is on Free. Paid activation happens only
// after a verified payment (Phase 4) via setSubscription; here we also support the no-payment
// actions a user can always take: cancel (stop auto-renew, keep access to period end) and
// toggle auto-renew. kv-backed so it works with files or Postgres.
import { kvGet, kvPut } from './kv.js';
import { getPlan } from './plans.js';

const COLL = 'subscriptions';
const DAY = 24 * 60 * 60 * 1000;

function freeSub(userId) {
  return { userId, planId: 'free', status: 'active', billingCycle: null, startDate: null, currentPeriodStart: null, currentPeriodEnd: null, nextBillingDate: null, autoRenew: false };
}

export async function getSubscription(userId) {
  return (await kvGet(COLL, userId)) || freeSub(userId);
}

// A user's subscription joined with its plan details (for the UI).
export async function getSubscriptionView(userId) {
  const sub = await getSubscription(userId);
  const plan = await getPlan(sub.planId) || await getPlan('free');
  return { subscription: sub, plan };
}

// Activate/replace a paid subscription — called after a verified payment or by an admin.
export async function setSubscription(userId, { planId, billingCycle = 'monthly', autoRenew = true } = {}) {
  const plan = await getPlan(planId);
  if (!plan) throw new Error('unknown plan');
  if (planId === 'free') return downgradeToFree(userId);
  const now = Date.now();
  const days = billingCycle === 'annual' ? 365 : 30;
  const rec = {
    userId, planId, status: 'active', billingCycle,
    startDate: now, currentPeriodStart: now, currentPeriodEnd: now + days * DAY,
    nextBillingDate: now + days * DAY, autoRenew: !!autoRenew, updatedAt: now
  };
  await kvPut(COLL, userId, rec);
  return rec;
}

// Cancel: stop future renewal but keep paid access until the period ends.
export async function cancelSubscription(userId) {
  const s = await getSubscription(userId);
  if (s.planId === 'free') return s;
  s.autoRenew = false; s.status = 'cancelled'; s.cancelledAt = Date.now();
  await kvPut(COLL, userId, s);
  return s;
}

export async function setAutoRenew(userId, on) {
  const s = await getSubscription(userId);
  if (s.planId === 'free') return s;
  s.autoRenew = !!on;
  if (on && s.status === 'cancelled') s.status = 'active';
  await kvPut(COLL, userId, s);
  return s;
}

export async function downgradeToFree(userId) {
  const rec = { ...freeSub(userId), updatedAt: Date.now() };
  await kvPut(COLL, userId, rec);
  return rec;
}
