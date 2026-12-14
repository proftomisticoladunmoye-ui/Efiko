// EFIKO — creator / organisation storefronts (Phase 3). A public, read-only page per creator or
// institution that gathers everything they've published — courses and exam-prep packs — behind
// their own logo and name, like a mini marketplace of their own. Powers in-app "more by this
// creator" suggestions and the per-creator SEO pages. Pure aggregation over existing records.
import { listPublishedCourses } from './creatorCourses.js';
import { listPublishedPreps } from './examPreps.js';
import { getBranding } from './branding.js';

const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);

/** A stable, readable public handle for an owner (name + short id suffix, so names can collide). */
export function ownerHandle(ownerId, name) {
  return `${slug(name) || 'creator'}-${String(ownerId || '').slice(-6)}`;
}

const courseCard = (c) => ({ kind: 'course', id: c.courseId, title: c.title, description: c.description || '', price: c.price || 0, currency: c.currency || 'NGN', cover: c.cover || null });
const prepCard = (p) => ({ kind: 'prep', id: p.id, title: p.title, description: p.description || '', exam: p.exam || '', subject: p.subject || '', questionCount: (p.questions || []).length, price: p.price || 0, currency: p.currency || 'NGN' });

/** A single owner's storefront: their branding + all their published courses and preps. Returns
 *  null if the owner has nothing published (no empty storefronts). */
export async function getStorefront(ownerId) {
  if (!ownerId) return null;
  const courses = (await listPublishedCourses()).filter((c) => c.ownerId === ownerId);
  const preps = (await listPublishedPreps()).filter((p) => p.ownerId === ownerId);
  if (!courses.length && !preps.length) return null;
  const b = await getBranding(ownerId);
  const name = b?.brandName || courses[0]?.ownerName || preps[0]?.ownerName || 'Creator';
  const type = courses[0]?.ownerType || preps[0]?.ownerType || b?.ownerType || 'creator';
  return {
    owner: { id: ownerId, name, logo: b?.logo || null, type, handle: ownerHandle(ownerId, name) },
    courses: courses.map(courseCard),
    preps: preps.map(prepCard)
  };
}

/** Lightweight "more by this creator" — a few OTHER items by the same owner, excluding one id. */
export async function moreByOwner(ownerId, excludeId, limit = 6) {
  const sf = await getStorefront(ownerId);
  if (!sf) return { owner: null, items: [] };
  const items = [...sf.courses, ...sf.preps].filter((x) => x.id !== excludeId).slice(0, limit);
  return { owner: sf.owner, items };
}

/** Every owner with published content — for discovery and the SEO build. */
export async function listStorefronts() {
  const courses = await listPublishedCourses();
  const preps = await listPublishedPreps();
  const byOwner = new Map();
  const bump = (ownerId, ownerName, ownerType, field) => {
    if (!ownerId) return;
    const e = byOwner.get(ownerId) || { ownerId, name: ownerName || '', type: ownerType || 'creator', courses: 0, preps: 0 };
    e[field] += 1;
    if (!e.name && ownerName) e.name = ownerName;
    byOwner.set(ownerId, e);
  };
  for (const c of courses) bump(c.ownerId, c.ownerName, c.ownerType, 'courses');
  for (const p of preps) bump(p.ownerId, p.ownerName, p.ownerType, 'preps');

  const out = [];
  for (const e of byOwner.values()) {
    const b = await getBranding(e.ownerId);
    const name = b?.brandName || e.name || 'Creator';
    out.push({ ownerId: e.ownerId, name, logo: b?.logo || null, type: e.type, handle: ownerHandle(e.ownerId, name), courses: e.courses, preps: e.preps });
  }
  return out.sort((a, b) => (b.courses + b.preps) - (a.courses + a.preps));
}
