// EFIKO — lifecycle / follow-up emails. Branded, opt-out-respecting messages sent at key moments:
//   • welcome      — right after signup
//   • reengage     — a one-time gentle nudge for users who signed up but haven't returned
//   • completion   — when a learner finishes a course / earns a certificate
// Every send checks the user's opt-out flag and appends a one-click unsubscribe link (HMAC token,
// no login needed). Dormant-safe: if email isn't configured, sendEmail no-ops (see email.js).
import { createHmac, timingSafeEqual } from 'node:crypto';
import { sendEmail, emailConfigured } from './email.js';
import { getUser, setEmailOptOut, markEmailed, usersForReengagement } from './users.js';
import { listAllProgress } from './progress.js';
import { listAllCertificates } from './certificates.js';
import { getCourse } from './courses.js';
import { listAllCourses } from './creatorCourses.js';
import { listAllPreps } from './examPreps.js';

const WEEK = 7 * 24 * 60 * 60 * 1000;

const SECRET = () => process.env.EMAIL_UNSUB_SECRET || process.env.SESSION_SECRET || 'efiko-dev-unsub';
const BASE = () => (process.env.PUBLIC_SITE_URL || 'https://efikolearn.online').replace(/\/$/, '');
const APP = () => (process.env.PUBLIC_APP_URL || 'https://efikolearn.online').replace(/\/$/, '');

export { emailConfigured };

// --- Unsubscribe token (so a public link can opt a user out without a session) ---
export function unsubToken(userId) {
  return createHmac('sha256', SECRET()).update(`unsub:${userId}`).digest('hex').slice(0, 32);
}
export function verifyUnsub(userId, token) {
  if (!userId || !token) return false;
  const expected = unsubToken(userId);
  try { const a = Buffer.from(token); const b = Buffer.from(expected); return a.length === b.length && timingSafeEqual(a, b); }
  catch { return false; }
}
export function unsubUrl(userId) {
  return `${BASE()}/email/unsubscribe?u=${encodeURIComponent(userId)}&t=${unsubToken(userId)}`;
}
// Apply an unsubscribe request (verified token → set opt-out). Returns true on success.
export async function applyUnsubscribe(userId, token) {
  if (!verifyUnsub(userId, token)) return false;
  await setEmailOptOut(userId, true);
  return true;
}

// --- Shared branded shell (inline styles — email clients ignore <style>/external CSS) ---
function shell({ title, body, cta, ctaUrl, userId }) {
  const unsub = unsubUrl(userId);
  return `<!doctype html><html><body style="margin:0;background:#f4f6f5;font-family:Inter,Arial,sans-serif;color:#111827;">
  <div style="max-width:560px;margin:0 auto;padding:24px;">
    <div style="text-align:center;padding:8px 0 16px;">
      <span style="font-family:Poppins,Arial,sans-serif;font-weight:800;font-size:22px;color:#0E7A38;">Efiko</span>
    </div>
    <div style="background:#fff;border:1px solid #e5e7eb;border-radius:16px;overflow:hidden;">
      <div style="background:linear-gradient(135deg,#0E7A38,#22C55E);height:8px;"></div>
      <div style="padding:28px 26px;">
        <h1 style="margin:0 0 12px;font-family:Poppins,Arial,sans-serif;font-size:21px;line-height:1.3;color:#111827;">${title}</h1>
        <div style="font-size:15px;line-height:1.6;color:#374151;">${body}</div>
        ${cta ? `<div style="margin:24px 0 4px;"><a href="${ctaUrl}" style="display:inline-block;background:#0E7A38;color:#fff;text-decoration:none;font-weight:700;font-size:15px;padding:12px 22px;border-radius:999px;">${cta}</a></div>` : ''}
      </div>
    </div>
    <p style="text-align:center;font-size:12px;color:#9ca3af;line-height:1.6;margin:18px 0 0;">
      Efiko · Psychtrix Initiative Ltd · Kampala<br/>
      You're receiving this because you have an Efiko account.
      <a href="${unsub}" style="color:#6b7280;">Unsubscribe</a>
    </p>
  </div></body></html>`;
}

// Guard: resolve the user, honour opt-out and email availability. Returns the user or a reason.
async function ready(userId) {
  if (!emailConfigured()) return { skip: 'dormant' };
  const u = await getUser(userId);
  if (!u || !u.email) return { skip: 'no_user' };
  if (u.emailOptOut) return { skip: 'opted_out' };
  return { u };
}

