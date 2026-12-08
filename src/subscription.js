// EFIKO — client access to the user's subscription (Billing Phase 2b).
const GATEWAY = import.meta.env.VITE_GATEWAY || 'http://localhost:4100';
const auth = () => { const t = localStorage.getItem('efiko-user-token'); return t ? { Authorization: `Bearer ${t}` } : {}; };

export async function fetchSubscription() {
  try {
    const r = await fetch(`${GATEWAY}/subscription`, { headers: auth() });
    if (!r.ok) return null;
    return await r.json(); // { subscription, plan }
  } catch { return null; }
}

async function post(path) {
  const r = await fetch(`${GATEWAY}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...auth() }, body: '{}' });
  if (!r.ok) throw new Error('request failed');
  return (await r.json()).subscription;
}
export const cancelSubscription = () => post('/subscription/cancel');
