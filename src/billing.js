// EFIKO — client billing (Phase 4): start a bachs checkout for a plan or credit bundle, and
// verify on return. Prices/entitlements are decided by the server; the client only kicks off the
// hosted checkout and redirects to it.
const GATEWAY = import.meta.env.VITE_GATEWAY || 'http://localhost:4100';
const auth = () => { const t = localStorage.getItem('efiko-user-token'); return t ? { Authorization: `Bearer ${t}` } : {}; };
const H = () => ({ 'Content-Type': 'application/json', ...auth() });

export async function fetchBillingConfig() {
  try { const r = await fetch(`${GATEWAY}/billing/config`); return r.ok ? await r.json() : { configured: false }; } catch { return { configured: false }; }
}
export async function fetchBundles() {
  try { const r = await fetch(`${GATEWAY}/billing/bundles`); return r.ok ? (await r.json()).bundles || [] : []; } catch { return []; }
}

// Returns { checkoutUrl } on success; throws Error with .notConfigured when payments aren't live.
export async function startSubscriptionCheckout(planId, billingCycle) {
  const r = await fetch(`${GATEWAY}/billing/checkout`, { method: 'POST', headers: H(), body: JSON.stringify({ planId, billingCycle }) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(d.error || 'Checkout unavailable.'); e.notConfigured = r.status === 503; throw e; }
  return d;
}
export async function startCreditCheckout(bundleId) {
  const r = await fetch(`${GATEWAY}/billing/checkout/credits`, { method: 'POST', headers: H(), body: JSON.stringify({ bundleId }) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(d.error || 'Checkout unavailable.'); e.notConfigured = r.status === 503; throw e; }
  return d;
}
export async function verifyBilling(ref) {
  try { const r = await fetch(`${GATEWAY}/billing/verify?ref=${encodeURIComponent(ref)}`, { headers: auth() }); return r.ok ? await r.json() : { ok: false }; } catch { return { ok: false }; }
}