// --- Welcome (on signup) ---
export async function sendWelcome(userId) {
  const r = await ready(userId);
  if (r.skip) return { ok: false, skipped: r.skip };
  const name = r.u.name?.split(' ')[0] || 'there';
  const html = shell({
    userId,
    title: `Welcome to Efiko, ${name}! 🎉`,
    body: `You just joined a learning platform built to work <b>anywhere</b> — even on low or no internet.
      <br/><br/>Here's a great way to start:
      <ul style="padding-left:18px;margin:10px 0;">
        <li>Ask the <b>AI tutor</b> any question and get a clear, worked answer.</li>
        <li>Try <b>Exam Prep</b> (WAEC, JAMB, TOEFL and more) with instant practice questions.</li>
        <li>Browse the <b>marketplace</b> for premium courses with certificates.</li>
      </ul>`,
    cta: 'Start learning', ctaUrl: `${APP()}/?utm_source=welcome_email`
  });
  const res = await sendEmail({ to: r.u.email, subject: `Welcome to Efiko, ${name} 🎉`, html });
  if (res.ok) await markEmailed(userId, 'welcomedAt');
  return res;
}

// --- Completion / certificate ---
export async function sendCompletion(userId, { courseTitle } = {}) {
  const r = await ready(userId);
  if (r.skip) return { ok: false, skipped: r.skip };
  const name = r.u.name?.split(' ')[0] || 'there';
  const course = courseTitle ? `<b>${courseTitle}</b>` : 'your course';
  const html = shell({
    userId,
    title: `Congratulations, ${name}! 🏆`,
    body: `You've completed ${course} on Efiko — that's real progress. Your certificate is ready to view,
      download and share on LinkedIn. Keep the momentum going with your next course.`,
    cta: 'View your certificate', ctaUrl: `${APP()}/?utm_source=completion_email`
  });
  return sendEmail({ to: r.u.email, subject: `🏆 You completed ${courseTitle || 'a course'} on Efiko`, html });
}

// --- One-time re-engagement nudge ---
export async function sendReengage(userId) {
  const r = await ready(userId);
  if (r.skip) return { ok: false, skipped: r.skip };
  const name = r.u.name?.split(' ')[0] || 'there';
  const html = shell({
    userId,
    title: `Your next lesson is waiting, ${name} 📚`,
    body: `Learning sticks when it's a habit. Just 10 minutes on Efiko today moves you forward:
      a quick AI explanation, a short practice quiz, or one bite-sized lesson — and it all works offline.`,
    cta: 'Pick up where you left off', ctaUrl: `${APP()}/?utm_source=reengage_email`
  });
  const res = await sendEmail({ to: r.u.email, subject: `${name}, your next lesson is waiting 📚`, html });
  if (res.ok) await markEmailed(userId, 'reengagedAt');
  return res;
}

// --- Weekly digest guard: ready + not emailed in the last ~6 days (survives restarts/double-runs) ---
const DAY = 24 * 60 * 60 * 1000;
const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const li = (items) => `<ul style="padding-left:18px;margin:10px 0;">${items.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`;
async function readyWeekly(userId) {
  const r = await ready(userId);
  if (r.skip) return r;
  if (r.u.weeklyDigestAt && Date.now() - r.u.weeklyDigestAt < WEEK - DAY) return { skip: 'throttled' };
  return r;
}

// --- Weekly learner nudge: finish a course you started ---
export async function sendCourseReminder(userId, { courses = [] } = {}) {
  const r = await readyWeekly(userId);
  if (r.skip) return { ok: false, skipped: r.skip };
  if (!courses.length) return { ok: false, skipped: 'nothing' };
  const name = r.u.name?.split(' ')[0] || 'there';
  const one = courses.length === 1;
  const html = shell({
    userId,
    title: `Finish what you started, ${name} 📚`,
    body: `You're part-way through ${one ? 'a course' : 'some courses'} on Efiko. A little this week gets you to the finish line — and a verifiable certificate you can share.
      <br/>${one ? 'Your course in progress:' : 'Your courses in progress:'}${li(courses)}
      It only takes 10 minutes, and it all works offline.`,
    cta: one ? 'Finish your course' : 'Continue learning', ctaUrl: `${APP()}/?utm_source=weekly_course`
  });
  const res = await sendEmail({ to: r.u.email, subject: `${name}, finish your course on Efiko 📚`, html });
  if (res.ok) await markEmailed(userId, 'weeklyDigestAt');
  return res;
}

