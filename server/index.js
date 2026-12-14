// Efiko Gateway (Stage 1 §3.2) — the single front door.
// Endpoints:
//   GET  /webhook  — WhatsApp Cloud API verification handshake
//   POST /webhook  — inbound WhatsApp messages → core → reply via transport
//   POST /sim      — local simulator: { from, text } → rendered reply (no Meta needed)
//   GET  /health   — liveness + whether live WhatsApp creds are configured
import { createServer } from 'node:http';
import { loadEnv } from './env.js';
loadEnv();
import { createSession, handle } from './core/engine.js';
import { renderResult } from './channels/whatsapp/render.js';
import { sendMessages, isLive } from './channels/whatsapp/transport.js';
import { generateCapsule, generateFromImage, isConfigured as aiConfigured } from './core/ai/lessonGenerator.js';
import { generateTeachingSequence } from './core/ai/teachingBoard.js';
import { evaluateTeachBack as evaluateWhiteboardTeachBack } from './core/ai/teachBack.js';
import { getClient, FAST_MODEL } from './core/ai/client.js';
import { generateLesson, isConfigured as alweAuthorConfigured } from './core/alwe/sceneGenerator.js';
import { addAlweLesson, getAlweLesson, listAlweLessons } from './core/alwe/lessons.js';
import { createUser, authenticate, getUser, publicUser, countUsers, findByRefCode, ensureRefCode, setReferredBy, updateProfile, setEmailOptOut } from './core/users.js';
import { sendWelcome, sendCompletion, runReengagementSweep, runWeeklyDigestSweep, applyUnsubscribe, emailConfigured } from './core/followups.js';
import { listCourses, getCourse, courseIdOf } from './core/courses.js';
import { getCourseDef, listMyCourses, createOrUpdateCourse, addGeneratedLesson, generateCourseFinalTest, setCourseFinalTest, publishCourse, deleteCourse } from './core/creatorCourses.js';
import { accountCan } from './core/rbac.js';
import { getPrep, listMyPreps, listPublishedPreps, createOrUpdatePrep, addQuestions as addPrepQuestions, setQuestions as setPrepQuestions, generateQuestions as generatePrepQuestions, publishPrep, deletePrep, parseQuestionCsv, CSV_TEMPLATE } from './core/examPreps.js';
import { recordProgress, progressForUsers, getProgress, listProgress } from './core/progress.js';
import { issueCertificate, listCertificates, verifyBySerial, countCertificates } from './core/certificates.js';
import { getBranding as getCreatorBranding, setLogo as setCreatorLogo, certBrandFor, getBrandingPrice, setBrandingPrice } from './core/branding.js';
import { getStorefront, listStorefronts, moreByOwner } from './core/storefront.js';
import { getFeatured, getFeaturedIds, setFeaturedIds, listFeaturable } from './core/featured.js';
import { getSupport, setSupport } from './core/support.js';
import { createDiscussion, listDiscussions, getDiscussion, addMessage, touchDiscussion, recentMessages, addResource } from './core/thinkspace.js';
import { getCredits, spend, costOf } from './core/credits.js';
import { getWallet, ledger as creditLedger, refund as refundCredits, getCosts, saveCosts, credit as grantCredits } from './core/wallet.js';
import { addTask, listTasks, toggleTask, deleteTask } from './core/planner.js';
import { generateCourse, evaluateTeachBack } from './core/originals/generator.js';
import { saveOriginal, getOriginal, listOriginals, setStatus, updateOriginal, deleteOriginal } from './core/originals/store.js';
import { listPathways, nextInPathway } from './core/originals/pathways.js';
import { createOpportunity, listOpportunities, listOpportunitiesByOrg, deleteOpportunity, listSaved, toggleSaved } from './core/careers.js';
import { refreshAggregated, listAggregated, refreshIfStale, lastRun } from './core/careers/aggregator.js';
import { oppSkills, suggestCoursesForOpportunity, userSkills, rankBySkills, resetCourseIndex } from './core/careers/skills.js';
import { createGroup, getGroup, listGroups, isMember, joinGroup, leaveGroup, listMembers, myGroups, addPost, listPosts, deletePost } from './core/community.js';
import { createListing, listListings, listListingsByOrg, getListing, deleteListing, listPurchases, purchase, purchaseVerified, gatedListingMap, purchasedCourseIds, hasCourseAccess, createCreatorListing, listCreatorListings, deleteCreatorListing, getCreatorEarnings, getInstructorEarnings, requestPayout, listWithdrawals, listPendingWithdrawals, transitionWithdrawal, getPlatformFinance, platformFeePct, getFeePct, saveFeePct, getHoldDays, saveHoldDays, listPayoutRequests, markPayoutPaid, reconcilePayout, savePayoutDetails, getPayoutDetails, getPayoutDetailsRaw, hasPayoutDetails, startV4Checkout, confirmV4Checkout, reconcileCharge, bachsCheckoutReady, startBachsCheckout, verifyBachsPurchase, handleBachsMarketWebhook } from './core/marketplace.js';
import { v4Configured, v4Env, v4EncryptionKey } from './core/paymentsV4.js';
const v4CardReady = () => v4Configured() && !!v4EncryptionKey();
import { paymentsProvider, paymentsLive, paymentsPublicKey, listBanks, resolveAccount, initiateTransfer, verifyWebhook } from './core/payments.js';
import { payoutsLive, listPayoutBanks, sendPayout, payoutsProvider } from './core/payouts.js';
import { createProgramme, listProgrammes, getProgramme, getProgrammeResolved } from './core/programmes.js';
import { enrol, listEnrolments, courseIdForCode, rosterForCohort, cohortsForUser } from './core/enrolments.js';
import { createCohort, getCohort, getCohortByCode, listCohortsByOrg } from './core/cohorts.js';
import { registerCapsule } from './core/content.js';
import { getVoiceAudio, attachVoice, isConfigured as voiceConfigured } from './core/voice/voiceTutor.js';
import { synthesize as ttsSynthesize } from './core/voice/tts.js';
import { createHash, randomUUID } from 'node:crypto';
import { fetchMediaBase64 } from './channels/whatsapp/transport.js';
import { renderSms } from './channels/sms/render.js';
import { sendSms, smsLive } from './channels/sms/transport.js';
import { addPublished, getPublished, listPublished } from './core/published.js';
import { dbConfigured } from './core/kv.js';
import { getStats as gamifyStats, award as gamifyAward } from './core/gamification.js';
import { verifyToken, verifyPassword, signToken } from './core/auth.js';
import { createInstitution, findByEmail, getOrg, updateBranding, getBranding, publicOrg, seedFromEnv } from './core/institutions.js';
import { createOperator, findByEmail as findOperatorByEmail, getOperator, countOperators, publicOperator, seedFromEnv as seedOperatorFromEnv } from './core/operators.js';
import { createAnnouncement, listAnnouncements, setAnnouncementActive, deleteAnnouncement, activeAnnouncementsFor } from './core/announcements.js';
import { getPublicPlans } from './core/plans.js';
import { getSubscriptionView, cancelSubscription, setAutoRenew } from './core/subscriptions.js';
import { getBundles } from './core/bundles.js';
import { billingProvider, billingConfigured, startSubscriptionCheckout, startBundleCheckout, startCertBrandingCheckout, verifyAndFulfill, handleWebhook } from './core/billing.js';
import { verifyWebhook as verifyBachsWebhook } from './core/payments/bachs.js';
import { ensureEnrolCode as instEnsureCode, setSeatLimit as instSetSeatLimit, listMembers as instListMembers, removeMember as instRemoveMember, joinByCode as instJoinByCode, bulkEnrol as instBulkEnrol, claimInviteOnSignup as instClaimInvite, analytics as institutionAnalytics } from './core/institutionSeats.js';

const PORT = process.env.PORT || 4100;
const VERIFY_TOKEN = process.env.WHATSAPP_VERIFY_TOKEN || 'Efiko-verify';
const PUBLIC_BASE_URL = process.env.PUBLIC_BASE_URL || '';
const ADMIN_MASTER_KEY = process.env.ADMIN_MASTER_KEY || ''; // gate for creating institution accounts

// EFIKO operator (platform staff) — gates EFIKO-owned actions (Originals authoring/review,
// payout approval, aggregation). Satisfied by EITHER a signed operator bearer token
// (role:'operator', the normal path) OR the master key header (bootstrap / scripts). Kept
// synchronous: the token is HMAC-signed by us, so a valid signature is proof enough to gate.
function isOperator(req) {
  if (ADMIN_MASTER_KEY && req.headers['x-admin-key'] === ADMIN_MASTER_KEY) return true;
  const h = req.headers['authorization'] || '';
  const p = verifyToken(h.startsWith('Bearer ') ? h.slice(7) : '');
  return p?.role === 'operator' && !!p.operatorId;
}

// Resolve the full operator record behind a bearer token (for /operator/me).
async function authedOperator(req) {
  const h = req.headers['authorization'] || '';
  const p = verifyToken(h.startsWith('Bearer ') ? h.slice(7) : '');
  return p?.role === 'operator' && p.operatorId ? getOperator(p.operatorId) : null;
}

// Resolve the institution behind a Bearer token (Phase B auth).
async function authedOrg(req) {
  const h = req.headers['authorization'] || '';
  const p = verifyToken(h.startsWith('Bearer ') ? h.slice(7) : '');
  return p?.orgId ? getOrg(p.orgId) : null;
}

// Resolve the user (student/lecturer) behind a Bearer token (V1.5 identity).
// User tokens carry {userId}; institution tokens carry {orgId} — they don't collide.
async function authedUser(req) {
  const h = req.headers['authorization'] || '';
  const p = verifyToken(h.startsWith('Bearer ') ? h.slice(7) : '');
  return p?.userId ? getUser(p.userId) : null;
}

// Annotate a course with marketplace access state. Non-gated courses pass through unchanged;
// gated ones get { gated, owned, listingId, price, currency } so the client can lock/unlock.
function marketMeta(course, gatedMap, ownedSet) {
  const L = gatedMap.get(course.courseId);
  if (!L) return course;
  return { ...course, gated: true, owned: ownedSet.has(course.courseId), listingId: L.id, price: L.price, currency: L.currency };
}

// In-memory sessions (per phone number). Persistence comes in a later stage.
const sessions = new Map();
// ALWE narration cache (text hash → synthesized audio) to dedupe within a session.
const alweTtsCache = new Map();
const sessionFor = (id) => {
  if (!sessions.has(id)) sessions.set(id, createSession(id));
  return sessions.get(id);
};

// Public base used for voice-note URLs (WhatsApp needs a reachable URL; for the PWA
// the browser hits the gateway directly). Falls back to the request host.
const selfBase = (req) => PUBLIC_BASE_URL || `http://${req.headers.host}`;

// Cost guardrail (free period): per-client/day caps so a single user (or abuser) can't
// run up the API bill. Two buckets: "gen" for expensive fresh generations, "assist" for
// the cheaper voice/coach/teach-back calls (generous, but still bounded). Cached/published
// /catalog content is unaffected — only live API calls count.
const DAILY_GEN_LIMIT = Number(process.env.DAILY_GEN_LIMIT || 25);
const DAILY_ASSIST_LIMIT = Number(process.env.DAILY_ASSIST_LIMIT || 300);
const CERT_PASS_MARK = Number(process.env.CERT_PASS_MARK || 70); // % best-quiz to earn a certificate
const rateCounts = new Map(); // "bucket|ip|date" -> count

function clientIp(req) {
  return String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'anon').split(',')[0].trim();
}
function rateLimited(req, bucket, limit) {
  const today = new Date().toISOString().slice(0, 10);
  if (rateCounts.size > 8000) {
    for (const k of rateCounts.keys()) if (!k.endsWith(today)) rateCounts.delete(k);
  }
  const key = `${bucket}|${clientIp(req)}|${today}`;
  const n = (rateCounts.get(key) || 0) + 1;
  rateCounts.set(key, n);
  return n > limit;
}
function genQuotaExceeded(req) { return rateLimited(req, 'gen', DAILY_GEN_LIMIT); }

// AI Credits (Phase 3). Signed-in users spend from their monthly Efiko Credits wallet; anonymous
// visitors fall back to the per-IP rate limiter. Returns { ok, status?, error?, userId?, key? } —
// the idempotency key lets an endpoint refund the charge if the AI op fails before delivering.
// 'gen' (whiteboard/full lesson) and 'assist' (ask/chat/teach-back) map to configurable costs.
async function chargeAI(req, kind) {
  const operation = kind === 'gen' ? 'generation' : 'assist';
  const cost = await costOf(operation);
  const user = await authedUser(req);
  if (user) {
    const key = `ai_${randomUUID()}`;
    const r = await spend(user.userId, cost, { operation, idempotencyKey: key });
    if (r.ok) return { ok: true, userId: user.userId, key, cost };
    return { ok: false, status: 402, error: "You've used your Efiko Credits for now — they refresh with your plan. Downloaded lessons still work offline." };
  }
  const limit = kind === 'gen' ? DAILY_GEN_LIMIT : DAILY_ASSIST_LIMIT;
  if (rateLimited(req, kind, limit)) return { ok: false, status: 429, error: 'Daily AI limit reached. Sign in for your own daily credits, or try again tomorrow.' };
  return { ok: true };
}

// Snap & Learn over WhatsApp: download the photo, read it with Claude vision.
async function handleSnap(from, image, caption) {
  if (!aiConfigured()) return { kind: 'text', text: 'Snap & Learn isn’t available right now.' };
  try {
    const media = await fetchMediaBase64(image.id);
    if (!media) {
      return { kind: 'text', text: '📸 I received your photo. Snap & Learn activates once WhatsApp is connected live.' };
    }
    const capsule = await generateFromImage({ imageBase64: media.base64, mediaType: media.mime, hint: caption });
    if (!capsule) return { kind: 'text', text: 'I couldn’t read that photo clearly. Try a sharper, well-lit picture.' };
    registerCapsule(capsule);
    sessionFor(from).currentCapsuleId = capsule.capsuleId;
    return { kind: 'capsule', capsule, generated: true };
  } catch {
    return { kind: 'text', text: 'Sorry — I had trouble reading that photo. Please try again.' };
  }
}

const json = (res, code, obj) => {
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(obj));
};

// Cap request bodies so a huge payload can't exhaust memory. 4 MB comfortably fits the
// largest valid lesson package (<3 MB) and logo data-URL uploads; bigger is rejected.
const MAX_BODY_BYTES = Number(process.env.MAX_BODY_BYTES || 4 * 1024 * 1024);
function readBody(req) {
  return new Promise((resolve) => {
    let data = '';
    let size = 0;
    let aborted = false;
    req.on('data', (c) => {
      if (aborted) return;
      size += c.length;
      if (size > MAX_BODY_BYTES) { aborted = true; req.destroy(); return; }
      data += c;
    });
    req.on('end', () => {
      if (aborted) return resolve({});
      try { resolve(data ? JSON.parse(data) : {}); } catch { resolve({}); }
    });
    req.on('error', () => resolve({}));
  });
}

// Raw request body as a string — needed to verify webhook signatures (which are computed over
// the exact bytes, so we must NOT JSON-parse first).
function readRawBody(req) {
  return new Promise((resolve) => {
    let data = ''; let size = 0; let aborted = false;
    req.on('data', (c) => { if (aborted) return; size += c.length; if (size > MAX_BODY_BYTES) { aborted = true; req.destroy(); return; } data += c; });
    req.on('end', () => resolve(aborted ? '' : data));
    req.on('error', () => resolve(''));
  });
}

