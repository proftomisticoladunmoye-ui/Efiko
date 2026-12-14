// EFIKO — billing orchestration (Phase 4). Turns a bachs checkout into real entitlements:
// a paid subscription (activates the plan; the wallet then allocates that plan's monthly credits)
// or a credit-bundle top-up (adds to the purchased bucket). Fulfilment is idempotent and happens
// only from a signature-verified webhook or a server-side verify — never from a browser redirect.
import { randomBytes } from 'node:crypto';
import { kvGet, kvPut, kvAll } from './kv.js';
import { getPlan } from './plans.js';
import { getBundle } from './bundles.js';
import { setSubscription } from './subscriptions.js';
import { credit as walletCredit } from './wallet.js';
import { activateCertBranding, getBrandingPrice } from './branding.js';
import * as bachs from './payments/bachs.js';

const PAYMENTS = 'payments';
const INVOICES = 'invoices';
const EVENTS = 'billing_events'; // webhook dedupe
const DAY = 24 * 60 * 60 * 1000;

export const billingProvider = () => 'bachs';
export const billingConfigured = () => bachs.bachsConfigured();

async function newPayment(rec) { const id = rec.reference; await kvPut(PAYMENTS, id, { ...rec, status: 'pending', createdAt: Date.now() }); return rec; }
async function getPayment(reference) { return kvGet(PAYMENTS, reference); }

// Start a subscription checkout. Price is taken from the plan on the SERVER (never the client).
export async function startSubscriptionCheckout(user, planId, billingCycle, baseUrl) {
  if (!billingConfigured()) { const e = new Error('Payments are not yet activated.'); e.code = 503; throw e; }
  const plan = await getPlan(planId);
  if (!plan || plan.id === 'free') { const e = new Error('Choose a paid plan.'); e.code = 400; throw e; }
  const cycle = billingCycle === 'annual' ? 'annual' : 'monthly';
  const amount = cycle === 'annual' ? plan.priceAnnual : plan.priceMonthly;
  const currency = plan.currency || 'UGX';
  const reference = `sub_${user.userId}_${randomBytes(5).toString('hex')}`;
  await newPayment({ reference, userId: user.userId, kind: 'subscription', planId, billingCycle: cycle, amount, currency });
  const { checkoutUrl, checkoutId } = await bachs.createCheckout({
    amount, currency, reference,
    customer: { email: user.email, name: user.name },
    successUrl: `${baseUrl}/?billing=success&ref=${reference}`,
    cancelUrl: `${baseUrl}/?billing=cancel`,
    metadata: { kind: 'subscription', planId, billingCycle: cycle, userId: user.userId, reference }
  });
  const p = await getPayment(reference); p.checkoutId = checkoutId; await kvPut(PAYMENTS, reference, p);
  return { checkoutUrl, reference };
}

// Start a credit-bundle checkout (one-off top-up).
export async function startBundleCheckout(user, bundleId, baseUrl) {
  if (!billingConfigured()) { const e = new Error('Payments are not yet activated.'); e.code = 503; throw e; }
  const bundle = await getBundle(bundleId);
  if (!bundle) { const e = new Error('Unknown bundle.'); e.code = 400; throw e; }
  const reference = `cr_${user.userId}_${randomBytes(5).toString('hex')}`;
  await newPayment({ reference, userId: user.userId, kind: 'bundle', bundleId, amount: bundle.price, currency: bundle.currency || 'UGX' });
  const { checkoutUrl, checkoutId } = await bachs.createCheckout({
    amount: bundle.price, currency: bundle.currency || 'UGX', reference,
    customer: { email: user.email, name: user.name },
    successUrl: `${baseUrl}/?billing=success&ref=${reference}`,
    cancelUrl: `${baseUrl}/?billing=cancel`,
    metadata: { kind: 'bundle', bundleId, userId: user.userId, reference }
  });
  const p = await getPayment(reference); p.checkoutId = checkoutId; await kvPut(PAYMENTS, reference, p);
  return { checkoutUrl, reference };
}

