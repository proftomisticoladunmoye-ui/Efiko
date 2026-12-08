// EFIKO — client access to subscription plans (prices come from the server, never the client).
const GATEWAY = import.meta.env.VITE_GATEWAY || 'http://localhost:4100';

export async function fetchPlans() {
  try {
    const r = await fetch(`${GATEWAY}/plans`);
    if (!r.ok) return [];
    return (await r.json()).plans || [];
  } catch { return []; }
}