// --- Weekly creator nudge: finish creating & publish ---
export async function sendCreatorReminder(userId, { courses = [], preps = [] } = {}) {
  const r = await readyWeekly(userId);
  if (r.skip) return { ok: false, skipped: r.skip };
  const drafts = [...courses, ...preps];
  if (!drafts.length) return { ok: false, skipped: 'nothing' };
  const name = r.u.name?.split(' ')[0] || 'there';
  const html = shell({
    userId,
    title: `Your work is almost ready to publish, ${name} ✍️`,
    body: `You have ${drafts.length === 1 ? 'a draft' : `${drafts.length} drafts`} on Efiko waiting to go live. Publishing lets learners find, take and (if you price it) buy your work — and it gets its own shareable page.
      <br/>Still in draft:${li(drafts)}
      Add a final test, set a price, and hit publish when you're ready.`,
    cta: 'Finish & publish', ctaUrl: `${APP()}/?utm_source=weekly_creator`
  });
  const res = await sendEmail({ to: r.u.email, subject: `${name}, publish your work on Efiko ✍️`, html });
  if (res.ok) await markEmailed(userId, 'weeklyDigestAt');
  return res;
}

// Weekly digest sweep: nudge learners with unfinished courses and creators with unpublished drafts.
// Each account gets at most ONE weekly email (a learner who is also a creator gets the creator one,
// which is sent first). Throttled per account via 'weeklyDigestAt'. Dormant-safe.
export async function runWeeklyDigestSweep({ limit = 1000 } = {}) {
  if (!emailConfigured()) return { ok: false, dormant: true, learnerSent: 0, creatorSent: 0 };

  // --- Creators first (so a creator-learner gets the creator nudge, not both) ---
  const emailed = new Set();
  const byOwner = new Map(); // ownerId -> { courses:[], preps:[] }
  for (const c of await listAllCourses()) if (!c.published && c.ownerId) { const e = byOwner.get(c.ownerId) || { courses: [], preps: [] }; e.courses.push(c.title); byOwner.set(c.ownerId, e); }
  for (const p of await listAllPreps()) if (!p.published && p.ownerId) { const e = byOwner.get(p.ownerId) || { courses: [], preps: [] }; e.preps.push(p.title); byOwner.set(p.ownerId, e); }
  let creatorSent = 0;
  for (const [ownerId, d] of byOwner) {
    const res = await sendCreatorReminder(ownerId, d);
    if (res.ok) { creatorSent++; emailed.add(ownerId); }
  }

  // --- Learners with started-but-not-certified courses ---
  const certSet = new Set((await listAllCertificates()).map((c) => `${c.userId}__${c.courseId}`));
  const byUser = new Map(); // userId -> Set(courseId)
  for (const p of await listAllProgress()) {
    const started = p.started || p.completed || p.bestQuizPct != null || p.bestCourseFinalPct != null || (p.attempts || 0) > 0;
    if (!started || !p.userId || !p.courseId) continue;
    if (certSet.has(`${p.userId}__${p.courseId}`)) continue; // already completed
    if (!byUser.has(p.userId)) byUser.set(p.userId, new Set());
    byUser.get(p.userId).add(p.courseId);
  }
  let learnerSent = 0;
  for (const [userId, courseIds] of byUser) {
    if (emailed.has(userId)) continue; // already got the creator nudge
    const titles = [];
    for (const cid of [...courseIds].slice(0, 6)) { const c = await getCourse(cid); if (c?.title) titles.push(c.title); }
    if (!titles.length) continue;
    const res = await sendCourseReminder(userId, { courses: titles });
    if (res.ok) learnerSent++;
    if (learnerSent + creatorSent >= limit) break;
  }
  return { ok: true, learnerSent, creatorSent, creatorsPending: byOwner.size, learnersPending: byUser.size };
}

// Operator/cron sweep: send the one-time re-engagement nudge to eligible users. Idempotent —
// each user is marked 'reengagedAt' once sent, so repeat runs won't re-email them.
export async function runReengagementSweep({ olderThanDays = 3, limit = 200 } = {}) {
  if (!emailConfigured()) return { ok: false, dormant: true, sent: 0 };
  const users = await usersForReengagement({ olderThanDays, limit });
  let sent = 0, skipped = 0;
  for (const u of users) {
    const res = await sendReengage(u.userId);
    if (res.ok) sent++; else skipped++;
  }
  return { ok: true, candidates: users.length, sent, skipped };
}