// Start a certificate co-branding checkout (one-off unlock, "equivalent of $2"). Once paid, the
// creator/org's logo appears on every certificate their courses issue. Price is server-set.
export async function startCertBrandingCheckout(user, baseUrl) {
  if (!billingConfigured()) { const e = new Error('Payments are not yet activated.'); e.code = 503; throw e; }
  const price = await getBrandingPrice();
  const reference = `brand_${user.userId}_${randomBytes(5).toString('hex')}`;
  await newPayment({ reference, userId: user.userId, kind: 'cert_branding', amount: price.amount, currency: price.currency });
  const { checkoutUrl, checkoutId } = await bachs.createCheckout({
    amount: price.amount, currency: price.currency, reference,
    customer: { email: user.email, name: user.name },
    successUrl: `${baseUrl}/?billing=success&ref=${reference}`,
    cancelUrl: `${baseUrl}/?billing=cancel`,
    metadata: { kind: 'cert_branding', userId: user.userId, reference }
  });
  const p = await getPayment(reference); p.checkoutId = checkoutId; await kvPut(PAYMENTS, reference, p);
  return { checkoutUrl, reference };
}

// Apply a successful payment exactly once. Returns the fulfilment result.
async function fulfill(reference) {
  const p = await getPayment(reference);
  if (!p) return { ok: false, error: 'unknown reference' };
  if (p.status === 'paid') return { ok: true, duplicate: true };
  p.status = 'paid'; p.paidAt = Date.now();
  await kvPut(PAYMENTS, reference, p);
  if (p.kind === 'subscription') {
    await setSubscription(p.userId, { planId: p.planId, billingCycle: p.billingCycle });
    // wallet reallocates the new plan's monthly credits on next read (new billing period).
  } else if (p.kind === 'bundle') {
    const bundle = await getBundle(p.bundleId);
    if (bundle) await walletCredit(p.userId, bundle.credits, { bucket: 'purchased', source: 'purchase', operation: 'purchase', expiresAt: Date.now() + (bundle.validityDays || 365) * DAY });
  } else if (p.kind === 'cert_branding') {
    await activateCertBranding(p.userId);
  }
  // minimal invoice record
  await kvPut(INVOICES, `inv_${reference}`, { id: `inv_${reference}`, userId: p.userId, reference, amount: p.amount, currency: p.currency, kind: p.kind, status: 'paid', issuedAt: Date.now() });
  return { ok: true, kind: p.kind };
}

// Handle a verified webhook event (already signature-checked by the caller). Idempotent per id.
export async function handleWebhook(event) {
  if (!event?.id) return { ok: false };
  if (await kvGet(EVENTS, event.id)) return { ok: true, duplicate: true };
  await kvPut(EVENTS, event.id, { id: event.id, type: event.type, at: Date.now() });
  const success = ['checkout.completed', 'collection.succeeded'].includes(event.type);
  if (!success) return { ok: true, ignored: event.type };
  const data = event.data?.object || event.data || {};
  const md = data.metadata || event.metadata || {};
  const reference = md.reference || data.reference;
  if (!reference) return { ok: false, error: 'no reference' };
  return fulfill(reference);
}

// Redirect-return fallback: verify with bachs, then fulfil. Used when the user lands back on the
// success URL (the webhook is authoritative, but this makes activation feel instant).
export async function verifyAndFulfill(reference) {
  const p = await getPayment(reference);
  if (!p) return { ok: false, error: 'unknown reference' };
  if (p.status === 'paid') return { ok: true, duplicate: true, kind: p.kind };
  try {
    if (p.checkoutId) {
      const chk = await bachs.getCheckout(p.checkoutId);
      const status = chk.status || chk.payment_status;
      const payId = chk.payment_id || chk.charge_id;
      let paid = bachs.isPaid(status);
      if (!paid && payId) { const pay = await bachs.getPayment(payId); paid = bachs.isPaid(pay.status); }
      if (paid) return fulfill(reference);
    }
  } catch { /* leave pending; the webhook will settle it */ }
  return { ok: false, pending: true };
}