// SMS providers post either JSON or form-urlencoded. Parse whichever we get and
// normalise the sender + text fields across Africa's Talking / Twilio shapes.
function readSmsInbound(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => { data += c; });
    req.on('end', () => {
      let obj = {};
      try { obj = data ? JSON.parse(data) : {}; }
      catch { obj = Object.fromEntries(new URLSearchParams(data)); }
      const from = obj.from || obj.From || obj.msisdn || obj.sender;
      const text = obj.text || obj.Body || obj.message || obj.content || '';
      resolve({ from, text });
    });
  });
}

// Parse the WhatsApp Cloud API inbound shape into simple { from, text } messages.
function extractInbound(body) {
  const out = [];
  for (const entry of body?.entry || []) {
    for (const change of entry.changes || []) {
      for (const msg of change.value?.messages || []) {
        if (msg.type === 'image' && msg.image?.id) {
          out.push({ from: msg.from, image: { id: msg.image.id, mime: msg.image.mime_type }, caption: msg.image.caption });
        } else {
          const text = msg.text?.body || msg.button?.text || msg.interactive?.list_reply?.title || '';
          out.push({ from: msg.from, text });
        }
      }
    }
  }
  return out;
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  // CORS — the PWA (a different origin/port) calls /lessons/generate from the browser.
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-admin-key');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }

  // Friendly landing so the bare URL doesn't look broken (it's an API, not a site).
  if (req.method === 'GET' && url.pathname === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(
      '<!doctype html><meta charset="utf-8"><title>Efiko Gateway</title>' +
      '<body style="font-family:system-ui;background:#0b1120;color:#e2e8f0;text-align:center;padding:60px">' +
      '<h1 style="color:#14b8a6">Efiko Gateway</h1>' +
      '<p>The Efiko learning gateway is running. ✓</p>' +
      '<p style="color:#94a3b8">This is the API server (WhatsApp, SMS, AI). It has no public page.</p>' +
      '<p><a style="color:#14b8a6" href="/health">/health</a></p></body>'
    );
  }

  if (url.pathname === '/health') {
    return json(res, 200, { ok: true, live: isLive(), ai: aiConfigured(), voice: voiceConfigured(), sms: smsLive(), db: dbConfigured(), durableAccounts: dbConfigured() });
  }
  // Public headline stats (safe aggregates) — for the "join N learners" social-proof counter.
  if (req.method === 'GET' && url.pathname === '/stats/public') {
    return json(res, 200, { learners: await countUsers(), certificates: await countCertificates(), courses: (await listOriginals({ status: 'published' })).length });
  }

  // SMS Learning Assistant (Stage 10) — inbound SMS → core → reply via SMS transport.
  if (req.method === 'POST' && url.pathname === '/sms/webhook') {
    const { from, text } = await readSmsInbound(req);
    if (!from) return json(res, 400, { error: 'missing sender' });
    const result = await handle(sessionFor(from), text);
    const messages = renderSms(result);
    await sendSms(from, messages);
    return json(res, 200, { received: 1, sent: messages.length });
  }

  // Lecturer Studio (Stage 12): publish a lesson to the catalog for students.
  if (req.method === 'POST' && url.pathname === '/studio/publish') {
    const org = await authedOrg(req);
    if (!org) return json(res, 401, { error: 'Sign in as your institution (Institution Admin) to publish.' });
    const { capsule } = await readBody(req);
    if (!capsule?.capsuleId || !capsule.meta?.topic) return json(res, 400, { error: 'a capsule with meta.topic is required' });
    const rec = await addPublished(capsule);
    registerCapsule(rec); // so /voice works for the published lesson
    return json(res, 200, { published: { capsuleId: rec.capsuleId, topic: rec.meta.topic } });
  }
  if (req.method === 'GET' && url.pathname === '/studio/published') {
    return json(res, 200, { capsules: await listPublished() });
  }
  if (req.method === 'GET' && url.pathname.startsWith('/studio/capsule/')) {
    const id = decodeURIComponent(url.pathname.slice('/studio/capsule/'.length).replace(/\.json$/i, ''));
    const capsule = await getPublished(id);
    if (!capsule) return json(res, 404, { error: 'not found' });
    { // access-gating: premium (paid-listing) courses require purchase
      const courseId = courseIdOf(capsule.meta?.university, capsule.meta?.course);
      const user = await authedUser(req);
      if (!(await hasCourseAccess(user?.userId, courseId))) return json(res, 402, { error: 'This is a premium course — buy it to unlock.', locked: true, courseId });
    }
    return json(res, 200, capsule);
  }

  // --- ThinkSpace (V2 R2): persistent AI discussions with memory ---
  if (req.method === 'POST' && url.pathname === '/thinkspace/discussions') {
    const user = await authedUser(req);
    if (!user) return json(res, 401, { error: 'Sign in to use ThinkSpace.' });
    const body = await readBody(req);
    return json(res, 200, { discussion: await createDiscussion(user.userId, body) });
  }
  if (req.method === 'GET' && url.pathname === '/thinkspace/discussions') {
    const user = await authedUser(req);
    if (!user) return json(res, 200, { discussions: [] });
    return json(res, 200, { discussions: await listDiscussions(user.userId) });
  }
  if (req.method === 'GET' && url.pathname.match(/^\/thinkspace\/discussions\/[^/]+$/)) {
    const user = await authedUser(req);
    if (!user) return json(res, 401, { error: 'unauthorized' });
    const id = decodeURIComponent(url.pathname.split('/')[3]);
    const d = await getDiscussion(user.userId, id);
    if (!d) return json(res, 404, { error: 'not found' });
    return json(res, 200, { discussion: d });
  }
  if (req.method === 'POST' && url.pathname.match(/^\/thinkspace\/discussions\/[^/]+\/ask$/)) {
    const user = await authedUser(req);
    if (!user) return json(res, 401, { error: 'Sign in to use ThinkSpace.' });
    if (!aiConfigured()) return json(res, 503, { error: 'AI not configured' });
    { const ch = await chargeAI(req, 'assist'); if (!ch.ok) return json(res, ch.status, { error: ch.error }); }
    const id = decodeURIComponent(url.pathname.split('/')[3]);
    const d = await getDiscussion(user.userId, id);
    if (!d) return json(res, 404, { error: 'not found' });
    const { text } = await readBody(req);
    if (!text || !String(text).trim()) return json(res, 400, { error: 'text is required' });
    await addMessage(id, 'user', String(text));
    try {
      const client = getClient();
      // History = memory. Trim any leading assistant turn so it starts with 'user'.
      let history = (await recentMessages(id, 12)).map((m) => ({ role: m.role === 'ai' ? 'assistant' : 'user', content: m.text }));
      while (history.length && history[0].role === 'assistant') history.shift();
      const ctx = d.context?.course ? ` The learner is studying ${d.context.course}${d.context.topic ? ` (${d.context.topic})` : ''}.` : '';
      const system = `You are Efiko, a warm, expert tutor for African university students.${ctx} Continue this discussion, remembering earlier context. Be clear and concise; use a concrete example where it helps. Write in plain, conversational prose — do NOT use Markdown headings (#), bold (**), or bullet symbols.`;
      const msg = await client.messages.create({ model: FAST_MODEL, max_tokens: 700, system, messages: history });
      const reply = (msg.content || []).filter((b) => b.type === 'text').map((b) => b.text).join(' ').trim();
      const aiMsg = await addMessage(id, 'ai', reply);
      let title = d.title;
      if (!title || title === 'New Discussion') { title = String(text).slice(0, 42) + (String(text).length > 42 ? '…' : ''); await touchDiscussion(id, { title }); }
      else { await touchDiscussion(id); }
      return json(res, 200, { message: aiMsg, title });
    } catch (e) {
      return json(res, 502, { error: 'AI failed', detail: e.message });
    }
  }

  // ThinkSpace AI Tools (R2c): generate a resource (summary/quiz/flashcards) from a discussion.
  if (req.method === 'POST' && url.pathname.match(/^\/thinkspace\/discussions\/[^/]+\/generate$/)) {
    const user = await authedUser(req);
    if (!user) return json(res, 401, { error: 'Sign in to use ThinkSpace.' });
    if (!aiConfigured()) return json(res, 503, { error: 'AI not configured' });
    const charge = await chargeAI(req, 'assist');
    if (!charge.ok) return json(res, charge.status, { error: charge.error });
    const id = decodeURIComponent(url.pathname.split('/')[3]);
    const d = await getDiscussion(user.userId, id);
    if (!d) return json(res, 404, { error: 'not found' });
    if (!d.messages.length) return json(res, 400, { error: 'Ask something first, then generate from the discussion.' });
    const { tool } = await readBody(req);
    const transcript = (await recentMessages(id, 20)).map((m) => `${m.role === 'ai' ? 'Efiko' : 'Student'}: ${m.text}`).join('\n');
    const prompts = {
      summary: 'Summarize the key points of this discussion as concise study notes (3-6 short bullet points). Plain text only.',
      flashcards: 'Create 4-6 study flashcards from this discussion. Return ONLY a JSON array like [{"front":"term or question","back":"answer"}]. No other text.',
      quiz: 'Create 3 multiple-choice questions from this discussion. Return ONLY a JSON array like [{"q":"...","options":["a","b","c","d"],"answer":0}]. No other text.'
    };
    if (!prompts[tool]) return json(res, 400, { error: 'unknown tool' });
    try {
      const client = getClient();
      const msg = await client.messages.create({ model: FAST_MODEL, max_tokens: 800, messages: [{ role: 'user', content: `${prompts[tool]}\n\nDiscussion so far:\n${transcript}` }] });
      const raw = (msg.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
      let data;
      if (tool === 'summary') data = { text: raw };
      else {
        const s = raw.indexOf('['); const e = raw.lastIndexOf(']');
        const items = s >= 0 && e >= 0 ? JSON.parse(raw.slice(s, e + 1)) : [];
        data = { items };
      }
      const resource = await addResource(id, tool, data);
      await touchDiscussion(id);
      return json(res, 200, { resource });
    } catch (e) {
      return json(res, 502, { error: 'generation failed', detail: e.message });
    }
  }

  // --- Study Planner (V2 R5): personal study tasks tied to the account ---
  if (req.method === 'GET' && url.pathname === '/planner/tasks') {
    const user = await authedUser(req);
    if (!user) return json(res, 200, { tasks: [] });
    return json(res, 200, { tasks: await listTasks(user.userId) });
  }
  if (req.method === 'POST' && url.pathname === '/planner/tasks') {
    const user = await authedUser(req);
    if (!user) return json(res, 401, { error: 'Sign in to use the Study Planner.' });
    const { title, courseId, dueAt } = await readBody(req);
    try {
      return json(res, 200, { task: await addTask(user.userId, { title, courseId, dueAt }) });
    } catch (e) {
      return json(res, 400, { error: e.message });
    }
  }
  if (req.method === 'POST' && url.pathname.match(/^\/planner\/tasks\/[^/]+\/toggle$/)) {
    const user = await authedUser(req);
    if (!user) return json(res, 401, { error: 'unauthorized' });
    const id = decodeURIComponent(url.pathname.split('/')[3]);
    const t = await toggleTask(user.userId, id);
    if (!t) return json(res, 404, { error: 'not found' });
    return json(res, 200, { task: t });
  }
  if (req.method === 'DELETE' && url.pathname.match(/^\/planner\/tasks\/[^/]+$/)) {
    const user = await authedUser(req);
    if (!user) return json(res, 401, { error: 'unauthorized' });
    const id = decodeURIComponent(url.pathname.split('/')[3]);
    const ok = await deleteTask(user.userId, id);
    return json(res, ok ? 200 : 404, { ok });
  }

  // --- Career (V2 R5): opportunities board + student bookmarks ---
  if (req.method === 'GET' && url.pathname === '/opportunities') {
    refreshIfStale(); // opportunistic background refresh (~3x/week) of aggregated opportunities
    const [posted, agg] = await Promise.all([listOpportunities(), listAggregated()]);
    const merged = [...posted, ...agg].sort((a, b) => (b.postedAt || b.createdAt || 0) - (a.postedAt || a.createdAt || 0));
    // enrich each with the skills it needs + EFIKO courses that build them (learn -> earn)
    const all = await Promise.all(merged.map(async (o) => ({ ...o, skills: oppSkills(o), suggestedCourses: await suggestCoursesForOpportunity(o) })));
    return json(res, 200, { opportunities: all, aggregatedCount: agg.length });
  }
  // Personalised: opportunities matched to the courses this learner has taken.
  if (req.method === 'GET' && url.pathname === '/career/for-me') {
    const user = await authedUser(req);
    if (!user) return json(res, 200, { opportunities: [] });
    const taken = (await listProgress(user.userId)).filter((p) => p.courseId?.startsWith('orig-')).map((p) => p.courseId);
    const skills = await userSkills(taken);
    const [posted, agg] = await Promise.all([listOpportunities(), listAggregated()]);
    const ranked = rankBySkills([...posted, ...agg], skills).slice(0, 8);
    const all = await Promise.all(ranked.map(async (o) => ({ ...o, skills: oppSkills(o), suggestedCourses: await suggestCoursesForOpportunity(o) })));
    return json(res, 200, { opportunities: all, basedOn: taken.length });
  }
  // Aggregate genuine opportunities from permitted job APIs (operator-triggered; also refreshes
  // on its own when stale). Sources: see server/core/careers/sources.js.
  if (req.method === 'POST' && url.pathname === '/career/aggregate') {
    if (!isOperator(req)) return json(res, 401, { error: 'operator key required' });
    const r = await refreshAggregated();
    return json(res, r ? 200 : 502, r || { error: 'aggregation failed (sources unreachable)' });
  }
  // Public cron tick — an external scheduler (e.g. cron-job.org, Mon/Wed/Fri) hits this to
  // enforce the ~3x/week refresh; it only fetches when actually due (stale), so it's cheap.
  if (req.method === 'GET' && url.pathname === '/career/aggregate/tick') {
    const before = await lastRun();
    refreshIfStale();
    return json(res, 200, { ok: true, due: !before || Date.now() - before.at > 56 * 3600000 });
  }
  if (req.method === 'GET' && url.pathname === '/career/aggregate/status') {
    return json(res, 200, { last: await lastRun(), count: (await listAggregated()).length });
  }
  if (req.method === 'GET' && url.pathname === '/opportunities/mine') {
    const org = await authedOrg(req);
    if (!org) return json(res, 401, { error: 'Sign in as your institution to manage opportunities.' });
    return json(res, 200, { opportunities: await listOpportunitiesByOrg(org.orgId) });
  }
  if (req.method === 'POST' && url.pathname === '/opportunities') {
    const org = await authedOrg(req);
    if (!org) return json(res, 401, { error: 'Sign in as your institution (Institution Admin) to post an opportunity.' });
    try {
      return json(res, 200, { opportunity: await createOpportunity(org.orgId, await readBody(req)) });
    } catch (e) {
      return json(res, 400, { error: e.message });
    }
  }
  if (req.method === 'DELETE' && url.pathname.match(/^\/opportunities\/[^/]+$/)) {
    const org = await authedOrg(req);
    if (!org) return json(res, 401, { error: 'unauthorized' });
    const id = decodeURIComponent(url.pathname.split('/')[2]);
    const ok = await deleteOpportunity(org.orgId, id);
    return json(res, ok ? 200 : 404, { ok });
  }
  if (req.method === 'GET' && url.pathname === '/career/saved') {
    const user = await authedUser(req);
    if (!user) return json(res, 200, { ids: [] });
    return json(res, 200, { ids: await listSaved(user.userId) });
  }
  if (req.method === 'POST' && url.pathname.match(/^\/opportunities\/[^/]+\/save$/)) {
    const user = await authedUser(req);
    if (!user) return json(res, 401, { error: 'Sign in to save opportunities.' });
    const id = decodeURIComponent(url.pathname.split('/')[2]);
    return json(res, 200, { ids: await toggleSaved(user.userId, id) });
  }

  // --- Community (V2 R5): study groups + member-only discussion ---
  if (req.method === 'GET' && url.pathname === '/community/groups') {
    return json(res, 200, { groups: await listGroups() });
  }
  if (req.method === 'GET' && url.pathname === '/community/mine') {
    const user = await authedUser(req);
    if (!user) return json(res, 200, { groups: [] });
    return json(res, 200, { groups: await myGroups(user.userId) });
  }
  if (req.method === 'POST' && url.pathname === '/community/groups') {
    const user = await authedUser(req);
    if (!user) return json(res, 401, { error: 'Sign in to create a study group.' });
    try {
      return json(res, 200, { group: await createGroup(user, await readBody(req)) });
    } catch (e) {
      return json(res, 400, { error: e.message });
    }
  }
  if (req.method === 'GET' && url.pathname.match(/^\/community\/groups\/[^/]+$/)) {
    const user = await authedUser(req);
    const id = decodeURIComponent(url.pathname.split('/')[3]);
    const group = await getGroup(id);
    if (!group) return json(res, 404, { error: 'not found' });
    const member = user ? await isMember(id, user.userId) : false;
    const members = await listMembers(id);
    const posts = member ? await listPosts(id) : [];
    return json(res, 200, { group: { ...group, memberCount: members.length }, member, members, posts });
  }
  if (req.method === 'POST' && url.pathname.match(/^\/community\/groups\/[^/]+\/join$/)) {
    const user = await authedUser(req);
    if (!user) return json(res, 401, { error: 'Sign in to join a study group.' });
    const id = decodeURIComponent(url.pathname.split('/')[3]);
    if (!(await getGroup(id))) return json(res, 404, { error: 'not found' });
    await joinGroup(id, user);
    return json(res, 200, { ok: true });
  }
  if (req.method === 'POST' && url.pathname.match(/^\/community\/groups\/[^/]+\/leave$/)) {
    const user = await authedUser(req);
    if (!user) return json(res, 401, { error: 'unauthorized' });
    const id = decodeURIComponent(url.pathname.split('/')[3]);
    await leaveGroup(id, user.userId);
    return json(res, 200, { ok: true });
  }
  if (req.method === 'POST' && url.pathname.match(/^\/community\/groups\/[^/]+\/posts$/)) {
    const user = await authedUser(req);
    if (!user) return json(res, 401, { error: 'Sign in to post.' });
    const id = decodeURIComponent(url.pathname.split('/')[3]);
    if (!(await isMember(id, user.userId))) return json(res, 403, { error: 'Join the group to post.' });
    const { text } = await readBody(req);
    try {
      return json(res, 200, { post: await addPost(id, user, text) });
    } catch (e) {
      return json(res, 400, { error: e.message });
    }
  }
  if (req.method === 'DELETE' && url.pathname.match(/^\/community\/groups\/[^/]+\/posts\/[^/]+$/)) {
    const user = await authedUser(req);
    if (!user) return json(res, 401, { error: 'unauthorized' });
    const parts = url.pathname.split('/');
    const groupId = decodeURIComponent(parts[3]);
    const postId = decodeURIComponent(parts[5]);
    const ok = await deletePost(groupId, user.userId, postId);
    return json(res, ok ? 200 : 403, { ok });
  }

  // --- Marketplace (V2 R5): paid listings + checkout (payments adapter) ---
  if (req.method === 'GET' && url.pathname === '/market/listings') {
    return json(res, 200, { listings: await listListings(), payments: { provider: bachsCheckoutReady() ? 'bachs' : paymentsProvider(), live: paymentsLive(), publicKey: paymentsPublicKey(), v4: v4Configured(), card: v4CardReady(), bachs: bachsCheckoutReady() } });
  }
  // Payment config for the client checkout (public key is safe to expose; secret never is).
  if (req.method === 'GET' && url.pathname === '/payments/config') {
    return json(res, 200, { provider: bachsCheckoutReady() ? 'bachs' : paymentsProvider(), live: paymentsLive(), publicKey: paymentsPublicKey(), v4: v4Configured(), v4Env: v4Configured() ? v4Env() : null, card: v4CardReady(), bachs: bachsCheckoutReady() });
  }
  // Card checkout: the browser encrypts card fields with this key (AES-256-GCM) so the raw card
  // never reaches our server. Only served to signed-in users when card checkout is configured.
  if (req.method === 'GET' && url.pathname === '/payments/card-key') {
    const user = await authedUser(req);
    if (!user) return json(res, 401, { error: 'unauthorized' });
    if (!v4CardReady()) return json(res, 503, { error: 'card checkout not available' });
    return json(res, 200, { key: v4EncryptionKey() });
  }
  // v4 checkout: start a mobile-money charge for a paid listing (buyer authorises on their phone).
  if (req.method === 'POST' && url.pathname.match(/^\/market\/listings\/[^/]+\/charge$/)) {
    const user = await authedUser(req);
    if (!user) return json(res, 401, { error: 'Sign in to buy.' });
    if (!v4Configured()) return json(res, 400, { error: 'Card/mobile-money checkout is not available right now.' });
    const id = decodeURIComponent(url.pathname.split('/')[3]);
    try {
      return json(res, 200, await startV4Checkout(user, id, await readBody(req)));
    } catch (e) { return json(res, 400, { error: e.message }); }
  }
  // bachs hosted checkout (primary): start a purchase → returns a checkout URL to redirect to.
  if (req.method === 'POST' && url.pathname === '/market/checkout/bachs') {
    const user = await authedUser(req);
    if (!user) return json(res, 401, { error: 'Sign in to buy.' });
    if (!bachsCheckoutReady()) return json(res, 400, { error: 'Checkout is not available right now.' });
    const { listingId } = await readBody(req);
    if (!listingId) return json(res, 400, { error: 'listingId required' });
    try {
      return json(res, 200, await startBachsCheckout(user, listingId, selfBase(req)));
    } catch (e) { return json(res, 400, { error: e.message }); }
  }
  // bachs redirect-return fallback: verify a reference server-side and fulfil if paid.
  if (req.method === 'GET' && url.pathname === '/market/verify') {
    const user = await authedUser(req);
    if (!user) return json(res, 401, { error: 'unauthorized' });
    const ref = url.searchParams.get('ref');
    if (!ref) return json(res, 400, { error: 'ref required' });
    return json(res, 200, await verifyBachsPurchase(user, ref));
  }
  // v4 checkout: poll a charge's status (records the purchase + grants access on 'succeeded').
  if (req.method === 'GET' && url.pathname.match(/^\/market\/charge\/[^/]+$/)) {
    const user = await authedUser(req);
    if (!user) return json(res, 401, { error: 'unauthorized' });
    const reference = decodeURIComponent(url.pathname.split('/')[3]);
    return json(res, 200, await confirmV4Checkout(user.userId, reference));
  }
  if (req.method === 'GET' && url.pathname === '/market/mine') {
    const org = await authedOrg(req);
    if (!org) return json(res, 401, { error: 'Sign in as your institution to manage listings.' });
    return json(res, 200, { listings: await listListingsByOrg(org.orgId) });
  }
  if (req.method === 'POST' && url.pathname === '/market/listings') {
    const org = await authedOrg(req);
    if (!org) return json(res, 401, { error: 'Sign in as your institution (Institution Admin) to sell a course.' });
    try {
      return json(res, 200, { listing: await createListing(org.orgId, await readBody(req)) });
    } catch (e) {
      return json(res, 400, { error: e.message });
    }
  }
  if (req.method === 'DELETE' && url.pathname.match(/^\/market\/listings\/[^/]+$/)) {
    const org = await authedOrg(req);
    if (!org) return json(res, 401, { error: 'unauthorized' });
    const id = decodeURIComponent(url.pathname.split('/')[3]);
    const ok = await deleteListing(org.orgId, id);
    return json(res, ok ? 200 : 404, { ok });
  }
  if (req.method === 'GET' && url.pathname === '/market/purchases') {
    const user = await authedUser(req);
    if (!user) return json(res, 200, { purchases: [] });
    return json(res, 200, { purchases: await listPurchases(user.userId) });
  }
  // --- Creator marketplace: individual creators sell, with a revenue split ---
  if (req.method === 'POST' && url.pathname === '/market/creator/listings') {
    const user = await authedUser(req);
    if (!user) return json(res, 401, { error: 'Sign in to sell on EFIKO.' });
    try {
      return json(res, 200, { listing: await createCreatorListing(user, await readBody(req)) });
    } catch (e) { return json(res, 400, { error: e.message }); }
  }
  if (req.method === 'GET' && url.pathname === '/market/creator/listings') {
    const user = await authedUser(req);
    if (!user) return json(res, 200, { listings: [] });
    return json(res, 200, { listings: await listCreatorListings(user.userId) });
  }
  // Instructor's own attributed earnings (read-only; scoped to this instructor — no org totals).
  if (req.method === 'GET' && url.pathname === '/instructor/earnings') {
    const user = await authedUser(req);
    if (!user) return json(res, 401, { error: 'unauthorized' });
    return json(res, 200, { earnings: await getInstructorEarnings(user.userId) });
  }
  if (req.method === 'DELETE' && url.pathname.match(/^\/market\/creator\/listings\/[^/]+$/)) {
    const user = await authedUser(req);
    if (!user) return json(res, 401, { error: 'unauthorized' });
    const id = decodeURIComponent(url.pathname.split('/')[4]);
    return json(res, (await deleteCreatorListing(user.userId, id)) ? 200 : 404, { ok: true });
  }
  if (req.method === 'GET' && url.pathname === '/market/creator/earnings') {
    const user = await authedUser(req);
    if (!user) return json(res, 200, { earnings: null });
    return json(res, 200, { earnings: await getCreatorEarnings(user.userId), feePct: await getFeePct() });
  }
  if (req.method === 'POST' && url.pathname === '/market/creator/payout') {
    const user = await authedUser(req);
    if (!user) return json(res, 401, { error: 'Sign in first.' });
    if (payoutsLive() && !(await hasPayoutDetails(user.userId))) {
      return json(res, 400, { error: 'Add your payout details first so we can send your earnings.' });
    }
    { const r = await requestPayout(user.userId); return json(res, r.error && !r.count ? 400 : 200, r); }
  }
  // Creator's own withdrawal history (statuses, methods, references).
  if (req.method === 'GET' && url.pathname === '/market/creator/withdrawals') {
    const user = await authedUser(req);
    if (!user) return json(res, 401, { error: 'unauthorized' });
    return json(res, 200, { withdrawals: await listWithdrawals(user.userId) });
  }
  // Creator payout details — where their earnings get sent (bank or mobile money).
  if (req.method === 'GET' && url.pathname === '/market/creator/payout-details') {
    const user = await authedUser(req);
    if (!user) return json(res, 200, { details: null });
    return json(res, 200, { details: await getPayoutDetails(user.userId), live: payoutsLive(), provider: payoutsProvider() });
  }
  if (req.method === 'POST' && url.pathname === '/market/creator/payout-details') {
    const user = await authedUser(req);
    if (!user) return json(res, 401, { error: 'Sign in first.' });
    const body = await readBody(req);
    // v3 bank accounts can be name-resolved before saving; v4 resolves the name at transfer time
    // and mobile-money names are user-provided — so only pre-resolve on the legacy v3 path.
    let extra = {};
    if (paymentsLive() && !payoutsProvider().endsWith('_v4') && body.method !== 'mobile_money' && body.bankCode && body.accountNumber) {
      const rv = await resolveAccount({ bankCode: body.bankCode, accountNumber: body.accountNumber });
      if (!rv.ok) return json(res, 400, { error: rv.detail || 'Could not verify that account. Check the bank and number.' });
      extra.accountName = rv.accountName || body.accountName || '';
    }
    try {
      return json(res, 200, { details: await savePayoutDetails(user.userId, { ...body, ...extra }) });
    } catch (e) { return json(res, 400, { error: e.message }); }
  }
  // Bank list for the payout-details picker (needs a signed-in user).
  if (req.method === 'GET' && url.pathname === '/payments/banks') {
    const user = await authedUser(req);
    if (!user) return json(res, 401, { error: 'unauthorized' });
    const r = await listPayoutBanks(url.searchParams.get('country') || 'NG');
    return json(res, r.ok ? 200 : 502, r.ok ? { banks: r.banks } : { error: r.detail });
  }
  // Flutterwave webhook — final transfer status (transfer.completed). Verified by shared hash;
  // reconciles the tagged payout earnings (paid on SUCCESSFUL, reverted to requested on FAILED).
  if (req.method === 'POST' && url.pathname === '/payments/webhook') {
    if (!verifyWebhook(req)) return json(res, 401, { error: 'invalid signature' });
    const body = await readBody(req);
    const ev = String(body?.event || '');
    const d = body?.data || {};
    if (ev.startsWith('transfer') && d.reference) {
      await reconcilePayout(d.reference, String(d.status).toUpperCase() === 'SUCCESSFUL').catch(() => {});
    } else if (ev.startsWith('charge') && d.reference) {
      // v4 buyer charge settled — record the purchase (polling is the primary confirmation path).
      await reconcileCharge(d.reference).catch(() => {});
    }
    return json(res, 200, { ok: true });
  }
  if (req.method === 'POST' && url.pathname.match(/^\/market\/listings\/[^/]+\/buy$/)) {
    const user = await authedUser(req);
    if (!user) return json(res, 401, { error: 'Sign in to buy.' });
    const id = decodeURIComponent(url.pathname.split('/')[3]);
    try {
      return json(res, 200, await purchase(user, id));
    } catch (e) {
      return json(res, 400, { error: e.message });
    }
  }
  // Live checkout completion: the browser paid via Flutterwave and returns the transaction id.
  if (req.method === 'POST' && url.pathname.match(/^\/market\/listings\/[^/]+\/verify$/)) {
    const user = await authedUser(req);
    if (!user) return json(res, 401, { error: 'Sign in to buy.' });
    const id = decodeURIComponent(url.pathname.split('/')[3]);
    const { transactionId } = await readBody(req);
    try {
      return json(res, 200, await purchaseVerified(user, id, transactionId));
    } catch (e) {
      return json(res, 400, { error: e.message });
    }
  }

  // --- EFIKO Originals: AI-generated, human-reviewed, EFIKO-owned courses ---
  // Authoring is operator-only (master key). Draft -> in_review -> published.
  if (req.method === 'POST' && url.pathname === '/originals/generate') {
    if (!isOperator(req)) return json(res, 401, { error: 'operator key required' });
    if (!aiConfigured()) return json(res, 503, { error: 'AI not configured (set ANTHROPIC_API_KEY)' });
    const { topic, audience, hours, level } = await readBody(req);
    if (!topic) return json(res, 400, { error: 'topic is required' });
    try {
      const course = await generateCourse({ topic, audience, hours, level });
      if (!course) return json(res, 502, { error: 'generation failed or returned nothing' });
      await saveOriginal(course); resetCourseIndex();
      return json(res, 200, { courseId: course.courseId, title: course.title, sessionCount: course.sessions.length, status: course.status });
    } catch (e) {
      return json(res, 502, { error: 'generation failed', detail: e.message });
    }
  }
  if (req.method === 'GET' && url.pathname === '/originals') { // public catalog: published only
    return json(res, 200, { courses: await listOriginals({ status: 'published' }) });
  }
  if (req.method === 'GET' && url.pathname === '/pathways') { // Learning Graph: ordered course journeys
    return json(res, 200, { pathways: await listPathways() });
  }
  // My progress across pathways (how many course certificates earned, and whether the
  // stackable pathway certificate is complete/claimed).
  if (req.method === 'GET' && url.pathname === '/pathways/progress') {
    const user = await authedUser(req);
    if (!user) return json(res, 200, { progress: [] });
    const certIds = new Set((await listCertificates(user.userId)).map((c) => c.courseId));
    const progress = (await listPathways()).map((p) => {
      const earned = p.courses.filter((c) => certIds.has(c.courseId)).length;
      return { id: p.id, title: p.title, earned, total: p.courses.length, complete: earned === p.courses.length, hasCert: certIds.has(`pathway-${p.id}`) };
    });
    return json(res, 200, { progress });
  }
  // Claim the stackable pathway certificate once every course in it is certified.
  if (req.method === 'POST' && url.pathname.match(/^\/pathways\/[^/]+\/certificate$/)) {
    const user = await authedUser(req);
    if (!user) return json(res, 401, { error: 'Sign in to claim your certificate.' });
    const id = decodeURIComponent(url.pathname.split('/')[2]);
    const p = (await listPathways()).find((x) => x.id === id);
    if (!p) return json(res, 404, { error: 'pathway not found' });
    const certIds = new Set((await listCertificates(user.userId)).map((c) => c.courseId));
    if (!p.courses.every((c) => certIds.has(c.courseId))) {
      return json(res, 403, { error: 'Earn a certificate for every course in this pathway first.' });
    }
    const cert = await issueCertificate({
      userId: user.userId, userName: user.name, courseId: `pathway-${p.id}`,
      courseTitle: `${p.title} Pathway`, score: null,
      competencies: p.courses.map((c) => c.title),
      hours: p.courses.reduce((s, c) => s + (c.estimatedHours || 0), 0),
      issuer: 'EFIKO', kind: 'pathway'
    });
    await gamifyAward(user.userId, 'certificate').catch(() => {});
    return json(res, 200, { certificate: cert });
  }
  if (req.method === 'GET' && url.pathname === '/admin/originals') { // operator: all statuses
    if (!isOperator(req)) return json(res, 401, { error: 'operator key required' });
    return json(res, 200, { courses: await listOriginals({ status: url.searchParams.get('status') || undefined }) });
  }
  if (req.method === 'POST' && url.pathname.match(/^\/originals\/[^/]+\/status$/)) {
    if (!isOperator(req)) return json(res, 401, { error: 'operator key required' });
    const id = decodeURIComponent(url.pathname.split('/')[2]);
    const { status } = await readBody(req);
    try {
      const c = await setStatus(id, status, 'operator'); resetCourseIndex();
      return c ? json(res, 200, { status: c.status }) : json(res, 404, { error: 'not found' });
    } catch (e) { return json(res, 400, { error: e.message }); }
  }
  // Teach Back: EFIKO evaluates the learner's explanation to confirm understanding before
  // they move on. Charged as an AI assist (anonymous learners fall back to the IP limiter).
  if (req.method === 'POST' && url.pathname.match(/^\/originals\/[^/]+\/teachback$/)) {
    if (!aiConfigured()) return json(res, 503, { error: 'AI not configured' });
    { const ch = await chargeAI(req, 'assist'); if (!ch.ok) return json(res, ch.status, { error: ch.error }); }
    const id = decodeURIComponent(url.pathname.split('/')[2]);
    const course = await getOriginal(id);
    if (!course || course.status !== 'published') return json(res, 404, { error: 'course not found' });
    const { fromSession = 0, toSession = 0, explanation } = await readBody(req);
    if (!explanation || !String(explanation).trim()) return json(res, 400, { error: 'explanation is required' });
    const sessions = (course.sessions || []).slice(Math.max(0, fromSession), toSession + 1);
    try {
      const result = await evaluateTeachBack({ courseTitle: course.title, sessions, explanation });
      if (!result) return json(res, 502, { error: 'evaluation failed' });
      if (result.understood) { const u = await authedUser(req); if (u) await gamifyAward(u.userId, 'teachback').catch(() => {}); }
      return json(res, 200, result);
    } catch (e) {
      return json(res, 502, { error: 'evaluation failed', detail: e.message });
    }
  }
  // Learner claims a certificate after passing an Original's final assessment.
  if (req.method === 'POST' && url.pathname.match(/^\/originals\/[^/]+\/certificate$/)) {
    const user = await authedUser(req);
    if (!user) return json(res, 401, { error: 'Sign in to claim your certificate.' });
    const id = decodeURIComponent(url.pathname.split('/')[2]);
    const course = await getOriginal(id);
    if (!course || course.status !== 'published') return json(res, 404, { error: 'course not found' });
    const passMark = course.finalAssessment?.passMark ?? CERT_PASS_MARK;
    const p = await getProgress(user.userId, id);
    if (!p || (p.bestQuizPct ?? -1) < passMark) {
      return json(res, 403, { error: `Pass the final assessment (${passMark}%) to earn this certificate.`, needed: passMark, have: p?.bestQuizPct ?? null });
    }
    const cert = await issueCertificate({ userId: user.userId, userName: user.name, courseId: id, courseTitle: course.title, score: p.bestQuizPct, competencies: course.competencies || [], hours: course.estimatedHours || null, issuer: 'EFIKO', kind: 'original' });
    await gamifyAward(user.userId, 'certificate').catch(() => {});
    // Completion follow-up email (fire-and-forget; dormant unless email is configured).
    sendCompletion(user.userId, { courseTitle: course.title }).catch(() => {});
    return json(res, 200, { certificate: cert });
  }
  if (req.method === 'GET' && url.pathname.match(/^\/originals\/[^/]+$/)) {
    const id = decodeURIComponent(url.pathname.split('/')[2]);
    const c = await getOriginal(id);
    if (!c) return json(res, 404, { error: 'not found' });
    if (c.status !== 'published' && !isOperator(req)) return json(res, 403, { error: 'not published' });
    // Premium (paid) courses: withhold the paid content (sessions/assessments) until the buyer
    // owns it — return a preview so they can see what they'd get, plus the buy state.
    if (c.premium && !isOperator(req)) {
      const user = await authedUser(req);
      const owned = user ? (await purchasedCourseIds(user.userId)).has(id) : false;
      if (!owned) {
        const { sessions, preAssessment, finalAssessment, ...preview } = c; // eslint-disable-line no-unused-vars
        return json(res, 200, { ...preview, locked: true, sessionCount: (sessions || []).length });
      }
    }
    return json(res, 200, { ...c, nextInPathway: await nextInPathway(id) });
  }
  if (req.method === 'POST' && url.pathname.match(/^\/originals\/[^/]+$/)) { // operator edits (review)
    if (!isOperator(req)) return json(res, 401, { error: 'operator key required' });
    const id = decodeURIComponent(url.pathname.split('/')[2]);
    const c = await updateOriginal(id, await readBody(req));
    return c ? json(res, 200, { ok: true }) : json(res, 404, { error: 'not found' });
  }
  if (req.method === 'DELETE' && url.pathname.match(/^\/originals\/[^/]+$/)) {
    if (!isOperator(req)) return json(res, 401, { error: 'operator key required' });
    const id = decodeURIComponent(url.pathname.split('/')[2]);
    await deleteOriginal(id);
    return json(res, 200, { ok: true });
  }

  // --- Courses (V1.5 F2): unified catalog over capsules + ALWE lessons ---
  // Annotate each course with marketplace access state (gated/owned + buy info).
  if (req.method === 'GET' && url.pathname === '/courses') {
    const [courses, gatedMap, user] = await Promise.all([listCourses(), gatedListingMap(), authedUser(req)]);
    const owned = await purchasedCourseIds(user?.userId);
    return json(res, 200, { courses: courses.map((c) => marketMeta(c, gatedMap, owned)) });
  }
  // Course Builder GET routes — MUST precede the `/courses/` catch-all below.
  if (req.method === 'GET' && url.pathname === '/courses/mine') {
    const user = await authedUser(req);
    if (!user) return json(res, 401, { error: 'unauthorized' });
    const defs = await listMyCourses(user.userId);
    const out = await Promise.all(defs.map(async (d) => {
      const c = await getCourse(d.courseId);
      return { ...d, lessonCount: c?.lessons?.length || 0, lessons: c?.lessons || [] };
    }));
    return json(res, 200, { courses: out });
  }
  if (req.method === 'GET' && url.pathname.match(/^\/courses\/builder\/[^/]+$/)) {
    const user = await authedUser(req);
    if (!user) return json(res, 401, { error: 'unauthorized' });
    const id = decodeURIComponent(url.pathname.split('/').pop());
    const def = await getCourseDef(id);
    if (!def || def.ownerId !== user.userId) return json(res, 404, { error: 'course not found' });
    const c = await getCourse(id);
    return json(res, 200, { course: { ...def, lessonCount: c?.lessons?.length || 0, lessons: c?.lessons || [] } });
  }
  // Learner fetches a course's final test (ships with answers — client-graded, like every
  // other assessment in the app today).
  if (req.method === 'GET' && url.pathname.match(/^\/courses\/[^/]+\/final-test$/)) {
    const id = decodeURIComponent(url.pathname.split('/')[2]);
    const def = await getCourseDef(id);
    if (!def?.finalTest?.length) return json(res, 404, { error: 'no final test' });
    return json(res, 200, { courseId: id, title: def.title, questions: def.finalTest, passMark: CERT_PASS_MARK });
  }
  if (req.method === 'GET' && url.pathname.startsWith('/courses/')) {
    const id = decodeURIComponent(url.pathname.slice('/courses/'.length));
    const course = await getCourse(id);
    if (!course) return json(res, 404, { error: 'course not found' });
    const [gatedMap, user] = await Promise.all([gatedListingMap(), authedUser(req)]);
    const owned = await purchasedCourseIds(user?.userId);
    return json(res, 200, marketMeta(course, gatedMap, owned));
  }

  // --- Programmes (V2): tracks that group courses ---
  if (req.method === 'POST' && url.pathname === '/programmes') {
    const org = await authedOrg(req);
    if (!org) return json(res, 401, { error: 'Sign in as your institution (Institution Admin) to create a programme.' });
    const { title, description, courseIds } = await readBody(req);
    try {
      const p = await createProgramme({ ownerOrgId: org.orgId, title, description, courseIds });
      return json(res, 200, { programmeId: p.programmeId });
    } catch (e) {
      return json(res, 400, { error: e.message });
    }
  }
  if (req.method === 'GET' && url.pathname === '/programmes') {
    return json(res, 200, { programmes: await listProgrammes() });
  }
  if (req.method === 'GET' && url.pathname.match(/^\/programmes\/[^/]+$/)) {
    const id = decodeURIComponent(url.pathname.slice('/programmes/'.length));
    const p = await getProgrammeResolved(id);
    if (!p) return json(res, 404, { error: 'programme not found' });
    return json(res, 200, p);
  }
  // Enrol in a programme → enrol in every course it contains.
  if (req.method === 'POST' && url.pathname.match(/^\/programmes\/[^/]+\/enrol$/)) {
    const user = await authedUser(req);
    if (!user) return json(res, 401, { error: 'Sign in to enrol.' });
    const id = decodeURIComponent(url.pathname.split('/')[2]);
    const p = await getProgramme(id);
    if (!p) return json(res, 404, { error: 'programme not found' });
    for (const cid of p.courseIds || []) if (await getCourse(cid)) await enrol(user.userId, cid);
    return json(res, 200, { courseIds: p.courseIds || [] });
  }

  // --- Enrolment (V1.5 F3): join a course by code, list my courses ---
  if (req.method === 'POST' && url.pathname === '/enrol') {
    const user = await authedUser(req);
    if (!user) return json(res, 401, { error: 'Sign in to enrol.' });
    const { code, courseId } = await readBody(req);
    let target = courseId;
    let cohortId = null;
    if (!target && code) {
      const cohort = await getCohortByCode(code); // a class code takes priority over a course code
      if (cohort) { target = cohort.courseId; cohortId = cohort.cohortId; }
      else target = await courseIdForCode(code);
    }
    if (!target || !(await getCourse(target))) return json(res, 404, { error: 'That class code is not valid.' });
    await enrol(user.userId, target, cohortId);
    return json(res, 200, { courseId: target, cohortId });
  }
  // --- Progress (V2): a signed-in student reports learning events ---
  if (req.method === 'POST' && url.pathname === '/progress') {
    const user = await authedUser(req);
    if (!user) return json(res, 200, { ok: false }); // visitors: no-op, not an error
    const body = await readBody(req);
    const courseId = body.courseId || courseIdOf(body.university, body.course);
    if (!courseId) return json(res, 400, { error: 'courseId (or university+course) required' });
    await recordProgress(user.userId, courseId, { event: body.event, score: body.score, total: body.total, cohortId: body.cohortId });
    // Gamification: award XP for real learning events (fire-and-forget).
    try {
      if (body.event === 'completed') await gamifyAward(user.userId, 'course_complete');
      else if (body.event === 'quiz' && body.total && (body.score / body.total) * 100 >= CERT_PASS_MARK) await gamifyAward(user.userId, 'quiz_pass');
      else if (body.event === 'opened') await gamifyAward(user.userId, 'session');
    } catch { /* never block progress on gamification */ }
    return json(res, 200, { ok: true });
  }
  // Offline Sync Engine (R8): apply a batch of queued learning activities that happened while
  // the learner was offline. Each activity is applied by type and its client id returned in
  // `applied`, so the client can clear exactly what the server accepted (anything omitted stays
  // queued and is retried). Progress records merge (best quiz score is kept), which is the
  // conflict policy for the same course touched from multiple devices — no learning is lost.
  if (req.method === 'POST' && url.pathname === '/sync') {
    const user = await authedUser(req);
    if (!user) return json(res, 401, { error: 'unauthorized' });
    const body = await readBody(req);
    const activities = Array.isArray(body.activities) ? body.activities : [];
    const applied = [];
    for (const a of activities) {
      try {
        if (a.type === 'progress') {
          const courseId = a.courseId || courseIdOf(a.university, a.course);
          if (courseId) {
            await recordProgress(user.userId, courseId, { event: a.event, score: a.score, total: a.total, cohortId: a.cohortId });
            try {
              if (a.event === 'completed') await gamifyAward(user.userId, 'course_complete');
              else if (a.event === 'quiz' && a.total && (a.score / a.total) * 100 >= CERT_PASS_MARK) await gamifyAward(user.userId, 'quiz_pass');
              else if (a.event === 'opened') await gamifyAward(user.userId, 'session');
            } catch { /* never block sync on gamification */ }
          }
        }
        if (a.type === 'teachback' && typeof a.score === 'number') {
          const courseId = a.courseId || courseIdOf(a.university, a.course);
          if (courseId) await recordProgress(user.userId, courseId, { event: 'teachback', score: a.score });
        }
        // Future activity types (notes, bookmarks, whiteboard work) slot in here.
        if (a.id !== undefined) applied.push(a.id);
      } catch { /* leave unapplied → the client retries on the next flush */ }
    }
    return json(res, 200, { serverTime: Date.now(), applied });
  }
  // Gamification stats for the current user (XP, level, streak, badges).
  if (req.method === 'GET' && url.pathname === '/gamify') {
    const user = await authedUser(req);
    if (!user) return json(res, 200, { stats: null });
    return json(res, 200, { stats: await gamifyStats(user.userId) });
  }
  // My own progress across courses (drives certificate eligibility in the UI).
  if (req.method === 'GET' && url.pathname === '/progress') {
    const user = await authedUser(req);
    if (!user) return json(res, 200, { progress: [] });
    return json(res, 200, { progress: await listProgress(user.userId) });
  }
  // --- Course Builder (Phase 1): a creator/lecturer builds a multi-lesson course, adds a
  // course-level final test, sets a price, and publishes it. Requires the 'teach' ability.
  // (The GET routes live above the `/courses/` catch-all so they aren't swallowed by it.) ---
  if (req.method === 'POST' && url.pathname === '/courses/builder') {
    const user = await authedUser(req);
    if (!user || !accountCan(user, 'teach')) return json(res, 403, { error: 'You need a teaching account to build courses.' });
    try { return json(res, 200, { course: await createOrUpdateCourse(user, await readBody(req)) }); }
    catch (e) { return json(res, 400, { error: e.message }); }
  }
  if (req.method === 'POST' && url.pathname === '/courses/builder/lesson') {
    const user = await authedUser(req);
    if (!user || !accountCan(user, 'teach')) return json(res, 403, { error: 'unauthorized' });
    const body = await readBody(req);
    try { return json(res, 200, { lesson: await addGeneratedLesson(user, body.courseId, body.topic) }); }
    catch (e) { return json(res, 400, { error: e.message }); }
  }
  if (req.method === 'POST' && url.pathname === '/courses/builder/final-test') {
    const user = await authedUser(req);
    if (!user || !accountCan(user, 'teach')) return json(res, 403, { error: 'unauthorized' });
    const body = await readBody(req);
    const def = await getCourseDef(body.courseId);
    if (!def || def.ownerId !== user.userId) return json(res, 404, { error: 'course not found' });
    try { return json(res, 200, { course: await generateCourseFinalTest(body.courseId, { count: body.count, difficulty: body.difficulty }) }); }
    catch (e) { return json(res, 400, { error: e.message }); }
  }
  if (req.method === 'POST' && url.pathname === '/courses/builder/final-test/manual') {
    const user = await authedUser(req);
    if (!user || !accountCan(user, 'teach')) return json(res, 403, { error: 'unauthorized' });
    const body = await readBody(req);
    try { return json(res, 200, { course: await setCourseFinalTest(user, body.courseId, body.questions) }); }
    catch (e) { return json(res, 400, { error: e.message }); }
  }
  if (req.method === 'POST' && url.pathname === '/courses/builder/publish') {
    const user = await authedUser(req);
    if (!user || !accountCan(user, 'teach')) return json(res, 403, { error: 'unauthorized' });
    const body = await readBody(req);
    try { return json(res, 200, { course: await publishCourse(user, body.courseId) }); }
    catch (e) { return json(res, 400, { error: e.message }); }
  }
  if (req.method === 'POST' && url.pathname === '/courses/builder/delete') {
    const user = await authedUser(req);
    if (!user) return json(res, 401, { error: 'unauthorized' });
    const body = await readBody(req);
    return json(res, 200, { ok: await deleteCourse(user, body.courseId) });
  }

  // --- Creator Exam Prep (Phase 2): a creator builds an exam-prep pack via AI, manual entry or
  // Excel/CSV upload, prices it, and publishes. Specific GETs precede the generic /exam-preps/:id. ---
  if (req.method === 'GET' && url.pathname === '/exam-preps/mine') {
    const user = await authedUser(req);
    if (!user) return json(res, 401, { error: 'unauthorized' });
    return json(res, 200, { preps: (await listMyPreps(user.userId)).map((p) => ({ ...p, questionCount: (p.questions || []).length })) });
  }
  if (req.method === 'GET' && url.pathname === '/exam-preps/published') {
    const preps = await listPublishedPreps();
    return json(res, 200, { preps: preps.map((p) => ({ id: p.id, title: p.title, exam: p.exam, subject: p.subject, description: p.description, ownerName: p.ownerName, ownerId: p.ownerId, price: p.price, currency: p.currency, questionCount: (p.questions || []).length })) });
  }
  if (req.method === 'GET' && url.pathname === '/exam-preps/template.csv') {
    res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="efiko-exam-prep-template.csv"' });
    return res.end(CSV_TEMPLATE);
  }
  if (req.method === 'GET' && url.pathname.match(/^\/exam-preps\/builder\/[^/]+$/)) {
    const user = await authedUser(req);
    if (!user) return json(res, 401, { error: 'unauthorized' });
    const id = decodeURIComponent(url.pathname.split('/').pop());
    const p = await getPrep(id);
    if (!p || p.ownerId !== user.userId) return json(res, 404, { error: 'exam prep not found' });
    return json(res, 200, { prep: p });
  }
  if (req.method === 'GET' && url.pathname.match(/^\/exam-preps\/[^/]+$/)) {
    const id = decodeURIComponent(url.pathname.split('/').pop());
    const p = await getPrep(id);
    if (!p || !p.published) return json(res, 404, { error: 'exam prep not found' });
    const user = await authedUser(req);
    const unlocked = !(p.price > 0) || (user && await hasCourseAccess(user.userId, p.id));
    const base = { id: p.id, title: p.title, exam: p.exam, subject: p.subject, description: p.description, ownerName: p.ownerName, ownerId: p.ownerId, price: p.price, currency: p.currency, questionCount: (p.questions || []).length, gated: p.price > 0, owned: !!unlocked };
    return json(res, 200, { prep: unlocked ? { ...base, questions: p.questions || [] } : base });
  }
  if (req.method === 'POST' && url.pathname === '/exam-preps/builder') {
    const user = await authedUser(req);
    if (!user || !accountCan(user, 'teach')) return json(res, 403, { error: 'You need a teaching account to build exam prep.' });
    try { return json(res, 200, { prep: await createOrUpdatePrep(user, await readBody(req)) }); }
    catch (e) { return json(res, 400, { error: e.message }); }
  }
  if (req.method === 'POST' && url.pathname === '/exam-preps/builder/generate') {
    const user = await authedUser(req);
    if (!user || !accountCan(user, 'teach')) return json(res, 403, { error: 'unauthorized' });
    const body = await readBody(req);
    try { return json(res, 200, { prep: await generatePrepQuestions(user, body.id, { count: body.count, difficulty: body.difficulty }) }); }
    catch (e) { return json(res, 400, { error: e.message }); }
  }
  if (req.method === 'POST' && url.pathname === '/exam-preps/builder/questions') {
    const user = await authedUser(req);
    if (!user || !accountCan(user, 'teach')) return json(res, 403, { error: 'unauthorized' });
    const body = await readBody(req);
    try {
      const prep = body.replace ? await setPrepQuestions(user, body.id, body.questions) : await addPrepQuestions(user, body.id, body.questions);
      return json(res, 200, { prep });
    } catch (e) { return json(res, 400, { error: e.message }); }
  }
  if (req.method === 'POST' && url.pathname === '/exam-preps/builder/upload') {
    const user = await authedUser(req);
    if (!user || !accountCan(user, 'teach')) return json(res, 403, { error: 'unauthorized' });
    const body = await readBody(req);
    try {
      const parsed = parseQuestionCsv(body.csv || '');
      if (!parsed.length) return json(res, 400, { error: 'No valid rows found. Use the template columns: question, optionA–D, correct (A–D), explanation.' });
      return json(res, 200, { prep: await addPrepQuestions(user, body.id, parsed), added: parsed.length });
    } catch (e) { return json(res, 400, { error: e.message }); }
  }
  if (req.method === 'POST' && url.pathname === '/exam-preps/builder/publish') {
    const user = await authedUser(req);
    if (!user || !accountCan(user, 'teach')) return json(res, 403, { error: 'unauthorized' });
    const body = await readBody(req);
    try { return json(res, 200, { prep: await publishPrep(user, body.id) }); }
    catch (e) { return json(res, 400, { error: e.message }); }
  }
  if (req.method === 'POST' && url.pathname === '/exam-preps/builder/delete') {
    const user = await authedUser(req);
    if (!user) return json(res, 401, { error: 'unauthorized' });
    const body = await readBody(req);
    return json(res, 200, { ok: await deletePrep(user, body.id) });
  }
  // --- Certificates (V2) ---
  if (req.method === 'POST' && url.pathname === '/certificates') {
    const user = await authedUser(req);
    if (!user) return json(res, 401, { error: 'Sign in to claim a certificate.' });
    const { courseId } = await readBody(req);
    const course = await getCourse(courseId);
    if (!course) return json(res, 404, { error: 'course not found' });
    const p = await getProgress(user.userId, courseId);
    // If this is a built course with a COURSE-LEVEL final test, that final is the gate; otherwise
    // fall back to the best lesson-quiz score (legacy capsule courses have no course final).
    const def = await getCourseDef(courseId);
    const hasCourseFinal = Array.isArray(def?.finalTest) && def.finalTest.length > 0;
    const have = hasCourseFinal ? (p?.bestCourseFinalPct ?? -1) : (p?.bestQuizPct ?? -1);
    if (have < CERT_PASS_MARK) {
      return json(res, 403, {
        error: hasCourseFinal
          ? `Pass the course final test (${CERT_PASS_MARK}%) to earn this certificate.`
          : `Score at least ${CERT_PASS_MARK}% on a quiz to earn this certificate.`,
        needed: CERT_PASS_MARK, have: have < 0 ? null : have
      });
    }
    // Co-branding: if this course's creator/org has paid to brand their certificates AND uploaded
    // a logo, stamp it on the certificate; otherwise it carries the Efiko logo alone.
    const brand = def?.ownerId ? await certBrandFor(def.ownerId) : null;
    const cert = await issueCertificate({
      userId: user.userId, userName: user.name, courseId, courseTitle: course.title, score: have,
      brandLogo: brand?.logo || null, brandName: brand?.brandName || null,
      issuer: brand?.brandName || 'EFIKO'
    });
    return json(res, 200, { certificate: cert });
  }
  if (req.method === 'GET' && url.pathname === '/certificates') {
    const user = await authedUser(req);
    if (!user) return json(res, 200, { certificates: [] });
    return json(res, 200, { certificates: await listCertificates(user.userId) });
  }
  // Public verification — no auth. Anyone with the serial can confirm authenticity.
  if (req.method === 'GET' && url.pathname.startsWith('/verify/')) {
    const serial = decodeURIComponent(url.pathname.slice('/verify/'.length));
    const cert = await verifyBySerial(serial);
    if (!cert) return json(res, 404, { valid: false });
    return json(res, 200, { valid: true, name: cert.userName, courseTitle: cert.courseTitle, score: cert.score, issuedAt: cert.issuedAt, serial: cert.serial, competencies: cert.competencies || null, hours: cert.hours ?? null, issuer: cert.issuer || 'EFIKO', brandLogo: cert.brandLogo || null, brandName: cert.brandName || null });
  }

  // --- Creator / organisation branding (logo + paid certificate co-branding) ---
  if (req.method === 'GET' && url.pathname === '/branding') {
    const user = await authedUser(req);
    if (!user || !accountCan(user, 'teach')) return json(res, 403, { error: 'You need a teaching account to manage branding.' });
    const b = await getCreatorBranding(user.userId);
    const price = await getBrandingPrice();
    return json(res, 200, {
      branding: { logo: b?.logo || null, brandName: b?.brandName || '', certBranding: !!b?.certBranding },
      price, paymentsConfigured: billingConfigured()
    });
  }
  if (req.method === 'POST' && url.pathname === '/branding/logo') {
    const user = await authedUser(req);
    if (!user || !accountCan(user, 'teach')) return json(res, 403, { error: 'unauthorized' });
    const body = await readBody(req);
    try { const rec = await setCreatorLogo(user, body); return json(res, 200, { branding: { logo: rec.logo || null, brandName: rec.brandName || '', certBranding: !!rec.certBranding } }); }
    catch (e) { return json(res, e.code || 400, { error: e.message }); }
  }
  if (req.method === 'POST' && url.pathname === '/branding/checkout') {
    const user = await authedUser(req);
    if (!user || !accountCan(user, 'teach')) return json(res, 403, { error: 'unauthorized' });
    try { const r = await startCertBrandingCheckout(user, selfBase(req)); return json(res, 200, r); }
    catch (e) { return json(res, e.code || 500, { error: e.message }); }
  }
  if (req.method === 'GET' && url.pathname === '/operator/branding-price') {
    if (!isOperator(req)) return json(res, 401, { error: 'operator credentials required' });
    return json(res, 200, { price: await getBrandingPrice() });
  }
  if (req.method === 'POST' && url.pathname === '/operator/branding-price') {
    if (!isOperator(req)) return json(res, 401, { error: 'operator credentials required' });
    const body = await readBody(req);
    return json(res, 200, { price: await setBrandingPrice(body) });
  }

  // --- Support contacts (public read; operator configures) ---
  if (req.method === 'GET' && url.pathname === '/support') {
    return json(res, 200, await getSupport());
  }
  if (req.method === 'GET' && url.pathname === '/operator/support') {
    if (!isOperator(req)) return json(res, 401, { error: 'operator credentials required' });
    return json(res, 200, await getSupport());
  }
  if (req.method === 'POST' && url.pathname === '/operator/support') {
    if (!isOperator(req)) return json(res, 401, { error: 'operator credentials required' });
    const body = await readBody(req);
    return json(res, 200, await setSupport(body));
  }

  // --- Featured content (public read; operator curates) ---
  if (req.method === 'GET' && url.pathname === '/featured') {
    return json(res, 200, { featured: await getFeatured() });
  }
  if (req.method === 'GET' && url.pathname === '/operator/featurable') {
    if (!isOperator(req)) return json(res, 401, { error: 'operator credentials required' });
    return json(res, 200, await listFeaturable());
  }
  if (req.method === 'GET' && url.pathname === '/operator/featured') {
    if (!isOperator(req)) return json(res, 401, { error: 'operator credentials required' });
    return json(res, 200, { items: await getFeaturedIds() });
  }
  if (req.method === 'POST' && url.pathname === '/operator/featured') {
    if (!isOperator(req)) return json(res, 401, { error: 'operator credentials required' });
    const body = await readBody(req);
    return json(res, 200, { items: await setFeaturedIds(body.items) });
  }

  // --- Creator / organisation storefronts (public, read-only) ---
  if (req.method === 'GET' && url.pathname === '/storefronts') {
    return json(res, 200, { storefronts: await listStorefronts() });
  }
  if (req.method === 'GET' && url.pathname.match(/^\/storefront\/[^/]+\/more$/)) {
    const ownerId = decodeURIComponent(url.pathname.split('/')[2]);
    const exclude = url.searchParams.get('exclude') || '';
    return json(res, 200, await moreByOwner(ownerId, exclude));
  }
  if (req.method === 'GET' && url.pathname.startsWith('/storefront/')) {
    const ownerId = decodeURIComponent(url.pathname.slice('/storefront/'.length));
    const sf = await getStorefront(ownerId);
    if (!sf) return json(res, 404, { error: 'storefront not found' });
    return json(res, 200, { storefront: sf });
  }

  // Lecturer: progress of everyone in a class.
  if (req.method === 'GET' && url.pathname.match(/^\/cohorts\/[^/]+\/progress$/)) {
    const org = await authedOrg(req);
    if (!org) return json(res, 401, { error: 'unauthorized' });
    const cohortId = decodeURIComponent(url.pathname.split('/')[2]);
    const cohort = await getCohort(cohortId);
    if (!cohort || cohort.ownerOrgId !== org.orgId) return json(res, 404, { error: 'class not found' });
    const roster = await rosterForCohort(cohortId);
    const prog = await progressForUsers(roster.map((r) => r.userId), cohort.courseId);
    const rows = await Promise.all(roster.map(async (r) => {
      const u = await getUser(r.userId);
      const p = prog.get(r.userId) || {};
      return { name: u?.name || 'Student', email: u?.email || '', started: !!p.started, completed: !!p.completed, bestQuizPct: p.bestQuizPct ?? null, lastActiveAt: p.lastActiveAt || null };
    }));
    return json(res, 200, { progress: rows });
  }

  // --- Cohorts / Classes (V2): lecturer creates a class, sees the roster ---
  if (req.method === 'POST' && url.pathname === '/cohorts') {
    const org = await authedOrg(req);
    if (!org) return json(res, 401, { error: 'Sign in as your institution (Institution Admin) to create a class.' });
    const { courseId, title } = await readBody(req);
    if (!courseId || !(await getCourse(courseId))) return json(res, 400, { error: 'a valid courseId is required' });
    const c = await createCohort({ ownerOrgId: org.orgId, courseId, title });
    return json(res, 200, { cohort: { cohortId: c.cohortId, code: c.code, courseId: c.courseId, title: c.title } });
  }
  if (req.method === 'GET' && url.pathname === '/cohorts') {
    const org = await authedOrg(req);
    if (!org) return json(res, 401, { error: 'unauthorized' });
    const cohorts = await listCohortsByOrg(org.orgId);
    const withCounts = await Promise.all(cohorts.map(async (c) => ({
      cohortId: c.cohortId, code: c.code, courseId: c.courseId, title: c.title,
      students: (await rosterForCohort(c.cohortId)).length
    })));
    return json(res, 200, { cohorts: withCounts });
  }
  if (req.method === 'GET' && url.pathname.match(/^\/cohorts\/[^/]+\/roster$/)) {
    const org = await authedOrg(req);
    if (!org) return json(res, 401, { error: 'unauthorized' });
    const cohortId = decodeURIComponent(url.pathname.split('/')[2]);
    const cohort = await getCohort(cohortId);
    if (!cohort || cohort.ownerOrgId !== org.orgId) return json(res, 404, { error: 'class not found' });
    const roster = await rosterForCohort(cohortId);
    const named = await Promise.all(roster.map(async (r) => {
      const u = await getUser(r.userId);
      return { name: u?.name || 'Student', email: u?.email || '', enrolledAt: r.enrolledAt };
    }));
    return json(res, 200, { roster: named });
  }
  if (req.method === 'GET' && url.pathname === '/enrolments') {
    const user = await authedUser(req);
    if (!user) return json(res, 200, { courseIds: [] }); // visitors have none
    return json(res, 200, { courseIds: await listEnrolments(user.userId) });
  }
  // Classes the signed-in student has joined (Home dashboard).
  if (req.method === 'GET' && url.pathname === '/my-classes') {
    const user = await authedUser(req);
    if (!user) return json(res, 200, { classes: [] });
    const ids = await cohortsForUser(user.userId);
    const rows = [];
    for (const id of ids) { const c = await getCohort(id); if (c) rows.push({ cohortId: c.cohortId, title: c.title, code: c.code, courseId: c.courseId }); }
    return json(res, 200, { classes: rows });
  }

  // --- User accounts (V1.5): student/lecturer signup + login ---
  if (req.method === 'POST' && url.pathname === '/auth/signup') {
    const { name, email, password, ref, segment } = await readBody(req);
    try {
      const u = await createUser({ name, email, password, segment });
      // Institution invite: if an institution bulk-enrolled this email, claim the seat now.
      await instClaimInvite(email, u.userId).catch(() => {});
      // Referral attribution: credit the referrer (XP) when their invitee signs up.
      if (ref) {
        const referrer = await findByRefCode(ref);
        if (referrer && await setReferredBy(u.userId, referrer.userId)) {
          await gamifyAward(referrer.userId, 'referral').catch(() => {});
        }
      }
      // Welcome follow-up email (fire-and-forget; dormant unless RESEND_API_KEY is set).
      sendWelcome(u.userId).catch(() => {});
      return json(res, 200, { token: signToken({ userId: u.userId, role: u.role }), user: publicUser(u) });
    } catch (e) {
      return json(res, 400, { error: e.message });
    }
  }
  if (req.method === 'POST' && url.pathname === '/auth/login') {
    const { email, password } = await readBody(req);
    const u = await authenticate(email || '', password || '');
    if (!u) return json(res, 401, { error: 'Invalid email or password' });
    return json(res, 200, { token: signToken({ userId: u.userId, role: u.role }), user: publicUser(u) });
  }
  if (req.method === 'GET' && url.pathname === '/auth/me') {
    const u = await authedUser(req);
    if (!u) return json(res, 401, { error: 'unauthorized' });
    return json(res, 200, { user: publicUser(u) });
  }
  // Update the signed-in learner's own profile (display name).
  if (req.method === 'POST' && url.pathname === '/auth/profile') {
    const u = await authedUser(req);
    if (!u) return json(res, 401, { error: 'unauthorized' });
    const { name } = await readBody(req);
    const updated = await updateProfile(u.userId, { name });
    if (!updated) return json(res, 404, { error: 'account not found' });
    return json(res, 200, { user: publicUser(updated) });
  }
  // Referral: the signed-in user's invite code + how many friends have joined via it.
  if (req.method === 'GET' && url.pathname === '/referral') {
    const u = await authedUser(req);
    if (!u) return json(res, 401, { error: 'unauthorized' });
    const code = await ensureRefCode(u.userId);
    const stats = await gamifyStats(u.userId);
    return json(res, 200, { code, count: stats.referrals || 0, xpPerReferral: 40 });
  }
  // Efiko Credits balance for the meter (Phase 3: monthly wallet).
  if (req.method === 'GET' && url.pathname === '/credits') {
    const u = await authedUser(req);
    if (!u) return json(res, 200, { credits: null }); // visitors: no per-user wallet
    const c = await getCredits(u.userId);
    return json(res, 200, { credits: { balance: c.balance, tier: c.tier, allocation: c.allocation, dailyGrant: c.allocation, buckets: c.buckets } });
  }
  // Full wallet + transaction ledger for the Credits page.
  if (req.method === 'GET' && url.pathname === '/credits/wallet') {
    const u = await authedUser(req);
    if (!u) return json(res, 401, { error: 'unauthorized' });
    const [wallet, costs, history] = await Promise.all([getWallet(u.userId), getCosts(), creditLedger(u.userId, 60)]);
    return json(res, 200, { wallet, costs, ledger: history });
  }
  // Operator: view / set the settlement holding period (days before a creator's share clears).
  if (req.method === 'GET' && url.pathname === '/operator/settlement') {
    if (!isOperator(req)) return json(res, 401, { error: 'operator credentials required' });
    return json(res, 200, { holdDays: await getHoldDays() });
  }
  if (req.method === 'POST' && url.pathname === '/operator/settlement') {
    if (!isOperator(req)) return json(res, 401, { error: 'operator credentials required' });
    const { holdDays } = await readBody(req);
    return json(res, 200, { holdDays: await saveHoldDays(holdDays) });
  }
  // Operator: view / set the marketplace revenue share (platform % — creator keeps the rest).
  if (req.method === 'GET' && url.pathname === '/operator/revenue-share') {
    if (!isOperator(req)) return json(res, 401, { error: 'operator credentials required' });
    const platformPct = await getFeePct();
    return json(res, 200, { platformPct, creatorPct: 100 - platformPct });
  }
  if (req.method === 'POST' && url.pathname === '/operator/revenue-share') {
    if (!isOperator(req)) return json(res, 401, { error: 'operator credentials required' });
    const { platformPct } = await readBody(req);
    const v = await saveFeePct(platformPct);
    return json(res, 200, { platformPct: v, creatorPct: 100 - v });
  }
  // Operator: view / update the configurable per-operation credit costs.
  if (req.method === 'GET' && url.pathname === '/operator/credit-costs') {
    if (!isOperator(req)) return json(res, 401, { error: 'operator credentials required' });
    return json(res, 200, { costs: await getCosts() });
  }
  if (req.method === 'POST' && url.pathname === '/operator/credit-costs') {
    if (!isOperator(req)) return json(res, 401, { error: 'operator credentials required' });
    const { costs } = await readBody(req);
    return json(res, 200, { costs: await saveCosts(costs || {}) });
  }
  // Operator: grant promotional / admin credits to a user (audited in the ledger).
  if (req.method === 'POST' && url.pathname === '/operator/grant-credits') {
    if (!isOperator(req)) return json(res, 401, { error: 'operator credentials required' });
    const { userId, amount, bucket = 'promotional' } = await readBody(req);
    if (!userId || !(Number(amount) > 0)) return json(res, 400, { error: 'userId and a positive amount are required' });
    return json(res, 200, { wallet: await grantCredits(userId, Number(amount), { bucket, source: bucket === 'promotional' ? 'promo' : 'admin', operation: 'grant' }) });
  }

  // --- Institution accounts + white-label branding (Phase B) ---
  // Onboard an institution (you create accounts — protected by the master key).
  if (req.method === 'POST' && url.pathname === '/admin/register') {
    if (!ADMIN_MASTER_KEY || req.headers['x-admin-key'] !== ADMIN_MASTER_KEY) return json(res, 401, { error: 'unauthorized' });
    const { orgId, institution, email, password, active } = await readBody(req);
    try {
      return json(res, 200, { org: await createInstitution({ orgId, institution, email, password, active }) });
    } catch (e) {
      return json(res, 400, { error: e.message });
    }
  }
  if (req.method === 'POST' && url.pathname === '/admin/login') {
    const { email, password } = await readBody(req);
    const rec = await findByEmail(email || '');
    if (!rec || !verifyPassword(password || '', rec.passwordHash)) return json(res, 401, { error: 'Invalid email or password' });
    return json(res, 200, { token: signToken({ orgId: rec.orgId }), org: publicOrg(rec) });
  }
  if (req.method === 'GET' && url.pathname === '/admin/me') {
    const org = await authedOrg(req);
    if (!org) return json(res, 401, { error: 'unauthorized' });
    return json(res, 200, { org: publicOrg(org) });
  }
  if (req.method === 'POST' && url.pathname === '/admin/branding') {
    const org = await authedOrg(req);
    if (!org) return json(res, 401, { error: 'unauthorized' });
    if (!org.active) return json(res, 403, { error: 'Customization is a paid feature. Contact Efiko to activate your institution.' });
    const branding = await updateBranding(org.orgId, await readBody(req));
    return json(res, 200, { branding });
  }

  // --- Institution seats, members & analytics (Phase 5) ---
  if (req.method === 'GET' && url.pathname === '/admin/seats') {
    const org = await authedOrg(req);
    if (!org) return json(res, 401, { error: 'unauthorized' });
    const code = await instEnsureCode(org.orgId);
    const members = await instListMembers(org.orgId);
    const named = await Promise.all(members.slice(0, 500).map(async (m) => { const u = await getUser(m.userId); return { userId: m.userId, name: u?.name || 'Student', email: u?.email || '', via: m.via, joinedAt: m.joinedAt }; }));
    return json(res, 200, { enrolCode: code, seatLimit: org.seatLimit || 0, seatsUsed: members.length, members: named });
  }
  if (req.method === 'POST' && url.pathname === '/admin/seats/limit') {
    const org = await authedOrg(req);
    if (!org) return json(res, 401, { error: 'unauthorized' });
    const { seatLimit } = await readBody(req);
    return json(res, 200, { seatLimit: await instSetSeatLimit(org.orgId, seatLimit) });
  }
  if (req.method === 'POST' && url.pathname === '/admin/members/bulk') {
    const org = await authedOrg(req);
    if (!org) return json(res, 401, { error: 'unauthorized' });
    const { emails } = await readBody(req);
    const list = Array.isArray(emails) ? emails : String(emails || '').split(/[\s,;]+/);
    return json(res, 200, await instBulkEnrol(org.orgId, list));
  }
  if (req.method === 'POST' && url.pathname === '/admin/members/remove') {
    const org = await authedOrg(req);
    if (!org) return json(res, 401, { error: 'unauthorized' });
    const { userId } = await readBody(req);
    return json(res, 200, await instRemoveMember(org.orgId, userId));
  }
  if (req.method === 'GET' && url.pathname === '/admin/analytics') {
    const org = await authedOrg(req);
    if (!org) return json(res, 401, { error: 'unauthorized' });
    return json(res, 200, { analytics: await institutionAnalytics(org.orgId) });
  }
  // Learner joins an institution with its code (consumes a seat).
  if (req.method === 'POST' && url.pathname === '/institution/join') {
    const u = await authedUser(req);
    if (!u) return json(res, 401, { error: 'Sign in to join your institution.' });
    const { code } = await readBody(req);
    try { return json(res, 200, await instJoinByCode(code, u.userId)); }
    catch (e) { return json(res, 400, { error: e.message }); }
  }

  // --- EFIKO platform operator (you) — real account login + owner dashboard ---
  // Create an operator. Gated by an existing operator OR the master key (bootstrap). The very
  // first operator is normally seeded from OPERATOR_EMAIL/OPERATOR_PASSWORD on startup.
  // Subscription plans for the public pricing page (Billing Phase 2). Prices come from the
  // server, never the client.
  if (req.method === 'GET' && url.pathname === '/plans') {
    return json(res, 200, { plans: await getPublicPlans() });
  }
  // The signed-in user's current subscription (+ plan details). Defaults to Free.
  if (req.method === 'GET' && url.pathname === '/subscription') {
    const u = await authedUser(req);
    if (!u) return json(res, 401, { error: 'unauthorized' });
    return json(res, 200, await getSubscriptionView(u.userId));
  }
  // No-payment actions a user can always take on their own subscription.
  if (req.method === 'POST' && url.pathname === '/subscription/cancel') {
    const u = await authedUser(req);
    if (!u) return json(res, 401, { error: 'unauthorized' });
    return json(res, 200, { subscription: await cancelSubscription(u.userId) });
  }
  if (req.method === 'POST' && url.pathname === '/subscription/auto-renew') {
    const u = await authedUser(req);
    if (!u) return json(res, 401, { error: 'unauthorized' });
    const { on } = await readBody(req);
    return json(res, 200, { subscription: await setAutoRenew(u.userId, on) });
  }

  // --- Billing checkout (Phase 4: bachs.io) ---
  if (req.method === 'GET' && url.pathname === '/billing/config') {
    return json(res, 200, { provider: billingProvider(), configured: billingConfigured() });
  }
  if (req.method === 'GET' && url.pathname === '/billing/bundles') {
    return json(res, 200, { bundles: await getBundles() });
  }
  if (req.method === 'POST' && url.pathname === '/billing/checkout') {
    const u = await authedUser(req);
    if (!u) return json(res, 401, { error: 'Sign in to subscribe.' });
    const { planId, billingCycle } = await readBody(req);
    try {
      const r = await startSubscriptionCheckout(u, planId, billingCycle, selfBase(req));
      return json(res, 200, r);
    } catch (e) { return json(res, e.code || 400, { error: e.message }); }
  }
  if (req.method === 'POST' && url.pathname === '/billing/checkout/credits') {
    const u = await authedUser(req);
    if (!u) return json(res, 401, { error: 'Sign in to buy credits.' });
    const { bundleId } = await readBody(req);
    try {
      const r = await startBundleCheckout(u, bundleId, selfBase(req));
      return json(res, 200, r);
    } catch (e) { return json(res, e.code || 400, { error: e.message }); }
  }
  if (req.method === 'GET' && url.pathname === '/billing/verify') {
    const u = await authedUser(req);
    if (!u) return json(res, 401, { error: 'unauthorized' });
    const ref = url.searchParams.get('ref');
    if (!ref) return json(res, 400, { error: 'ref required' });
    return json(res, 200, await verifyAndFulfill(ref));
  }
  // bachs webhook — verify the signature over the RAW body, then fulfil. Always 2xx on accept.
  if (req.method === 'POST' && url.pathname === '/billing/webhook') {
    const raw = await readRawBody(req);
    const event = verifyBachsWebhook(raw, req.headers);
    if (!event) return json(res, 400, { error: 'invalid signature' });
    // One webhook endpoint serves both billing and marketplace purchases; each handler ignores
    // events that aren't its kind, so calling both is safe and idempotent.
    try { await handleBachsMarketWebhook(event); } catch (e) { console.warn('[market] webhook handle failed:', e.message); }
    try { await handleWebhook(event); } catch (e) { console.warn('[billing] webhook handle failed:', e.message); }
    return json(res, 200, { received: true });
  }

  // --- Follow-up / lifecycle emails ---
  // Public one-click unsubscribe (token-verified; no login needed). Returns a simple HTML page.
  if (req.method === 'GET' && url.pathname === '/email/unsubscribe') {
    const uid = url.searchParams.get('u'); const tok = url.searchParams.get('t');
    const ok = await applyUnsubscribe(uid, tok);
    const msg = ok ? 'You have been unsubscribed from Efiko emails.' : 'This unsubscribe link is invalid or has expired.';
    res.writeHead(ok ? 200 : 400, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Efiko — Email preferences</title></head><body style="font-family:Inter,Arial,sans-serif;background:#f4f6f5;color:#111827;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0;"><div style="max-width:420px;text-align:center;background:#fff;border:1px solid #e5e7eb;border-radius:16px;padding:32px;"><div style="font-family:Poppins,Arial,sans-serif;font-weight:800;font-size:22px;color:#0E7A38;margin-bottom:12px;">Efiko</div><p style="font-size:15px;line-height:1.6;">${msg}</p><a href="https://efikolearn.online/" style="color:#0E7A38;font-weight:600;">Back to Efiko</a></div></body></html>`);
  }
  // Signed-in user sets their own email preference (opt in/out).
  if (req.method === 'POST' && url.pathname === '/me/email-prefs') {
    const u = await authedUser(req);
    if (!u) return json(res, 401, { error: 'unauthorized' });
    const { optOut } = await readBody(req);
    await setEmailOptOut(u.userId, !!optOut);
    return json(res, 200, { ok: true, optOut: !!optOut });
  }
  // Operator-triggered re-engagement sweep (one-time nudge per eligible user).
  if (req.method === 'POST' && url.pathname === '/operator/followups/run') {
    if (!isOperator(req)) return json(res, 401, { error: 'operator key required' });
    const body = await readBody(req).catch(() => ({}));
    return json(res, 200, await runReengagementSweep({ olderThanDays: Number(body?.olderThanDays) || 3, limit: Number(body?.limit) || 200 }));
  }
  if (req.method === 'POST' && url.pathname === '/operator/weekly-digest/run') {
    if (!isOperator(req)) return json(res, 401, { error: 'operator key required' });
    const body = await readBody(req).catch(() => ({}));
    return json(res, 200, await runWeeklyDigestSweep({ limit: Number(body?.limit) || 1000 }));
  }
  if (req.method === 'GET' && url.pathname === '/operator/email/status') {
    if (!isOperator(req)) return json(res, 401, { error: 'operator key required' });
    return json(res, 200, { configured: emailConfigured() });
  }

  // Announcements a learner sees in-app (audience-filtered by their account type). Public:
  // visitors see 'all'-audience items only.
  if (req.method === 'GET' && url.pathname === '/announcements') {
    const u = await authedUser(req);
    return json(res, 200, { announcements: await activeAnnouncementsFor(u?.accountType || null) });
  }
  // Operator: create / list / activate / delete announcements.
  if (req.method === 'POST' && url.pathname === '/operator/announcements') {
    if (!isOperator(req)) return json(res, 401, { error: 'operator credentials required' });
    try { return json(res, 200, { announcement: await createAnnouncement(await readBody(req)) }); }
    catch (e) { return json(res, 400, { error: e.message }); }
  }
  if (req.method === 'GET' && url.pathname === '/operator/announcements') {
    if (!isOperator(req)) return json(res, 401, { error: 'operator credentials required' });
    return json(res, 200, { announcements: await listAnnouncements() });
  }
  if (req.method === 'POST' && url.pathname === '/operator/announcements/toggle') {
    if (!isOperator(req)) return json(res, 401, { error: 'operator credentials required' });
    const { id, active } = await readBody(req);
    const a = await setAnnouncementActive(id, active);
    return a ? json(res, 200, { announcement: a }) : json(res, 404, { error: 'not found' });
  }
  if (req.method === 'POST' && url.pathname === '/operator/announcements/delete') {
    if (!isOperator(req)) return json(res, 401, { error: 'operator credentials required' });
    const { id } = await readBody(req);
    await deleteAnnouncement(id);
    return json(res, 200, { ok: true });
  }

  if (req.method === 'POST' && url.pathname === '/operator/register') {
    if (!isOperator(req)) return json(res, 401, { error: 'operator credentials required' });
    const { name, email, password } = await readBody(req);
    try {
      return json(res, 200, { operator: await createOperator({ name, email, password }) });
    } catch (e) { return json(res, 400, { error: e.message }); }
  }
  if (req.method === 'POST' && url.pathname === '/operator/login') {
    const { email, password } = await readBody(req);
    const rec = await findOperatorByEmail(email || '');
    if (!rec || !verifyPassword(password || '', rec.passwordHash)) return json(res, 401, { error: 'Invalid email or password' });
    return json(res, 200, { token: signToken({ operatorId: rec.operatorId, role: 'operator' }), operator: publicOperator(rec) });
  }
  if (req.method === 'GET' && url.pathname === '/operator/me') {
    const op = await authedOperator(req);
    if (!op) return json(res, 401, { error: 'unauthorized' });
    return json(res, 200, { operator: publicOperator(op) });
  }
  // Platform overview for the owner dashboard.
  if (req.method === 'GET' && url.pathname === '/operator/stats') {
    if (!isOperator(req)) return json(res, 401, { error: 'operator credentials required' });
    const originals = await listOriginals({});
    const byStatus = originals.reduce((m, c) => { m[c.status] = (m[c.status] || 0) + 1; return m; }, {});
    const payouts = await listPayoutRequests();
    return json(res, 200, {
      users: await countUsers(),
      certificates: await countCertificates(),
      originals: { total: originals.length, published: byStatus.published || 0, review: (byStatus.in_review || 0) + (byStatus.draft || 0) },
      opportunities: (await listOpportunities()).length,
      listings: (await listListings()).length,
      payoutsPending: payouts.length,
      durableAccounts: dbConfigured(),
      aggregation: await lastRun()
    });
  }
  // Pending creator payout requests, enriched with creator name/email + payout destination.
  if (req.method === 'GET' && url.pathname === '/operator/payouts') {
    if (!isOperator(req)) return json(res, 401, { error: 'operator credentials required' });
    const rows = await listPayoutRequests();
    const out = await Promise.all(rows.map(async (r) => {
      const u = await getUser(r.creatorId);
      const bank = await getPayoutDetails(r.creatorId);
      return { ...r, creatorName: u?.name || 'Unknown', creatorEmail: u?.email || '', bank };
    }));
    return json(res, 200, { payouts: out, live: payoutsLive() });
  }
  // Settle a creator payout. With { transfer: true } and live payments, send a real Flutterwave
  // transfer to the creator's saved bank account and tag the earnings for webhook reconciliation.
  // Otherwise just mark the earnings paid (manual/out-of-band disbursement).
  if (req.method === 'POST' && url.pathname === '/operator/payouts/mark-paid') {
    if (!isOperator(req)) return json(res, 401, { error: 'operator credentials required' });
    const { creatorId, currency, transfer } = await readBody(req);
    if (!creatorId) return json(res, 400, { error: 'creatorId is required' });
    const cur = currency || null;
    if (transfer) {
      if (!payoutsLive()) return json(res, 400, { error: 'Live payments are not configured — cannot send a transfer.' });
      const dest = await getPayoutDetailsRaw(creatorId);
      if (!dest) return json(res, 400, { error: 'This creator has not added payout details yet.' });
      // Total the amount owed for the chosen currency.
      const owed = (await listPayoutRequests()).find((p) => p.creatorId === creatorId && (!cur || p.currency === cur));
      if (!owed) return json(res, 400, { error: 'No pending payout for that creator/currency.' });
      const payoutRef = `efikopayout${creatorId}${Date.now()}`.replace(/[^a-zA-Z0-9]/g, '');
      const tr = await sendPayout(dest, { amount: owed.net, currency: owed.currency, reference: payoutRef, narration: 'EFIKO creator payout' });
      if (!tr.ok) return json(res, 502, { error: `Transfer failed: ${tr.detail}` });
      const result = await markPayoutPaid(creatorId, owed.currency, { payoutRef, transferId: tr.transferId, transferStatus: tr.status, method: payoutsProvider() });
      return json(res, 200, { ...result, transfer: { id: tr.transferId, status: tr.status, recipientName: tr.recipientName } });
    }
    return json(res, 200, await markPayoutPaid(creatorId, cur, { method: 'manual' }));
  }
  // Operator: advance a specific withdrawal request through the workflow (under_review / approved /
  // processing / rejected / failed / cancelled). 'paid' is handled via the transfer flow above.
  if (req.method === 'POST' && url.pathname === '/operator/withdrawals/transition') {
    if (!isOperator(req)) return json(res, 401, { error: 'operator credentials required' });
    const { id, status, note } = await readBody(req);
    const r = await transitionWithdrawal(id, status, note ? { note } : {});
    return json(res, r.ok ? 200 : 400, r);
  }
  if (req.method === 'GET' && url.pathname === '/operator/withdrawals') {
    if (!isOperator(req)) return json(res, 401, { error: 'operator credentials required' });
    return json(res, 200, { withdrawals: await listPendingWithdrawals() });
  }
  // Operator: platform finance overview (GMV, fees, settlement liability, withdrawal queue).
  if (req.method === 'GET' && url.pathname === '/operator/finance') {
    if (!isOperator(req)) return json(res, 401, { error: 'operator credentials required' });
    return json(res, 200, { finance: await getPlatformFinance(), pendingWithdrawals: await listPendingWithdrawals() });
  }

  // Public branding for the app's white-label theming.
  if (req.method === 'GET' && url.pathname.startsWith('/tenants/')) {
    const id = decodeURIComponent(url.pathname.slice('/tenants/'.length));
    const branding = await getBranding(id);
    if (!branding) return json(res, 404, { error: 'not found' });
    return json(res, 200, branding);
  }

  // SMS simulator — render the SMS reply for { from, text } (no gateway needed).
  if (req.method === 'POST' && url.pathname === '/sms-sim') {
    const { from = 'sim', text = '' } = await readBody(req);
    const result = await handle(sessionFor(from), text);
    return json(res, 200, { from, text, kind: result.kind, messages: renderSms(result) });
  }

  // Voice Tutor (Stage 6): synthesize + cache an Opus voice note for a capsule.
  if (req.method === 'GET' && url.pathname.startsWith('/voice/')) {
    if (!voiceConfigured()) return json(res, 503, { error: 'voice not configured (set AZURE_SPEECH_KEY + AZURE_SPEECH_REGION)' });
    const id = decodeURIComponent(url.pathname.slice('/voice/'.length).replace(/\.ogg$/i, ''));
    try {
      const audio = await getVoiceAudio(id);
      if (!audio) return json(res, 404, { error: 'no audio for that capsule' });
      res.writeHead(200, {
        'Content-Type': audio.mime,
        'Content-Length': audio.audio.length,
        'Cache-Control': 'public, max-age=86400'
      });
      return res.end(audio.audio);
    } catch (e) {
      return json(res, 502, { error: 'tts failed', detail: e.message });
    }
  }

  // ALWE voice (Batch 4): synthesize one short narration segment → Opus bytes. The PWA
  // calls this once per segment when "downloading voice for offline", then stores the
  // clip in IndexedDB so playback needs zero network. Cached by text hash this session.
  if (req.method === 'POST' && url.pathname === '/alwe/tts') {
    if (!voiceConfigured()) return json(res, 503, { error: 'voice not configured (set DEEPGRAM_API_KEY)' });
    { const ch = await chargeAI(req, 'assist'); if (!ch.ok) return json(res, ch.status, { error: ch.error }); }
    const { text } = await readBody(req);
    if (!text || !String(text).trim()) return json(res, 400, { error: 'text is required' });
    try {
      const key = createHash('sha1').update(String(text)).digest('hex');
      let audio = alweTtsCache.get(key);
      if (!audio) { audio = await ttsSynthesize(String(text)); if (audio) alweTtsCache.set(key, audio); }
      if (!audio) return json(res, 502, { error: 'tts returned no audio' });
      res.writeHead(200, { 'Content-Type': audio.mime, 'Content-Length': audio.audio.length, 'Cache-Control': 'public, max-age=86400' });
      return res.end(audio.audio);
    } catch (e) {
      return json(res, 502, { error: 'tts failed', detail: e.message });
    }
  }

  // AI Teaching Whiteboard (R9): turn a topic into a narrated, step-by-step teaching sequence.
  // `lite` requests the low-data fidelity (fewer, smaller steps) for poor connections.
  if (req.method === 'POST' && url.pathname === '/whiteboard/teach') {
    if (!aiConfigured()) return json(res, 503, { error: 'AI not configured' });
    const ch = await chargeAI(req, 'gen'); if (!ch.ok) return json(res, ch.status, { error: ch.error });
    const { topic, lite } = await readBody(req);
    if (!topic || !String(topic).trim()) { if (ch.userId) await refundCredits(ch.userId, ch.key); return json(res, 400, { error: 'topic is required' }); }
    try {
      const sequence = await generateTeachingSequence({ topic, lite: !!lite });
      if (!sequence) { if (ch.userId) await refundCredits(ch.userId, ch.key); return json(res, 502, { error: 'The whiteboard tutor could not build that lesson. Try rephrasing.' }); }
      return json(res, 200, { sequence });
    } catch (e) {
      if (ch.userId) await refundCredits(ch.userId, ch.key);
      return json(res, 502, { error: e.message });
    }
  }

  // Teach-Back evaluation (R10): read the learner's own-words explanation and assess it.
  if (req.method === 'POST' && url.pathname === '/teachback/evaluate') {
    if (!aiConfigured()) return json(res, 503, { error: 'AI not configured' });
    { const ch = await chargeAI(req, 'assist'); if (!ch.ok) return json(res, ch.status, { error: ch.error }); }
    const { topic, explanation } = await readBody(req);
    if (!explanation || String(explanation).trim().length < 10) return json(res, 400, { error: 'a fuller explanation is needed to give useful feedback' });
    try {
      const evaluation = await evaluateWhiteboardTeachBack({ topic, explanation });
      if (!evaluation) return json(res, 502, { error: 'Could not evaluate that just now — your explanation was still saved.' });
      return json(res, 200, { evaluation });
    } catch (e) {
      return json(res, 502, { error: e.message });
    }
  }

  // ALWE authoring (Batch 10): generate a full ALWE lesson with Claude (validated).
  if (req.method === 'POST' && url.pathname === '/alwe/generate') {
    if (!alweAuthorConfigured()) return json(res, 503, { error: 'AI not configured (set ANTHROPIC_API_KEY)' });
    { const ch = await chargeAI(req, 'gen'); if (!ch.ok) return json(res, ch.status, { error: ch.error }); }
    const { topic, course, university, level } = await readBody(req);
    if (!topic) return json(res, 400, { error: 'topic is required' });
    try {
      const pkg = await generateLesson({ topic, course, university, level });
      return json(res, 200, { pkg });
    } catch (e) {
      return json(res, 502, { error: e.message });
    }
  }
  // Publish a (reviewed) ALWE lesson so students can open it.
  if (req.method === 'POST' && url.pathname === '/alwe/publish') {
    const org = await authedOrg(req);
    if (!org) return json(res, 401, { error: 'Sign in as your institution (Institution Admin) to publish.' });
    const { pkg } = await readBody(req);
    if (!pkg?.manifest?.lessonId) return json(res, 400, { error: 'a valid ALWE package is required' });
    try {
      pkg.publishedBy = org.orgId; // provenance
      const rec = await addAlweLesson(pkg);
      return json(res, 200, { lessonId: rec.lessonId });
    } catch (e) {
      return json(res, 400, { error: e.message });
    }
  }
  // List published ALWE lessons (catalog rows).
  if (req.method === 'GET' && url.pathname === '/alwe/lessons') {
    return json(res, 200, { lessons: await listAlweLessons() });
  }
  // Fetch one published ALWE lesson package (the PWA opens this).
  if (req.method === 'GET' && url.pathname.startsWith('/alwe/lesson/')) {
    const id = decodeURIComponent(url.pathname.slice('/alwe/lesson/'.length));
    const pkg = await getAlweLesson(id);
    if (!pkg) return json(res, 404, { error: 'lesson not found' });
    { // access-gating: premium (paid-listing) courses require purchase
      const m = pkg.manifest?.meta || {};
      const courseId = courseIdOf(m.university, m.course);
      const user = await authedUser(req);
      if (!(await hasCourseAccess(user?.userId, courseId))) return json(res, 402, { error: 'This is a premium course — buy it to unlock.', locked: true, courseId });
    }
    return json(res, 200, pkg);
  }

  // ALWE Cognitive Tutor (Batch 8): optional ONLINE escalation. The offline tutor handles
  // diagnosis + pre-generated explanations; this gives a bespoke fresh take on a concept.
  if (req.method === 'POST' && url.pathname === '/alwe/coach') {
    if (!aiConfigured()) return json(res, 503, { error: 'AI not configured (set ANTHROPIC_API_KEY)' });
    { const ch = await chargeAI(req, 'assist'); if (!ch.ok) return json(res, ch.status, { error: ch.error }); }
    const client = getClient();
    if (!client) return json(res, 503, { error: 'AI not configured' });
    const { topic = '', concept = '', sceneTitle = '' } = await readBody(req);
    try {
      const focus = concept || sceneTitle || topic;
      const prompt = `A university student in Africa is struggling to understand "${focus}" while studying ${topic || 'this topic'}. Explain it a different, simpler way in 2-3 short sentences, using one concrete everyday or African example. Be warm and encouraging. No preamble, no headings.`;
      const msg = await client.messages.create({ model: FAST_MODEL, max_tokens: 280, messages: [{ role: 'user', content: prompt }] });
      const text = (msg.content || []).filter((b) => b.type === 'text').map((b) => b.text).join(' ').trim();
      return json(res, 200, { text });
    } catch (e) {
      return json(res, 502, { error: 'coach failed', detail: e.message });
    }
  }

  // ALWE Teach Back (Batch 9): grade the learner's own explanation against the rubric.
  // The protégé effect — explaining to learn. Offline does a recall check; this adds
  // nuanced, encouraging feedback when online.
  if (req.method === 'POST' && url.pathname === '/alwe/teachback') {
    if (!aiConfigured()) return json(res, 503, { error: 'AI not configured (set ANTHROPIC_API_KEY)' });
    { const ch = await chargeAI(req, 'assist'); if (!ch.ok) return json(res, ch.status, { error: ch.error }); }
    const client = getClient();
    if (!client) return json(res, 503, { error: 'AI not configured' });
    const { topic = '', sceneTitle = '', objective = '', expectedPoints = [], explanation = '' } = await readBody(req);
    if (!String(explanation).trim()) return json(res, 400, { error: 'explanation is required' });
    try {
      const points = Array.isArray(expectedPoints) ? expectedPoints.map((p) => `- ${p}`).join('\n') : '';
      const prompt = `You are a warm, encouraging tutor for an African university student studying ${topic || 'this topic'}.
They were asked to explain "${sceneTitle}" (goal: ${objective}) in their own words.

Key points a strong answer covers:
${points}

The student wrote:
"""${String(explanation).slice(0, 1500)}"""

In 3-4 short sentences, give feedback: first what they got right, then the most important thing missing or to fix (at most one misconception), and end with one encouraging line. Plain language, no headings, no preamble.`;
      const msg = await client.messages.create({ model: FAST_MODEL, max_tokens: 320, messages: [{ role: 'user', content: prompt }] });
      const feedback = (msg.content || []).filter((b) => b.type === 'text').map((b) => b.text).join(' ').trim();
      return json(res, 200, { feedback });
    } catch (e) {
      return json(res, 502, { error: 'grading failed', detail: e.message });
    }
  }

  // AI Processing Engine (Stage 5): generate a capsule for any topic. Channel-neutral
  // — the PWA, WhatsApp, or any client can call this and render the LearningResponse.
  if (req.method === 'POST' && url.pathname === '/lessons/generate') {
    if (!aiConfigured()) return json(res, 503, { error: 'AI not configured (set ANTHROPIC_API_KEY)' });
    const ch = await chargeAI(req, 'gen'); if (!ch.ok) return json(res, ch.status, { error: ch.error });
    const { university, course, topic } = await readBody(req);
    if (!topic) { if (ch.userId) await refundCredits(ch.userId, ch.key); return json(res, 400, { error: 'topic is required' }); }
    try {
      const capsule = await generateCapsule({ university, course, topic });
      if (!capsule) { if (ch.userId) await refundCredits(ch.userId, ch.key); return json(res, 502, { error: 'generation returned no capsule' }); }
      registerCapsule(capsule);
      attachVoice(capsule, selfBase(req)); // wire the voice note URL when TTS is on
      return json(res, 200, { capsule });
    } catch (e) {
      if (ch.userId) await refundCredits(ch.userId, ch.key);
      return json(res, 502, { error: 'generation failed', detail: e.message });
    }
  }

  // Exam Prep: generate exam-style multiple-choice practice questions for a standardized exam
  // (WAEC, JAMB, TOEFL, …) + subject. Reuses the lesson generator and returns its quiz items.
  if (req.method === 'POST' && url.pathname === '/exam-prep/generate') {
    if (!aiConfigured()) return json(res, 503, { error: 'AI not configured (set ANTHROPIC_API_KEY)' });
    const ch = await chargeAI(req, 'gen'); if (!ch.ok) return json(res, ch.status, { error: ch.error });
    const { exam, subject } = await readBody(req);
    if (!exam || !subject) { if (ch.userId) await refundCredits(ch.userId, ch.key); return json(res, 400, { error: 'exam and subject are required' }); }
    try {
      const topic = `${exam} exam practice — ${subject}: realistic, exam-style multiple-choice questions with worked explanations`;
      const capsule = await generateCapsule({ university: 'Exam Prep', course: `${exam} · ${subject}`, topic });
      const quiz = capsule?.blocks?.find((b) => b.type === 'quiz');
      if (!quiz?.items?.length) { if (ch.userId) await refundCredits(ch.userId, ch.key); return json(res, 502, { error: 'no questions generated — try again' }); }
      return json(res, 200, { questions: quiz.items, topic: `${exam} · ${subject}` });
    } catch (e) {
      if (ch.userId) await refundCredits(ch.userId, ch.key);
      return json(res, 502, { error: 'generation failed', detail: e.message });
    }
  }

  // Instant answer: stream a plain-text explanation token-by-token so the learner sees a reply
  // in ~1–2s (the full lesson — whiteboard/quiz/flashcards — is generated on demand afterwards).
  if (req.method === 'POST' && url.pathname === '/ask/stream') {
    if (!aiConfigured()) return json(res, 503, { error: 'AI not configured' });
    { const ch = await chargeAI(req, 'assist'); if (!ch.ok) return json(res, ch.status, { error: ch.error }); }
    const { topic } = await readBody(req);
    if (!topic || !String(topic).trim()) return json(res, 400, { error: 'topic is required' });
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' });
    try {
      const client = getClient();
      const system = 'You are Efiko, a warm, expert university tutor for African students, often on low bandwidth. Answer the question with a clear, accurate, step-by-step-where-helpful explanation in plain conversational prose. Do NOT use Markdown headings (#), bold (**) or bullet symbols. Define any jargon. Keep it focused — about 120–180 words. Use one concrete, relatable example where it helps.';
      const stream = client.messages.stream({ model: FAST_MODEL, max_tokens: 600, system, messages: [{ role: 'user', content: String(topic).slice(0, 500) }] });
      stream.on('text', (t) => { try { res.write(t); } catch { /* client gone */ } });
      await stream.finalMessage();
    } catch (e) {
      try { res.write(`\n\n(Sorry — the tutor could not finish: ${e.message})`); } catch { /* ignore */ }
    }
    return res.end();
  }

  // Snap & Learn (Stage 7): a photo (base64) → Claude vision → capsule.
  if (req.method === 'POST' && url.pathname === '/lessons/snap') {
    if (!aiConfigured()) return json(res, 503, { error: 'AI not configured (set ANTHROPIC_API_KEY)' });
    { const ch = await chargeAI(req, 'gen'); if (!ch.ok) return json(res, ch.status, { error: ch.error }); }
    const { image, mediaType, hint } = await readBody(req);
    if (!image) return json(res, 400, { error: 'image (base64) is required' });
    try {
      const capsule = await generateFromImage({ imageBase64: image, mediaType, hint });
      if (!capsule) return json(res, 502, { error: 'could not read the image clearly' });
      registerCapsule(capsule);
      attachVoice(capsule, selfBase(req));
      return json(res, 200, { capsule });
    } catch (e) {
      return json(res, 502, { error: 'snap failed', detail: e.message });
    }
  }

  // WhatsApp verification handshake.
  if (req.method === 'GET' && url.pathname === '/webhook') {
    const mode = url.searchParams.get('hub.mode');
    const token = url.searchParams.get('hub.verify_token');
    const challenge = url.searchParams.get('hub.challenge');
    if (mode === 'subscribe' && token === VERIFY_TOKEN) {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      return res.end(challenge || '');
    }
    res.writeHead(403);
    return res.end('forbidden');
  }

  // Inbound messages from WhatsApp.
  if (req.method === 'POST' && url.pathname === '/webhook') {
    const body = await readBody(req);
    const inbound = extractInbound(body);
    const replies = [];
    for (const item of inbound) {
      const result = item.image
        ? await handleSnap(item.from, item.image, item.caption)
        : await handle(sessionFor(item.from), item.text);
      if (result.capsule) attachVoice(result.capsule, selfBase(req));
      const messages = renderResult(result, PUBLIC_BASE_URL);
      await sendMessages(item.from, messages);
      replies.push({ from: item.from, sent: messages.length });
    }
    return json(res, 200, { received: inbound.length, replies });
  }

  // Local simulator — drive the brain without WhatsApp.
  if (req.method === 'POST' && url.pathname === '/sim') {
    const { from = 'sim-user', text = '' } = await readBody(req);
    const result = await handle(sessionFor(from), text);
    if (result.capsule) attachVoice(result.capsule, selfBase(req));
    const messages = renderResult(result, PUBLIC_BASE_URL);
    return json(res, 200, { from, text, kind: result.kind, messages });
  }

  res.writeHead(404);
  res.end('not found');
});

server.listen(PORT, () => {
  console.log(`Efiko Gateway on http://localhost:${PORT}  (WhatsApp ${isLive() ? 'LIVE' : 'MOCK'})`);
  if (dbConfigured()) {
    console.log('[persistence] DATABASE_URL set — accounts and data are durable.');
  } else {
    console.warn('[persistence] WARNING: no DATABASE_URL. Accounts/branding/progress are stored in files that RESET on restart or redeploy (and on Render free-tier spin-down), so users who sign up will not be recognised later. Set DATABASE_URL (e.g. a free Neon Postgres) to fix.');
  }
  // Bootstrap the first admin account from env vars (no-op if already present).
  seedFromEnv().catch((e) => console.error('[seed] failed:', e.message));
  // Bootstrap the first platform operator (you) from OPERATOR_EMAIL/OPERATOR_PASSWORD.
  seedOperatorFromEnv().catch((e) => console.error('[seed operator] failed:', e.message));
  // Automated re-engagement follow-ups. Ships DISABLED — enable with FOLLOWUP_SWEEP=1 (and a
  // configured email provider). Runs ~2 min after boot, then daily; each user is nudged once.
  if (process.env.FOLLOWUP_SWEEP === '1' && emailConfigured()) {
    const DAY = 24 * 60 * 60 * 1000;
    const sweep = () => runReengagementSweep({ olderThanDays: Number(process.env.FOLLOWUP_AFTER_DAYS) || 3 })
      .then((r) => console.log(`[followups] re-engagement sweep: ${JSON.stringify(r)}`))
      .catch((e) => console.warn('[followups] sweep failed:', e.message));
    setTimeout(sweep, 2 * 60 * 1000);
    setInterval(sweep, DAY).unref?.();
    console.log('[followups] automated re-engagement sweep enabled (daily).');
  }
  // Weekly digest: nudge learners to finish courses + creators to publish drafts. DISABLED by
  // default — enable with WEEKLY_DIGEST=1 (and a configured email provider). First run ~5 min
  // after boot, then every 7 days; each account is throttled to at most one weekly email.
  if (process.env.WEEKLY_DIGEST === '1' && emailConfigured()) {
    const WEEK = 7 * 24 * 60 * 60 * 1000;
    const digest = () => runWeeklyDigestSweep()
      .then((r) => console.log(`[followups] weekly digest: ${JSON.stringify(r)}`))
      .catch((e) => console.warn('[followups] weekly digest failed:', e.message));
    setTimeout(digest, 5 * 60 * 1000);
    setInterval(digest, WEEK).unref?.();
    console.log('[followups] automated weekly digest enabled (weekly).');
  }
});
