// EFIKO — Creator Course definitions (Phase 1: course builder + pricing).
// The read-only Course aggregation (courses.js) groups every lesson that shares a
// (university, course) key into one course. This module adds the *editable* layer a creator
// owns on top of that: ordered lessons, a COURSE-LEVEL final test (separate from each
// lesson's own final test), a price, and a published flag. Lessons themselves are still the
// existing capsule / ALWE lessons, published under this course's (university, course) key so
// the aggregation picks them up automatically.
import { z } from 'zod';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { kvGet, kvPut, kvAll, kvDel } from './kv.js';
import { getClient, isConfigured, AUTHOR_MODEL } from './ai/client.js';
import { courseIdOf, getCourse } from './courses.js';
import { createCourseListing } from './marketplace.js';
import { generateCapsule } from './ai/lessonGenerator.js';
import { addPublished } from './published.js';

const COLL = 'creator_courses';
const CURRENCIES = ['NGN', 'USD', 'GHS', 'KES', 'ZAR', 'UGX', 'TZS', 'RWF', 'XOF', 'EGP', 'EUR', 'GBP'];
const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);

function money(n) { return Math.max(0, Math.round(Number(n) || 0)); }
function cur(c) { return CURRENCIES.includes(c) ? c : 'NGN'; }

/** The (university, course) key a creator course uses. A creator with no university is filed
 * under a stable handle derived from their account id, so their courses never collide. */
function keyFor(user, { university, course, title }) {
  const uni = String(university || '').trim() || `creator-${String(user.userId || '').slice(0, 8)}`;
  const crs = String(course || '').trim() || slug(title) || 'course';
  return { university: uni, course: crs, courseId: courseIdOf(uni, crs) };
}

export async function getCourseDef(courseId) {
  return kvGet(COLL, courseId);
}

export async function listMyCourses(userId) {
  return (await kvAll(COLL)).filter((c) => c.ownerId === userId).sort((a, b) => b.updatedAt - a.updatedAt);
}

/** Published creator courses (for storefronts / discovery in later phases). */
/** Every creator course incl. drafts (for the weekly digest sweep). */
export async function listAllCourses() {
  return kvAll(COLL);
}

export async function listPublishedCourses() {
  return (await kvAll(COLL)).filter((c) => c.published).sort((a, b) => (b.publishedAt || 0) - (a.publishedAt || 0));
}

export async function createOrUpdateCourse(user, body) {
  if (!user?.userId) throw new Error('sign in required');
  const title = String(body.title || '').trim();
  if (!title) throw new Error('A course title is required.');

  // Editing an existing course?
  if (body.courseId) {
    const existing = await kvGet(COLL, body.courseId);
    if (!existing) throw new Error('course not found');
    if (existing.ownerId !== user.userId) throw new Error('not your course');
    const next = {
      ...existing,
      title,
      description: String(body.description ?? existing.description ?? '').trim().slice(0, 4000),
      cover: body.cover ?? existing.cover ?? null,
      price: body.price != null ? money(body.price) : existing.price,
      currency: body.currency ? cur(body.currency) : existing.currency,
      lessonIds: Array.isArray(body.lessonIds) ? body.lessonIds : existing.lessonIds,
      updatedAt: Date.now()
    };
    await kvPut(COLL, next.courseId, next);
    return next;
  }

  // New course.
  const { university, course, courseId } = keyFor(user, body);
  const rec = {
    courseId,
    ownerId: user.userId,
    ownerType: user.accountType === 'organization' ? 'org' : 'creator',
    ownerName: user.name || (user.accountType === 'organization' ? 'Institution' : 'Creator'),
    university, course,
    title,
    description: String(body.description || '').trim().slice(0, 4000),
    cover: body.cover || null,
    price: money(body.price),
    currency: cur(body.currency),
    lessonIds: Array.isArray(body.lessonIds) ? body.lessonIds : [],
    finalTest: [],
    published: false,
    listingId: null,
    createdAt: Date.now(),
    updatedAt: Date.now()
  };
  await kvPut(COLL, courseId, rec);
  return rec;
}

/** Add a lesson to a course. The SERVER authors the lesson from a topic (the client never sends
 * lesson content), so this is a safe path that does not reopen the catalog content-injection hole:
 * the lesson is AI-generated, owned by the creator, and filed under this course's (university, course)
 * so the Course aggregation picks it up. */
