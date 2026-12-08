// EFIKO — client access to operator announcements (audience-filtered server-side).
const GATEWAY = import.meta.env.VITE_GATEWAY || 'http://localhost:4100';
const authHeaders = () => { const t = localStorage.getItem('efiko-user-token'); return t ? { Authorization: `Bearer ${t}` } : {}; };

export async function fetchAnnouncements() {
  try {
    const r = await fetch(`${GATEWAY}/announcements`, { headers: authHeaders() });
    if (!r.ok) return [];
    return (await r.json()).announcements || [];
  } catch { return []; }
}
