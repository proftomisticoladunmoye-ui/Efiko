// EFIKO — institutional seats, members, enrolment code & analytics (Billing Phase 5).
// An institution has a seat limit and a join code. Learners become members by entering the code,
// or an admin bulk-enrols a list of emails: existing users are added immediately; unknown emails
// become pending invites that are auto-claimed when that person signs up (no fake accounts, no
// email system required). Analytics are computed from member progress.
import { randomBytes } from 'node:crypto';
import { kvGet, kvPut, kvAll } from './kv.js';
import { createUser, findByEmail } from './users.js';

const ORG = 'institutions';
const MEMBERS = 'inst_members';
const INVITES = 'inst_invites';
const PROGRESS = 'progress';
const DAY = 24 * 60 * 60 * 1000;
const key = (orgId, userId) => `${orgId}__${userId}`;

const getOrgRec = (orgId) => kvGet(ORG, orgId);

export async function ensureEnrolCode(orgId) {
  const o = await getOrgRec(orgId); if (!o) return null;
  if (!o.enrolCode) { o.enrolCode = randomBytes(4).toString('hex').toUpperCase(); await kvPut(ORG, orgId, o); }
  return o.enrolCode;
}
export async function setSeatLimit(orgId, n) {
  const o = await getOrgRec(orgId); if (!o) return null;
  o.seatLimit = Math.max(0, Math.floor(Number(n) || 0)); await kvPut(ORG, orgId, o); return o.seatLimit;
}

export async function listMembers(orgId) { return (await kvAll(MEMBERS)).filter((m) => m.orgId === orgId && m.status !== 'removed'); }
export async function seatsUsed(orgId) { return (await listMembers(orgId)).length; }

export async function addMember(orgId, userId, { via = 'admin' } = {}) {
  const o = await getOrgRec(orgId); if (!o) throw new Error('institution not found');
  const id = key(orgId, userId);
  const existing = await kvGet(MEMBERS, id);
  if (existing && existing.status !== 'removed') return existing;
  if (o.seatLimit && (await seatsUsed(orgId)) >= o.seatLimit) throw new Error('seat limit reached');
  const rec = { id, orgId, userId, status: 'active', via, joinedAt: Date.now() };
  await kvPut(MEMBERS, id, rec);
  return rec;
}
export async function removeMember(orgId, userId) {
  const id = key(orgId, userId); const m = await kvGet(MEMBERS, id);
  if (m) { m.status = 'removed'; m.removedAt = Date.now(); await kvPut(MEMBERS, id, m); }
  return { ok: true };
}

// Learner joins by code.
export async function joinByCode(code, userId) {
  const c = String(code || '').toUpperCase().trim();
  const o = (await kvAll(ORG)).find((x) => (x.enrolCode || '').toUpperCase() === c);
  if (!o) throw new Error('That institution code is not valid.');
  await addMember(o.orgId, userId, { via: 'code' });
  return { orgId: o.orgId, institution: o.institution };
}

// Bulk-enrol a list of emails. Existing users are added now; unknown emails become invites.
export async function bulkEnrol(orgId, emails) {
  const o = await getOrgRec(orgId); if (!o) throw new Error('institution not found');
  const res = { added: 0, invited: 0, skipped: 0, failed: [] };
  for (const raw of emails) {
    const email = String(raw || '').toLowerCase().trim();
    if (!email || !email.includes('@')) { res.skipped++; continue; }
    try {
      if (o.seatLimit && (await seatsUsed(orgId)) >= o.seatLimit) { res.failed.push({ email, reason: 'seat limit reached' }); continue; }
      const u = await findByEmail(email);
      if (u) { await addMember(orgId, u.userId, { via: 'bulk' }); res.added++; }
      else { await kvPut(INVITES, `${orgId}__${email}`, { orgId, email, createdAt: Date.now() }); res.invited++; }
    } catch (e) { res.failed.push({ email, reason: e.message }); }
  }
  return res;
}

// Called on signup: if this email was invited by an institution, make them a member (claim a seat).
export async function claimInviteOnSignup(email, userId) {
  const e = String(email || '').toLowerCase().trim();
  const invite = (await kvAll(INVITES)).find((i) => i.email === e);
  if (!invite) return null;
  try { await addMember(invite.orgId, userId, { via: 'invite' }); await kvPut(INVITES, `${invite.orgId}__${e}`, { ...invite, claimedAt: Date.now(), claimed: true }); return invite.orgId; }
  catch { return null; }
}

// Institution analytics from member progress.
export async function analytics(orgId) {
  const members = await listMembers(orgId);
  const ids = new Set(members.map((m) => m.userId));
  const mine = (await kvAll(PROGRESS)).filter((p) => ids.has(p.userId));
  const active = new Set(mine.filter((p) => p.lastActiveAt && Date.now() - p.lastActiveAt < 14 * DAY).map((p) => p.userId)).size;
  const enrolments = mine.length;
  const completed = mine.filter((p) => p.completed).length;
  const quizzes = mine.reduce((n, p) => n + (p.attempts || 0), 0);
  const invited = (await kvAll(INVITES)).filter((i) => i.orgId === orgId && !i.claimed).length;
  const o = await getOrgRec(orgId);
  return {
    learners: members.length, invited, active,
    enrolments, completed,
    completionRate: enrolments ? Math.round((completed / enrolments) * 100) : 0,
    quizzes, seatLimit: o?.seatLimit || 0
  };
}
