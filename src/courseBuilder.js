// EFIKO — Course Builder client API (Phase 1). Thin fetch helpers for the creator/lecturer
// course-building endpoints. All require a signed-in teaching account.
const GATEWAY = import.meta.env.VITE_GATEWAY || 'http://localhost:4100';
const token = () => { try { return localStorage.getItem('efiko-user-token') || ''; } catch { return ''; } };
const headers = () => ({ 'Content-Type': 'application/json', Authorization: `Bearer ${token()}` });

async function jsonOrThrow(res) {
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(d.error || `Request failed (${res.status})`);
  return d;
}

export async function listMyCourses() {
  try {
    const r = await fetch(`${GATEWAY}/courses/mine`, { headers: headers() });
    if (!r.ok) return [];
    return (await r.json()).courses || [];
  } catch { return []; }
}

export async function getBuilderCourse(courseId) {
  const r = await fetch(`${GATEWAY}/courses/builder/${encodeURIComponent(courseId)}`, { headers: headers() });
  return (await jsonOrThrow(r)).course;
}

export async function saveCourse(payload) {
  const r = await fetch(`${GATEWAY}/courses/builder`, { method: 'POST', headers: headers(), body: JSON.stringify(payload) });
  return (await jsonOrThrow(r)).course;
}

export async function addLesson(courseId, topic) {
  const r = await fetch(`${GATEWAY}/courses/builder/lesson`, { method: 'POST', headers: headers(), body: JSON.stringify({ courseId, topic }) });
  return (await jsonOrThrow(r)).lesson;
}

export async function generateFinalTest(courseId, { count, difficulty }) {
  const r = await fetch(`${GATEWAY}/courses/builder/final-test`, { method: 'POST', headers: headers(), body: JSON.stringify({ courseId, count, difficulty }) });
  return (await jsonOrThrow(r)).course;
}

export async function setFinalTestManual(courseId, questions) {
  const r = await fetch(`${GATEWAY}/courses/builder/final-test/manual`, { method: 'POST', headers: headers(), body: JSON.stringify({ courseId, questions }) });
  return (await jsonOrThrow(r)).course;
}

export async function publishCourse(courseId) {
  const r = await fetch(`${GATEWAY}/courses/builder/publish`, { method: 'POST', headers: headers(), body: JSON.stringify({ courseId }) });
  return (await jsonOrThrow(r)).course;
}

export async function deleteCourse(courseId) {
  const r = await fetch(`${GATEWAY}/courses/builder/delete`, { method: 'POST', headers: headers(), body: JSON.stringify({ courseId }) });
  return (await jsonOrThrow(r)).ok;
}

export const CURRENCIES = ['NGN', 'USD', 'GHS', 'KES', 'ZAR', 'UGX', 'TZS', 'RWF', 'XOF', 'EGP', 'EUR', 'GBP'];
