// EFIKO — creator/org storefront client API (Phase 3).
const GATEWAY = import.meta.env.VITE_GATEWAY || 'http://localhost:4100';

export async function fetchStorefront(ownerId) {
  const r = await fetch(`${GATEWAY}/storefront/${encodeURIComponent(ownerId)}`);
  if (!r.ok) throw new Error((await r.json().catch(() => ({})))?.error || `Storefront not found (${r.status})`);
  return (await r.json()).storefront;
}
export async function fetchStorefronts() {
  try { const r = await fetch(`${GATEWAY}/storefronts`); if (!r.ok) return []; return (await r.json()).storefronts || []; } catch { return []; }
}
export async function fetchFeatured() {
  try { const r = await fetch(`${GATEWAY}/featured`); if (!r.ok) return []; return (await r.json()).featured || []; } catch { return []; }
}
export async function fetchMoreByOwner(ownerId, excludeId) {
  try { const r = await fetch(`${GATEWAY}/storefront/${encodeURIComponent(ownerId)}/more?exclude=${encodeURIComponent(excludeId || '')}`); if (!r.ok) return { owner: null, items: [] }; return await r.json(); } catch { return { owner: null, items: [] }; }
}