export async function addGeneratedLesson(user, courseId, topic) {
  const def = await kvGet(COLL, courseId);
  if (!def) throw new Error('course not found');
  if (def.ownerId !== user.userId) throw new Error('not your course');
  const t = String(topic || '').trim();
  if (!t) throw new Error('A lesson topic is required.');
  const capsule = await generateCapsule({ university: def.university, course: def.course, topic: t });
  if (!capsule) throw new Error('Could not generate that lesson — try a clearer topic.');
  capsule.meta = { ...capsule.meta, ownerId: user.userId, ownerName: def.ownerName };
  const rec = await addPublished(capsule);
  const lessonIds = [...(def.lessonIds || []), { kind: 'capsule', id: rec.capsuleId, title: rec.meta?.topic || t }];
  await kvPut(COLL, courseId, { ...def, lessonIds, updatedAt: Date.now() });
  return { capsuleId: rec.capsuleId, topic: rec.meta?.topic || t };
}

const McqSchema = z.object({ q: z.string(), options: z.array(z.string()), answer: z.number().int() });
const FinalTestSchema = z.object({ questions: z.array(McqSchema) });

/** Generate a COURSE-LEVEL final test spanning all the lessons in the course. */
export async function generateCourseFinalTest(courseId, { count = 8, difficulty = 'core' } = {}) {
  if (!isConfigured()) throw new Error('AI is not configured on this server.');
  const def = await kvGet(COLL, courseId);
  if (!def) throw new Error('course not found');
  const course = await getCourse(courseId);
  const lessonList = (course?.lessons || []).map((l, i) => `${i + 1}. ${l.title}`).join('\n') || def.title;
  const n = Math.max(3, Math.min(20, Math.round(Number(count) || 8)));
  const level = ['intro', 'core', 'stretch'].includes(difficulty) ? difficulty : 'core';

  const system = `You are Efiko, an expert university examiner for African students. Write a COURSE-LEVEL FINAL TEST that assesses the whole course, not any single lesson. It must be answerable only by someone who studied the full course. Difficulty: ${level}. Be accurate and academically rigorous. Use plain, African-friendly English and real African examples where natural.`;
  const prompt = `Course: "${def.title}"\n${def.description ? `About: ${def.description}\n` : ''}Lessons in this course:\n${lessonList}\n\nWrite EXACTLY ${n} multiple-choice questions covering the course as a whole. Each has EXACTLY 4 options and "answer" = the 0-based index of the correct option.`;

  const client = getClient();
  const res = await client.beta.messages.parse({
    model: AUTHOR_MODEL,
    max_tokens: 4000,
    system,
    messages: [{ role: 'user', content: prompt }],
    output_format: betaZodOutputFormat(FinalTestSchema)
  });
  let data = res.parsed;
  if (!data) {
    const t = res.content?.find((b) => b.type === 'text');
    if (t?.text) { try { data = FinalTestSchema.parse(JSON.parse(t.text)); } catch { /* ignore */ } }
  }
  if (!data?.questions?.length) throw new Error('Could not generate the final test — try again.');

  const next = { ...def, finalTest: data.questions, finalTestMeta: { count: data.questions.length, difficulty: level }, updatedAt: Date.now() };
  await kvPut(COLL, courseId, next);
  return next;
}

/** Replace the course final test with questions supplied by the creator (manual / Excel upload). */
export async function setCourseFinalTest(user, courseId, questions) {
  const def = await kvGet(COLL, courseId);
  if (!def) throw new Error('course not found');
  if (def.ownerId !== user.userId) throw new Error('not your course');
  const clean = (Array.isArray(questions) ? questions : [])
    .map((q) => ({ q: String(q.q || '').trim(), options: (q.options || []).map((o) => String(o || '').trim()).filter(Boolean), answer: Number(q.answer) || 0 }))
    .filter((q) => q.q && q.options.length >= 2 && q.answer < q.options.length);
  if (!clean.length) throw new Error('No valid questions. Each needs a question, 2+ options and a correct answer.');
  const next = { ...def, finalTest: clean, finalTestMeta: { count: clean.length, source: 'manual' }, updatedAt: Date.now() };
  await kvPut(COLL, courseId, next);
  return next;
}

export async function publishCourse(user, courseId) {
  const def = await kvGet(COLL, courseId);
  if (!def) throw new Error('course not found');
  if (def.ownerId !== user.userId) throw new Error('not your course');
  const course = await getCourse(courseId);
  if (!course || !(course.lessons || []).length) throw new Error('Add at least one lesson before publishing.');

  let listingId = def.listingId;
  // A priced course gets a marketplace listing linked to this courseId so a purchase grants access.
  if (def.price > 0) {
    const listing = await createCourseListing(user, {
      listingId: def.listingId,
      courseId,
      title: def.title,
      description: def.description,
      price: def.price,
      currency: def.currency,
      cover: def.cover
    });
    listingId = listing.id;
  }
  const next = { ...def, published: true, publishedAt: Date.now(), listingId, updatedAt: Date.now() };
  await kvPut(COLL, courseId, next);
  return next;
}

export async function deleteCourse(user, courseId) {
  const def = await kvGet(COLL, courseId);
  if (!def || def.ownerId !== user.userId) return false;
  await kvDel(COLL, courseId);
  return true;
}
