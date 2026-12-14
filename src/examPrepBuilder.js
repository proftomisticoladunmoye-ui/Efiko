// EFIKO — Exam Prep Builder client API (Phase 2). Thin fetch helpers for creator exam-prep packs.
const GATEWAY = import.meta.env.VITE_GATEWAY || 'http://localhost:4100';
const token = () => { try { return localStorage.getItem('efiko-user-token') || ''; } catch { return ''; } };
const headers = () => ({ 'Content-Type': 'application/json', Authorization: `Bearer ${token()}` });
async function ok(res) { const d = await res.json().catch(() => ({})); if (!res.ok) throw new Error(d.error || `Request failed (${res.status})`); return d; }

export const TEMPLATE_URL = `${GATEWAY}/exam-preps/template.csv`;

export async function listMyPreps() {
  try { const r = await fetch(`${GATEWAY}/exam-preps/mine`, { headers: headers() }); if (!r.ok) return []; return (await r.json()).preps || []; } catch { return []; }
}
export async function getBuilderPrep(id) {
  const r = await fetch(`${GATEWAY}/exam-preps/builder/${encodeURIComponent(id)}`, { headers: headers() });
  return (await ok(r)).prep;
}
export async function savePrep(payload) {
  const r = await fetch(`${GATEWAY}/exam-preps/builder`, { method: 'POST', headers: headers(), body: JSON.stringify(payload) });
  return (await ok(r)).prep;
}
export async function generateQuestions(id, { count, difficulty }) {
  const r = await fetch(`${GATEWAY}/exam-preps/builder/generate`, { method: 'POST', headers: headers(), body: JSON.stringify({ id, count, difficulty }) });
  return (await ok(r)).prep;
}
export async function addQuestions(id, questions) {
  const r = await fetch(`${GATEWAY}/exam-preps/builder/questions`, { method: 'POST', headers: headers(), body: JSON.stringify({ id, questions }) });
  return (await ok(r)).prep;
}
export async function setQuestions(id, questions) {
  const r = await fetch(`${GATEWAY}/exam-preps/builder/questions`, { method: 'POST', headers: headers(), body: JSON.stringify({ id, questions, replace: true }) });
  return (await ok(r)).prep;
}
export async function uploadCsv(id, csv) {
  const r = await fetch(`${GATEWAY}/exam-preps/builder/upload`, { method: 'POST', headers: headers(), body: JSON.stringify({ id, csv }) });
  return ok(r); // { prep, added }
}
export async function publishPrep(id) {
  const r = await fetch(`${GATEWAY}/exam-preps/builder/publish`, { method: 'POST', headers: headers(), body: JSON.stringify({ id }) });
  return (await ok(r)).prep;
}
export async function deletePrep(id) {
  const r = await fetch(`${GATEWAY}/exam-preps/builder/delete`, { method: 'POST', headers: headers(), body: JSON.stringify({ id }) });
  return (await ok(r)).ok;
}

export const CURRENCIES = ['NGN', 'USD', 'GHS', 'KES', 'ZAR', 'UGX', 'TZS', 'RWF', 'XOF', 'EGP', 'EUR', 'GBP'];
