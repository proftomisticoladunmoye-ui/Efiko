// EFIKO — operator announcements. The platform owner posts a message that learners see in-app
// when they next open Efiko: re-engagement nudges, a "become a creator & earn" invite, product
// news. Audience can be targeted by account type. kv-backed, so it works with files or Postgres.
import { randomBytes } from 'node:crypto';
import { kvGet, kvPut, kvAll, kvDel } from './kv.js';

const COLL = 'announcements';
const AUDIENCES = new Set(['all', 'learner', 'creator', 'organization']);

// Create an announcement. cta/ctaSection are optional (a button that deep-links into a section,
// e.g. the creator dashboard). audience filters who sees it.
export async function createAnnouncement({ title, body, cta = '', ctaSection = '', audience = 'all' } = {}) {
  if (!title || !String(title).trim()) throw new Error('a title is required');
  const rec = {
    id: `ann_${randomBytes(6).toString('hex')}`,
    title: String(title).trim().slice(0, 120),
    body: String(body || '').trim().slice(0, 600),
    cta: String(cta || '').trim().slice(0, 40),
    ctaSection: String(ctaSection || '').trim().slice(0, 40),
    audience: AUDIENCES.has(audience) ? audience : 'all',
    active: true,
    createdAt: Date.now()
  };
  await kvPut(COLL, rec.id, rec);
  return rec;
}

export async function listAnnouncements() {
  return (await kvAll(COLL)).sort((a, b) => b.createdAt - a.createdAt);
}

export async function setAnnouncementActive(id, active) {
  const a = await kvGet(COLL, id);
  if (!a) return null;
  a.active = !!active;
  await kvPut(COLL, id, a);
  return a;
}

export async function deleteAnnouncement(id) {
  await kvDel(COLL, id);
}

// Active announcements a given account should see (audience-filtered). accountType null = visitor.
export async function activeAnnouncementsFor(accountType) {
  const rows = (await kvAll(COLL)).filter((a) => a.active);
  const visible = rows.filter((a) => a.audience === 'all' || a.audience === accountType);
  return visible.sort((a, b) => b.createdAt - a.createdAt).map(({ id, title, body, cta, ctaSection, createdAt }) => ({ id, title, body, cta, ctaSection, createdAt }));
}
