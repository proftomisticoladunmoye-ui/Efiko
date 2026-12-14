// EFIKO — featured content (Phase 4: discovery). The operator curates a short list of published
// courses / exam-prep packs to promote on the landing page. Pure selection over existing records;
// anything that is unpublished or deleted silently drops out of the resolved list.
import { kvGet, kvPut } from './kv.js';
import { listPublishedCourses } from './creatorCourses.js';
import { listPublishedPreps } from './examPreps.js';

const COLL = 'featured';
const KEY = 'list';
const MAX = 24;

export async function getFeaturedIds() { return (await kvGet(COLL, KEY))?.items || []; }

export async function setFeaturedIds(items) {
  const clean = (Array.isArray(items) ? items : [])
    .filter((x) => x && x.id && (x.kind === 'course' || x.kind === 'prep'))
    .map((x) => ({ kind: x.kind, id: String(x.id) }))
    .slice(0, MAX);
  await kvPut(COLL, KEY, { items: clean, updatedAt: Date.now() });
  return clean;
}

const courseCard = (c) => ({ kind: 'course', id: c.courseId, title: c.title, description: c.description || '', price: c.price || 0, currency: c.currency || 'NGN', ownerId: c.ownerId, ownerName: c.ownerName });
const prepCard = (p) => ({ kind: 'prep', id: p.id, title: p.title, exam: p.exam || '', subject: p.subject || '', description: p.description || '', price: p.price || 0, currency: p.currency || 'NGN', questionCount: (p.questions || []).length, ownerId: p.ownerId, ownerName: p.ownerName });

/** Resolve the featured list to public cards, in the operator's chosen order. Drops items that are
 *  no longer published. */
export async function getFeatured() {
  const ids = await getFeaturedIds();
  if (!ids.length) return [];
  const cmap = new Map((await listPublishedCourses()).map((c) => [c.courseId, c]));
  const pmap = new Map((await listPublishedPreps()).map((p) => [p.id, p]));
  const out = [];
  for (const f of ids) {
    if (f.kind === 'course') { const c = cmap.get(f.id); if (c) out.push(courseCard(c)); }
    else { const p = pmap.get(f.id); if (p) out.push(prepCard(p)); }
  }
  return out;
}

/** Everything the operator can choose to feature (all published courses + preps). */
export async function listFeaturable() {
  const courses = (await listPublishedCourses()).map((c) => ({ kind: 'course', id: c.courseId, title: c.title, ownerName: c.ownerName, price: c.price || 0, currency: c.currency || 'NGN' }));
  const preps = (await listPublishedPreps()).map((p) => ({ kind: 'prep', id: p.id, title: p.title, ownerName: p.ownerName, exam: p.exam || '', price: p.price || 0, currency: p.currency || 'NGN' }));
  return { courses, preps };
}
