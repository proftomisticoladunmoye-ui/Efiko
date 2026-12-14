// EFIKO — Creator Exam Prep (Phase 2). Lets a creator/org author their OWN exam-prep packs
// (beyond the built-in WAEC/JAMB/… catalogue). A pack is a titled bank of multiple-choice
// questions, built three ways — AI generation, manual entry, or Excel/CSV upload — priced by
// the creator, and published to the marketplace (when priced) + a public SEO page. Access to a
// priced pack is gated via the same purchase plumbing as courses (the listing's courseId = pack id).
import { z } from 'zod';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { randomBytes } from 'node:crypto';
import { kvGet, kvPut, kvAll, kvDel } from './kv.js';
import { getClient, isConfigured, AUTHOR_MODEL } from './ai/client.js';
import { createCourseListing } from './marketplace.js';

const COLL = 'exam_preps';
const CURRENCIES = ['NGN', 'USD', 'GHS', 'KES', 'ZAR', 'UGX', 'TZS', 'RWF', 'XOF', 'EGP', 'EUR', 'GBP'];
const money = (n) => Math.max(0, Math.round(Number(n) || 0));
const cur = (c) => (CURRENCIES.includes(c) ? c : 'NGN');
const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);

/** Normalise one question to {q, options[], answer(index), explain}. Drops invalid rows. */
function cleanQuestion(x) {
  const q = String(x.q || x.question || '').trim();
  const options = (x.options || []).map((o) => String(o ?? '').trim()).filter(Boolean);
  let answer = Number(x.answer);
  if (!Number.isInteger(answer) || answer < 0 || answer >= options.length) answer = 0;
  const explain = String(x.explain || x.explanation || '').trim();
  if (!q || options.length < 2) return null;
  return explain ? { q, options, answer, explain } : { q, options, answer };
}
const cleanAll = (arr) => (Array.isArray(arr) ? arr.map(cleanQuestion).filter(Boolean) : []);

export async function getPrep(id) { return kvGet(COLL, id); }
export async function listMyPreps(userId) {
  return (await kvAll(COLL)).filter((p) => p.ownerId === userId).sort((a, b) => b.updatedAt - a.updatedAt);
}
/** Every exam-prep pack incl. drafts (for the weekly digest sweep). */
export async function listAllPreps() {
  return kvAll(COLL);
}

export async function listPublishedPreps() {
  return (await kvAll(COLL)).filter((p) => p.published).sort((a, b) => (b.publishedAt || 0) - (a.publishedAt || 0));
}

export async function createOrUpdatePrep(user, body) {
  if (!user?.userId) throw new Error('sign in required');
  const title = String(body.title || '').trim();
  if (!title) throw new Error('An exam-prep title is required.');

  if (body.id) {
    const ex = await kvGet(COLL, body.id);
    if (!ex) throw new Error('exam prep not found');
    if (ex.ownerId !== user.userId) throw new Error('not your exam prep');
    const next = {
      ...ex, title,
      exam: String(body.exam ?? ex.exam ?? '').trim().slice(0, 80),
      subject: String(body.subject ?? ex.subject ?? '').trim().slice(0, 80),
      description: String(body.description ?? ex.description ?? '').trim().slice(0, 4000),
      difficulty: ['intro', 'core', 'stretch'].includes(body.difficulty) ? body.difficulty : ex.difficulty,
      price: body.price != null ? money(body.price) : ex.price,
      currency: body.currency ? cur(body.currency) : ex.currency,
      updatedAt: Date.now()
    };
    await kvPut(COLL, next.id, next);
    return next;
  }

  const id = `ep-${slug(user.name) || 'creator'}-${slug(title)}-${randomBytes(3).toString('hex')}`.replace(/-+/g, '-');
  const rec = {
    id,
    ownerId: user.userId,
    ownerType: user.accountType === 'organization' ? 'org' : 'creator',
    ownerName: user.name || (user.accountType === 'organization' ? 'Institution' : 'Creator'),
    title,
    exam: String(body.exam || '').trim().slice(0, 80),
    subject: String(body.subject || '').trim().slice(0, 80),
    description: String(body.description || '').trim().slice(0, 4000),
    difficulty: ['intro', 'core', 'stretch'].includes(body.difficulty) ? body.difficulty : 'core',
    questions: [],
    price: money(body.price),
    currency: cur(body.currency),
    published: false,
    listingId: null,
    createdAt: Date.now(),
    updatedAt: Date.now()
  };
  await kvPut(COLL, id, rec);
  return rec;
}

async function owned(user, id) {
  const p = await kvGet(COLL, id);
  if (!p) throw new Error('exam prep not found');
  if (p.ownerId !== user.userId) throw new Error('not your exam prep');
  return p;
}

/** Append questions (from manual entry or Excel/CSV upload). */
export async function addQuestions(user, id, questions) {
  const p = await owned(user, id);
  const clean = cleanAll(questions);
  if (!clean.length) throw new Error('No valid questions found. Each needs a question, 2+ options and a correct answer.');
  const next = { ...p, questions: [...(p.questions || []), ...clean], updatedAt: Date.now() };
  await kvPut(COLL, id, next);
  return next;
}

/** Replace the whole question bank (edit / clear). */
export async function setQuestions(user, id, questions) {
  const p = await owned(user, id);
  const next = { ...p, questions: cleanAll(questions), updatedAt: Date.now() };
  await kvPut(COLL, id, next);
  return next;
}

const McqSchema = z.object({ q: z.string(), options: z.array(z.string()), answer: z.number().int(), explain: z.string() });
const GenSchema = z.object({ questions: z.array(McqSchema) });

/** AI-generate exam-style questions for this pack and APPEND them to the bank. */
export async function generateQuestions(user, id, { count = 10, difficulty } = {}) {
  if (!isConfigured()) throw new Error('AI is not configured on this server.');
  const p = await owned(user, id);
  const n = Math.max(3, Math.min(30, Math.round(Number(count) || 10)));
  const level = ['intro', 'core', 'stretch'].includes(difficulty) ? difficulty : (p.difficulty || 'core');
  const scope = [p.exam && `Exam: ${p.exam}`, p.subject && `Subject: ${p.subject}`, `Title: ${p.title}`, p.description && `Notes: ${p.description}`].filter(Boolean).join('\n');

  const system = `You are Efiko, an expert examiner for African students. Write realistic, exam-style multiple-choice questions. Difficulty: ${level}. Be accurate and academically rigorous; use plain English and African examples where natural. Every question needs exactly 4 options, a correct 0-based "answer" index, and a short "explain" (one or two sentences) of why the answer is correct.`;
  const prompt = `${scope}\n\nWrite EXACTLY ${n} multiple-choice questions for this exam-prep pack.`;

  const client = getClient();
  const res = await client.beta.messages.parse({
    model: AUTHOR_MODEL,
    max_tokens: 6000,
    system,
    messages: [{ role: 'user', content: prompt }],
    output_format: betaZodOutputFormat(GenSchema)
  });
  let data = res.parsed;
  if (!data) { const t = res.content?.find((b) => b.type === 'text'); if (t?.text) { try { data = GenSchema.parse(JSON.parse(t.text)); } catch { /* ignore */ } } }
  const clean = cleanAll(data?.questions);
  if (!clean.length) throw new Error('Could not generate questions — try again.');
  const next = { ...p, questions: [...(p.questions || []), ...clean], updatedAt: Date.now() };
  await kvPut(COLL, id, next);
  return next;
}

export async function publishPrep(user, id) {
  const p = await owned(user, id);
  if (!(p.questions || []).length) throw new Error('Add at least one question before publishing.');
  let listingId = p.listingId;
  if (p.price > 0) {
    const listing = await createCourseListing(user, {
      listingId: p.listingId, courseId: p.id,
      title: p.title, description: p.description || `${p.exam || 'Exam'} prep — ${(p.questions || []).length} practice questions.`,
      price: p.price, currency: p.currency
    });
    listingId = listing.id;
  }
  const next = { ...p, published: true, publishedAt: Date.now(), listingId, updatedAt: Date.now() };
  await kvPut(COLL, id, next);
  return next;
}

export async function deletePrep(user, id) {
  const p = await kvGet(COLL, id);
  if (!p || p.ownerId !== user.userId) return false;
  await kvDel(COLL, id);
  return true;
}

// ---- Excel/CSV template ----------------------------------------------------------------
// A plain CSV that opens directly in Excel / Google Sheets. Columns:
// question, optionA, optionB, optionC, optionD, correct (A-D), explanation
export const CSV_TEMPLATE = [
  'question,optionA,optionB,optionC,optionD,correct,explanation',
  '"What is 2 + 2?","3","4","5","22","B","2 + 2 = 4."',
  '"The capital of Kenya is?","Lagos","Nairobi","Accra","Cairo","B","Nairobi is Kenya\'s capital."'
].join('\r\n') + '\r\n';

// Minimal RFC-4180-ish CSV parser (handles quoted fields, commas and quotes inside quotes).
function parseCsv(text) {
  const rows = [];
  let row = [], field = '', inQuotes = false;
  const s = String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inQuotes) {
      if (ch === '"') { if (s[i + 1] === '"') { field += '"'; i++; } else inQuotes = false; }
      else field += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else field += ch;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((c) => String(c).trim() !== ''));
}

/** Parse uploaded CSV text into clean questions. Accepts a header row (question,optionA…,correct,…)
 * with `correct` as a letter (A–D) or a 1-based number. */
export function parseQuestionCsv(text) {
  const rows = parseCsv(text);
  if (!rows.length) return [];
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const hasHeader = header.includes('question') || header.includes('correct');
  const idx = (name) => header.indexOf(name);
  const body = hasHeader ? rows.slice(1) : rows;
  const col = {
    q: hasHeader ? idx('question') : 0,
    opts: hasHeader ? ['optiona', 'optionb', 'optionc', 'optiond', 'optione'].map(idx).filter((i) => i >= 0) : [1, 2, 3, 4],
    correct: hasHeader ? (idx('correct') >= 0 ? idx('correct') : idx('answer')) : 5,
    explain: hasHeader ? (idx('explanation') >= 0 ? idx('explanation') : idx('explain')) : 6
  };
  const out = [];
  for (const r of body) {
    const q = String(r[col.q] ?? '').trim();
    const options = col.opts.map((i) => String(r[i] ?? '').trim()).filter(Boolean);
    let ans = String(r[col.correct] ?? '').trim();
    let answer;
    if (/^[a-zA-Z]$/.test(ans)) answer = ans.toUpperCase().charCodeAt(0) - 65;
    else answer = (parseInt(ans, 10) || 1) - 1;
    const explain = col.explain >= 0 ? String(r[col.explain] ?? '').trim() : '';
    const cq = cleanQuestion({ q, options, answer, explain });
    if (cq) out.push(cq);
  }
  return out;
}
