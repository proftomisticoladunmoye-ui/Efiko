// EFIKO — Marketplace pillar (V2 R5). Institutions list courses/packs for sale; learners buy
// them and gain a purchase record (access marker). Checkout goes through the pluggable payment
// adapter (payments.js) — a mock demo by default, Flutterwave-seamed for going live.
import { randomBytes } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { kvGet, kvPut, kvAll, kvDel } from './kv.js';
import { settlePayment, verifyPayment } from './payments.js';

// Bundled EFIKO Premium listings (committed at server/content/premium-listings.json) — ship
// with the platform so the marketplace is never empty, and gate their linked premium courses.
const SEED_LISTINGS_FILE = join(dirname(fileURLToPath(import.meta.url)), '..', 'content', 'premium-listings.json');
function loadSeedListings() {
  try {
    if (!existsSync(SEED_LISTINGS_FILE)) return [];
    const arr = JSON.parse(readFileSync(SEED_LISTINGS_FILE, 'utf8'));
    return Array.isArray(arr) ? arr.map((l) => ({ ownerType: 'org', ownerId: 'efiko', ownerOrgId: 'efiko', creatorName: 'EFIKO', seed: true, createdAt: 0, ...l })) : [];
  } catch { return []; }
}
import { v4StartMomoCharge, v4StartCardCharge, v4GetCharge, v4CreateCustomer, v4FindCustomerByEmail } from './paymentsV4.js';
import { bachsConfigured, createCheckout as bachsCreateCheckout, getCheckout as bachsGetCheckout, getPayment as bachsGetPayment, isPaid as bachsIsPaid } from './payments/bachs.js';

const LISTINGS = 'market_listings';
const PURCHASES = 'market_purchases';
const EARNINGS = 'market_earnings'; // one ledger entry per creator sale
const PAYOUT_DETAILS = 'market_payout_details'; // one per creator: where to send payouts
const CHARGES = 'market_charges'; // pending v4 checkout charges (reference -> buyer + listing)
const MKT_PAY = 'market_bachs_payments'; // pending bachs hosted-checkout purchases (reference -> buyer + listing)
const FW_CUSTOMERS = 'fw_customers'; // EFIKO userId -> Flutterwave v4 customer id (create once)

// Get (or create + cache) this user's Flutterwave customer id. v4 rejects duplicate-email
// customers, so we reuse one per user; on a conflict we recover the id by lookup.
async function getOrCreateFwCustomer(userId, email) {
  const stored = await kvGet(FW_CUSTOMERS, userId);
  if (stored?.customerId) return { ok: true, id: stored.customerId };
  let c = await v4CreateCustomer(email);
  if (!c.ok && c.conflict) { const found = await v4FindCustomerByEmail(email); if (found) c = { ok: true, id: found }; }
  if (c.ok) await kvPut(FW_CUSTOMERS, userId, { userId, customerId: c.id });
  return c;
}

// Platform commission on creator sales (%). The creator keeps the rest (default 30/70 per spec).
// Admin-configurable via the kv 'config' store; each sale stores the fee that applied, so past
// earnings are never retro-changed when the rate changes.
const DEFAULT_FEE_PCT = Math.min(90, Math.max(0, Number(process.env.MARKET_FEE_PCT) || 30));
export async function getFeePct() {
  const c = await kvGet('config', 'revenue_share');
  const v = c?.platformPct;
  return (typeof v === 'number' && v >= 0 && v <= 90) ? v : DEFAULT_FEE_PCT;
}
export async function saveFeePct(platformPct) {
  const v = Math.min(90, Math.max(0, Number(platformPct) || 0));
  await kvPut('config', 'revenue_share', { platformPct: v, updatedAt: Date.now() });
  return v;
}
export const platformFeePct = getFeePct; // async
const money2 = (n) => Math.round(Number(n) * 100) / 100;

// Settlement holding period (days). A creator's share stays in "pending settlement" for this many
// days from the moment the payment cleared, then becomes available to withdraw — calculated
// per-transaction, not per calendar month (spec Part C). Admin-configurable.
const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_HOLD_DAYS = Math.max(0, Number(process.env.SETTLEMENT_HOLD_DAYS) || 30);
export async function getHoldDays() {
  const c = await kvGet('config', 'settlement');
  const v = c?.holdDays;
  return (typeof v === 'number' && v >= 0 && v <= 180) ? v : DEFAULT_HOLD_DAYS;
}
export async function saveHoldDays(holdDays) {
  const v = Math.min(180, Math.max(0, Math.floor(Number(holdDays) || 0)));
  await kvPut('config', 'settlement', { holdDays: v, updatedAt: Date.now() });
  return v;
}
// An earning is "available to withdraw" once it is still unpaid/unrequested AND its holding
// period has elapsed. Earnings carry availableAt; older rows fall back to createdAt + hold.
const earnAvailableAt = (e, holdDays) => e.availableAt ?? ((e.createdAt || 0) + holdDays * DAY_MS);
const isSettled = (e, holdDays) => e.status === 'pending' && Date.now() >= earnAvailableAt(e, holdDays);

// Supported pricing currencies (ISO 4217, all Flutterwave-payable). Keep in sync with
// src/currencies.js on the client.
const CURRENCIES = ['NGN', 'USD', 'GHS', 'KES', 'ZAR', 'UGX', 'TZS', 'RWF', 'XOF', 'EGP', 'EUR', 'GBP'];

export async function createListing(ownerOrgId, { title, description, courseId = null, price = 0, currency = 'NGN' }) {
  if (!ownerOrgId) throw new Error('institution required');
  const t = String(title || '').trim();
  if (!t) throw new Error('title is required');
  const rec = {
    id: `l_${randomBytes(7).toString('hex')}`,
    ownerType: 'org', ownerId: ownerOrgId, ownerOrgId,
    title: t,
    description: String(description || '').trim().slice(0, 2000),
    courseId: courseId || null,
    price: Math.max(0, Math.round(Number(price) || 0)), // major units (e.g. naira)
    currency: CURRENCIES.includes(currency) ? currency : 'NGN',
    createdAt: Date.now()
  };
  await kvPut(LISTINGS, rec.id, rec);
  return rec;
}

// An individual creator (lecturer/expert/trainer) lists a product. Delivered via a link the
// buyer receives after purchase. Creator listings never gate EFIKO courses (no courseId), so
// no one can hijack access to content they don't own.
export async function createCreatorListing(user, { title, description, price = 0, currency = 'NGN', deliverableUrl = '', instructorId = null, instructorName = '' }) {
  if (!user?.userId) throw new Error('sign in required');
  const t = String(title || '').trim();
  if (!t) throw new Error('title is required');
  const isOrg = user.accountType === 'organization';
  const rec = {
    id: `l_${randomBytes(7).toString('hex')}`,
    // An organization's listing is owned (and paid out) by the institution; an optional instructor
    // is recorded for revenue attribution only — it does not change who holds the money.
    ownerType: isOrg ? 'org' : 'creator', ownerId: user.userId, creatorName: user.name || (isOrg ? 'Institution' : 'Creator'),
    ...((isOrg && (instructorId || instructorName)) ? { instructorId: instructorId || null, instructorName: String(instructorName || '').trim().slice(0, 120) } : {}),
    title: t,
    description: String(description || '').trim().slice(0, 2000),
    courseId: null,
    deliverableUrl: String(deliverableUrl || '').trim().slice(0, 500),
    price: Math.max(0, Math.round(Number(price) || 0)),
    currency: CURRENCIES.includes(currency) ? currency : 'NGN',
    createdAt: Date.now()
  };
  await kvPut(LISTINGS, rec.id, rec);
  return rec;
}

// Upsert a marketplace listing for a BUILT COURSE (creator or org). Unlike createCreatorListing,
// this links the listing to a courseId so a purchase grants access to that EFIKO course, and it
// updates the existing listing in place when the course is re-published (by listingId).
export async function createCourseListing(user, { listingId = null, courseId, title, description = '', price = 0, currency = 'NGN', cover = null }) {
  if (!user?.userId) throw new Error('sign in required');
  const t = String(title || '').trim();
  if (!t) throw new Error('title is required');
  if (!courseId) throw new Error('courseId is required');
  const isOrg = user.accountType === 'organization';
  const prev = listingId ? await kvGet(LISTINGS, listingId) : null;
  const rec = {
    id: prev?.id || `l_${randomBytes(7).toString('hex')}`,
    ownerType: isOrg ? 'org' : 'creator',
    ownerId: user.userId,
    creatorName: user.name || (isOrg ? 'Institution' : 'Creator'),
    title: t,
    description: String(description || '').trim().slice(0, 2000),
    courseId,
    cover: cover || prev?.cover || null,
    price: Math.max(0, Math.round(Number(price) || 0)),
    currency: CURRENCIES.includes(currency) ? currency : 'NGN',
    createdAt: prev?.createdAt || Date.now(),
    updatedAt: Date.now()
  };
  await kvPut(LISTINGS, rec.id, rec);
  return rec;
}

export async function listCreatorListings(userId) {
  // A seller sees the listings they own, whether they sell as an individual creator or an institution.
  return (await kvAll(LISTINGS)).filter((l) => (l.ownerType === 'creator' || l.ownerType === 'org') && l.ownerId === userId).sort((a, b) => b.createdAt - a.createdAt);
}

export async function deleteCreatorListing(userId, id) {
  const l = await kvGet(LISTINGS, id);
  if (!l || (l.ownerType !== 'creator' && l.ownerType !== 'org') || l.ownerId !== userId) return false;
  await kvDel(LISTINGS, id);
  return true;
}

export async function listListings() {
  const kvRows = await kvAll(LISTINGS);
  const kvIds = new Set(kvRows.map((l) => l.id));
  const all = [...kvRows, ...loadSeedListings().filter((s) => !kvIds.has(s.id))];
  // Strip the creator's delivery link — only buyers receive it (via their purchase record).
  // Feature EFIKO Premium courses first, then newest.
  return all.map(({ deliverableUrl, ...l }) => l) // eslint-disable-line no-unused-vars
    .sort((a, b) => (b.ownerId === 'efiko' ? 1 : 0) - (a.ownerId === 'efiko' ? 1 : 0) || b.createdAt - a.createdAt);
}

export async function listListingsByOrg(ownerOrgId) {
  return (await kvAll(LISTINGS)).filter((l) => l.ownerOrgId === ownerOrgId).sort((a, b) => b.createdAt - a.createdAt);
}

export async function getListing(id) {
  if (!id) return null;
  return (await kvGet(LISTINGS, id)) || loadSeedListings().find((l) => l.id === id) || null;
}

export async function deleteListing(ownerOrgId, id) {
  const l = await kvGet(LISTINGS, id);
  if (!l || l.ownerOrgId !== ownerOrgId) return false;
  await kvDel(LISTINGS, id);
  return true;
}

export async function listPurchases(userId) {
  return (await kvAll(PURCHASES)).filter((p) => p.userId === userId && p.status === 'paid');
}

export async function hasPurchased(userId, listingId) {
  return (await kvAll(PURCHASES)).some((p) => p.userId === userId && p.listingId === listingId && p.status === 'paid');
}

// --- Access-gating (entitlements) ---
// A course is "gated" if a paid listing links to it. Map courseId -> newest paid listing.
export async function gatedListingMap() {
  const kvRows = await kvAll(LISTINGS);
  const kvIds = new Set(kvRows.map((l) => l.id));
  const listings = [...kvRows, ...loadSeedListings().filter((s) => !kvIds.has(s.id))]
    .filter((l) => l.courseId && l.price > 0).sort((a, b) => a.createdAt - b.createdAt);
  const m = new Map();
  for (const l of listings) m.set(l.courseId, l); // ascending sort => newest wins
  return m;
}

// Courses this user has bought (by the listing's linked courseId).
export async function purchasedCourseIds(userId) {
  if (!userId) return new Set();
  const purchases = await kvAll(PURCHASES);
  return new Set(purchases.filter((p) => p.userId === userId && p.status === 'paid' && p.courseId).map((p) => p.courseId));
}

// Access = course is not gated, OR the user has purchased it.
export async function hasCourseAccess(userId, courseId) {
  if (!(await gatedListingMap()).has(courseId)) return true;
  if (!userId) return false;
  return (await purchasedCourseIds(userId)).has(courseId);
}

async function recordPurchase(user, listing, pay) {
  const rec = {
    id: `pur_${randomBytes(8).toString('hex')}`,
    listingId: listing.id,
    courseId: listing.courseId,
    title: listing.title,
    userId: user.userId,
    amount: listing.price,
    currency: listing.currency,
    ...((listing.ownerType === 'creator' || listing.ownerType === 'org') ? { deliverableUrl: listing.deliverableUrl || '', creatorName: listing.creatorName } : {}),
    status: pay.status || 'paid',
    ref: pay.ref,
    provider: pay.provider,
    createdAt: Date.now()
  };
  await kvPut(PURCHASES, rec.id, rec);
  // Revenue split: a creator OR institution sale credits the owner (net of the platform fee).
  // For an org listing, the money is held by the institution (creatorId = org); the optional
  // instructorId/Name is carried for per-instructor attribution only.
  if ((listing.ownerType === 'creator' || listing.ownerType === 'org') && listing.ownerId && (listing.price || 0) > 0) {
    const gross = listing.price;
    const feePct = await getFeePct();
    const fee = money2(gross * feePct / 100);
    const now = Date.now();
    const holdDays = await getHoldDays();
    await kvPut(EARNINGS, `earn_${rec.id}`, {
      id: `earn_${rec.id}`, purchaseId: rec.id, creatorId: listing.ownerId, ownerType: listing.ownerType, listingId: listing.id, listingTitle: listing.title,
      ...((listing.instructorId || listing.instructorName) ? { instructorId: listing.instructorId || null, instructorName: listing.instructorName || '' } : {}),
      buyerId: user.userId, gross, feePct, fee, net: money2(gross - fee), currency: listing.currency,
      status: 'pending', createdAt: now, availableAt: now + holdDays * DAY_MS
    });
  }
  return rec;
}

// Creator earnings summary (per currency) + recent sales.
// Net revenue per week (Monday-based, UTC) for the last `weeks` weeks, keyed by currency.
// Returns { [currency]: [{ label, net }, …] } oldest→newest. Shared by creator + org dashboards.
function weeklyTrend(rows, weeks = 8) {
  const WEEK = 7 * DAY_MS;
  const weekStart = (t) => { const d = new Date(t); const dow = (d.getUTCDay() + 6) % 7; return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - dow); };
  const nowWk = weekStart(Date.now());
  const label = (ms) => { const d = new Date(ms); return `${d.getUTCDate()}/${d.getUTCMonth() + 1}`; };
  const out = {};
  for (const e of rows) {
    const idx = Math.round((nowWk - weekStart(e.createdAt)) / WEEK);
    if (idx < 0 || idx >= weeks) continue;
    const arr = (out[e.currency] ||= Array.from({ length: weeks }, (_, i) => ({ label: label(nowWk - (weeks - 1 - i) * WEEK), net: 0 })));
    arr[weeks - 1 - idx].net = money2(arr[weeks - 1 - idx].net + e.net);
  }
  return out;
}

export async function getCreatorEarnings(userId) {
  const rows = (await kvAll(EARNINGS)).filter((e) => e.creatorId === userId);
  const holdDays = await getHoldDays();
  const byCurrency = {};
  const byListing = {}; // per-product performance (all-time), for the creator dashboard
  const byBuyer = {};   // subscriber/audience taxonomy — one entry per distinct buyer
  const byInstructor = {}; // org revenue attribution — net per instructor (institution accounts)
  for (const e of rows) {
    const b = (byBuyer[e.buyerId] ||= { count: 0, first: e.createdAt, last: e.createdAt });
    b.count++; if (e.createdAt < b.first) b.first = e.createdAt; if (e.createdAt > b.last) b.last = e.createdAt;
    if (e.instructorId || e.instructorName) {
      const k = e.instructorId || e.instructorName;
      const I = (byInstructor[k] ||= { instructorId: e.instructorId || null, name: e.instructorName || 'Instructor', currency: e.currency, sales: 0, net: 0, gross: 0 });
      I.sales++; I.net = money2(I.net + e.net); I.gross = money2(I.gross + e.gross);
    }
    // pendingSettlement = still in the holding window; available = settled & withdrawable;
    // requested = withdrawal in flight; paid = withdrawn.
    const c = (byCurrency[e.currency] ||= { gross: 0, net: 0, pendingSettlement: 0, available: 0, requested: 0, paid: 0, pending: 0, sales: 0 });
    c.gross = money2(c.gross + e.gross); c.net = money2(c.net + e.net); c.sales++;
    if (e.status === 'paid') c.paid = money2(c.paid + e.net);
    else if (e.status === 'requested') c.requested = money2(c.requested + e.net);
    else if (isSettled(e, holdDays)) c.available = money2(c.available + e.net);
    else c.pendingSettlement = money2(c.pendingSettlement + e.net);
    c.pending = money2(c.pendingSettlement + c.available + c.requested); // unpaid total (back-compat)
    const L = (byListing[e.listingId] ||= { listingId: e.listingId, title: e.listingTitle, currency: e.currency, sales: 0, net: 0, gross: 0 });
    L.sales++; L.net = money2(L.net + e.net); L.gross = money2(L.gross + e.gross);
  }
  // Subscriber taxonomy (buyers & enrollees of THIS creator — no cross-creator data leaks):
  // paying = distinct buyers; active = bought in the last 30d; new = first bought in the last 30d;
  // repeat = more than one purchase; repeatRate = loyalty %.
  const now = Date.now();
  const buyers = Object.values(byBuyer);
  const active30 = buyers.filter((b) => now - b.last <= 30 * DAY_MS).length;
  const new30 = buyers.filter((b) => now - b.first <= 30 * DAY_MS).length;
  const repeat = buyers.filter((b) => b.count > 1).length;
  const audience = { paying: buyers.length, active30, new30, repeat, repeatRate: buyers.length ? Math.round((repeat / buyers.length) * 100) : 0 };
  // Revenue trend — net per ISO week for the last 8 weeks, per currency (for the dashboard chart).
  const trend = weeklyTrend(rows, 8);
  return { feePct: await getFeePct(), holdDays, byCurrency, byListing, byInstructor, audience, trend, totalSales: rows.length, sales: rows.sort((a, b) => b.createdAt - a.createdAt).slice(0, 25) };
}

// Instructor's OWN attributed earnings — read-only. Scoped strictly to listings credited to this
// instructor, so an instructor never sees the institution's full financials or another instructor's
// revenue (session security rule). No settlement/withdrawal here: the institution holds & pays out.
export async function getInstructorEarnings(instructorId) {
  if (!instructorId) return { byCurrency: {}, byListing: {}, totalSales: 0, sales: [] };
  const rows = (await kvAll(EARNINGS)).filter((e) => e.instructorId === instructorId);
  const byCurrency = {}; const byListing = {};
  for (const e of rows) {
    const c = (byCurrency[e.currency] ||= { gross: 0, net: 0, sales: 0 });
    c.gross = money2(c.gross + e.gross); c.net = money2(c.net + e.net); c.sales++;
    const L = (byListing[e.listingId] ||= { listingId: e.listingId, title: e.listingTitle, currency: e.currency, sales: 0, net: 0 });
    L.sales++; L.net = money2(L.net + e.net);
  }
  return { byCurrency, byListing, totalSales: rows.length, sales: rows.sort((a, b) => b.createdAt - a.createdAt).slice(0, 25) };
}

// Platform-wide finance overview (operator only). Aggregates the whole earnings ledger by
// currency: GMV (gross), platform fees earned, creator net, and the settlement/withdrawal split.
export async function getPlatformFinance() {
  const rows = await kvAll(EARNINGS);
  const holdDays = await getHoldDays();
  const byCurrency = {};
  const creators = new Set(); const buyers = new Set();
  for (const e of rows) {
    creators.add(e.creatorId); buyers.add(e.buyerId);
    const c = (byCurrency[e.currency] ||= { gmv: 0, fees: 0, creatorNet: 0, pendingSettlement: 0, available: 0, requested: 0, paid: 0, sales: 0 });
    c.gmv = money2(c.gmv + e.gross); c.fees = money2(c.fees + (e.fee || 0)); c.creatorNet = money2(c.creatorNet + e.net); c.sales++;
    if (e.status === 'paid') c.paid = money2(c.paid + e.net);
    else if (e.status === 'requested') c.requested = money2(c.requested + e.net);
    else if (isSettled(e, holdDays)) c.available = money2(c.available + e.net);
    else c.pendingSettlement = money2(c.pendingSettlement + e.net);
  }
  return { holdDays, feePct: await getFeePct(), byCurrency, creators: creators.size, buyers: buyers.size, sales: rows.length };
}

// Request a payout — flags this creator's pending earnings as requested (actual disbursement
// is handled out-of-band via a Flutterwave transfer / manual payout). Returns requested totals.
export async function requestPayout(userId) {
  const holdDays = await getHoldDays();
  // Only SETTLED earnings (past their holding period) can be withdrawn — pending-settlement funds
  // stay locked (spec Part C / K9). Reserving (status 'requested') makes the funds unavailable to a
  // concurrent request, so the same money can't be withdrawn twice (K12).
  const rows = (await kvAll(EARNINGS)).filter((e) => e.creatorId === userId && isSettled(e, holdDays));
  if (!rows.length) return { requested: {}, count: 0, error: 'No settled funds yet — earnings become available 30 days after each sale.' };
  const requested = {}; const idsByCur = {};
  for (const e of rows) { e.status = 'requested'; e.requestedAt = Date.now(); await kvPut(EARNINGS, e.id, e); requested[e.currency] = money2((requested[e.currency] || 0) + e.net); (idsByCur[e.currency] ||= []).push(e.id); }
  const withdrawals = await createWithdrawalRecords(userId, 'creator', requested, idsByCur);
  return { requested, count: rows.length, withdrawals };
}

// --- Withdrawal requests (full status workflow: spec Parts D/E) ---
const WITHDRAWALS = 'market_withdrawals';
const WD_TERMINAL = new Set(['paid', 'rejected', 'cancelled', 'failed']);
const WD_FLOW = { pending: ['under_review', 'approved', 'processing', 'cancelled', 'rejected'], under_review: ['approved', 'rejected', 'cancelled'], approved: ['processing', 'rejected', 'cancelled'], processing: ['paid', 'failed'], paid: [], rejected: [], failed: [], cancelled: [] };

async function createWithdrawalRecords(ownerId, ownerType, amountByCur, idsByCur) {
  const details = await getPayoutDetails(ownerId).catch(() => null);
  const methodLabel = details ? (details.method === 'mobile_money' ? `${details.network || 'Mobile money'} ·••${String(details.phone || '').slice(-4)}` : `${details.bankName || details.bankCode || 'Bank'} ·••${String(details.accountNumber || '').slice(-4)}`) : '';
  const out = [];
  for (const [currency, amount] of Object.entries(amountByCur)) {
    const id = `wd_${randomBytes(8).toString('hex')}`;
    const rec = { id, ownerId, ownerType, currency, amount, earningIds: idsByCur[currency] || [], status: 'pending', method: details?.method || null, methodLabel, createdAt: Date.now(), history: [{ status: 'pending', at: Date.now() }] };
    await kvPut(WITHDRAWALS, id, rec); out.push(rec);
  }
  return out;
}
export async function listWithdrawals(ownerId) { return (await kvAll(WITHDRAWALS)).filter((w) => w.ownerId === ownerId).sort((a, b) => b.createdAt - a.createdAt); }
export async function listPendingWithdrawals() { return (await kvAll(WITHDRAWALS)).filter((w) => !WD_TERMINAL.has(w.status)).sort((a, b) => a.createdAt - b.createdAt); }
export async function getWithdrawal(id) { return kvGet(WITHDRAWALS, id); }

// Advance a withdrawal through the workflow, applying the money side-effects. paid → earnings paid;
// rejected/failed/cancelled → release the reserved earnings back to available (K14).
export async function transitionWithdrawal(id, status, meta = {}) {
  const w = await kvGet(WITHDRAWALS, id);
  if (!w) return { ok: false, error: 'not found' };
  if (!(WD_FLOW[w.status] || []).includes(status)) return { ok: false, error: `cannot move ${w.status} → ${status}` };
  const earns = (await kvAll(EARNINGS)).filter((e) => (w.earningIds || []).includes(e.id));
  if (status === 'paid') { for (const e of earns) { e.status = 'paid'; e.paidAt = Date.now(); if (meta.payoutRef) e.payoutRef = meta.payoutRef; await kvPut(EARNINGS, e.id, e); } }
  if (status === 'rejected' || status === 'failed' || status === 'cancelled') { for (const e of earns) { e.status = 'pending'; delete e.requestedAt; await kvPut(EARNINGS, e.id, e); } }
  w.status = status; w.history.push({ status, at: Date.now(), ...meta }); Object.assign(w, meta);
  await kvPut(WITHDRAWALS, id, w);
  return { ok: true, withdrawal: w };
}

// --- Operator payout administration ---
// Pending payout requests, grouped by creator + currency (earnings in status 'requested').
export async function listPayoutRequests() {
  const rows = (await kvAll(EARNINGS)).filter((e) => e.status === 'requested');
  const byKey = {};
  for (const e of rows) {
    const at = e.requestedAt || e.createdAt;
    const g = (byKey[`${e.creatorId}:${e.currency}`] ||= { creatorId: e.creatorId, currency: e.currency, net: 0, count: 0, oldestRequestedAt: at });
    g.net = money2(g.net + e.net); g.count++;
    if (at < g.oldestRequestedAt) g.oldestRequestedAt = at;
  }
  return Object.values(byKey).sort((a, b) => a.oldestRequestedAt - b.oldestRequestedAt);
}

// Mark a creator's requested earnings as paid (optionally scoped to one currency) once the
// operator has disbursed the transfer. `meta` (e.g. { payoutRef, transferId, method }) is
// stamped on each row for reconciliation. Returns how many rows and the net total settled.
export async function markPayoutPaid(creatorId, currency, meta = {}) {
  const rows = (await kvAll(EARNINGS)).filter((e) => e.creatorId === creatorId && e.status === 'requested' && (!currency || e.currency === currency));
  let net = 0;
  for (const e of rows) { e.status = 'paid'; e.paidAt = Date.now(); Object.assign(e, meta); await kvPut(EARNINGS, e.id, e); net = money2(net + e.net); }
  // Advance matching withdrawal records to paid (keeps the workflow + history in step).
  const wds = (await kvAll(WITHDRAWALS)).filter((w) => w.ownerId === creatorId && (!currency || w.currency === currency) && !WD_TERMINAL.has(w.status));
  for (const w of wds) { w.status = 'paid'; w.history.push({ status: 'paid', at: Date.now(), ...meta }); Object.assign(w, meta); await kvPut(WITHDRAWALS, w.id, w); }
  return { paid: rows.length, net: money2(net), currency: currency || null };
}

// Reconcile a payout by its reference after a Flutterwave webhook: mark the tagged earnings
// paid (SUCCESSFUL) or revert them to 'requested' (FAILED). Returns how many rows changed.
export async function reconcilePayout(payoutRef, ok) {
  const rows = (await kvAll(EARNINGS)).filter((e) => e.payoutRef === payoutRef);
  for (const e of rows) {
    e.status = ok ? 'paid' : 'requested';
    e.transferStatus = ok ? 'SUCCESSFUL' : 'FAILED';
    if (ok && !e.paidAt) e.paidAt = Date.now();
    await kvPut(EARNINGS, e.id, e);
  }
  return { updated: rows.length };
}

// --- Creator payout details: where to send this creator's money (multi-country) ---
// method 'bank'         -> bankCode + accountNumber (name auto-resolves at transfer time)
// method 'mobile_money' -> network + phone (msisdn) + first/last name
const maskTail = (n) => { const s = String(n || ''); return s.length > 4 ? `••••${s.slice(-4)}` : s; };

export async function savePayoutDetails(userId, d = {}) {
  if (!userId) throw new Error('sign in required');
  const method = d.method === 'mobile_money' ? 'mobile_money' : 'bank';
  const country = String(d.country || 'NG').toUpperCase();
  const currency = String(d.currency || 'NGN').toUpperCase();
  let rec;
  if (method === 'bank') {
    if (!d.bankCode || !d.accountNumber) throw new Error('bank and account number are required');
    rec = { userId, method, country, currency, bankCode: String(d.bankCode), bankName: d.bankName || '', accountNumber: String(d.accountNumber).trim(), accountName: d.accountName || '', updatedAt: Date.now() };
  } else {
    if (!d.network || !d.phone) throw new Error('mobile network and phone number are required');
    rec = { userId, method, country, currency, network: String(d.network), phone: String(d.phone).trim(), firstName: (d.firstName || '').trim(), lastName: (d.lastName || '').trim(), updatedAt: Date.now() };
  }
  await kvPut(PAYOUT_DETAILS, userId, rec);
  return getPayoutDetails(userId);
}

// Full record for internal use (transfers). Includes the raw account/phone number.
export async function getPayoutDetailsRaw(userId) {
  return kvGet(PAYOUT_DETAILS, userId);
}

// Masked view for the client (never leak the full account/phone number back).
export async function getPayoutDetails(userId) {
  const r = await getPayoutDetailsRaw(userId);
  if (!r) return null;
  const base = { method: r.method || 'bank', country: r.country, currency: r.currency };
  return (r.method === 'mobile_money')
    ? { ...base, network: r.network, phone: maskTail(r.phone), accountName: `${r.firstName || ''} ${r.lastName || ''}`.trim() }
    : { ...base, bankCode: r.bankCode, bankName: r.bankName, accountNumber: maskTail(r.accountNumber), accountName: r.accountName };
}

export async function hasPayoutDetails(userId) {
  return !!(await getPayoutDetailsRaw(userId));
}

// Free items + demo (mock) checkout. In live mode, paid items settle via purchaseVerified().
export async function purchase(user, listingId) {
  const l = await getListing(listingId);
  if (!l) throw new Error('listing not found');
  if (await hasPurchased(user.userId, listingId)) return { already: true };
  const pay = await settlePayment({ amount: l.price, currency: l.currency, ref: `${listingId}_${user.userId}` });
  return { purchase: await recordPurchase(user, l, pay) };
}

// --- Flutterwave v4 checkout (mobile money) ---
// Start a charge for a paid listing. Records a pending charge keyed by reference so we can
// confirm it later. Returns { reference, chargeId, status, nextAction } for the buyer to
// authorise on their phone.
export async function startV4Checkout(user, listingId, method) {
  const l = await getListing(listingId);
  if (!l) throw new Error('listing not found');
  if ((l.price || 0) <= 0) return { free: true, purchase: (await purchase(user, listingId)).purchase };
  if (await hasPurchased(user.userId, listingId)) return { already: true };
  const reference = `efikochg${randomBytes(10).toString('hex')}`;
  // Flutterwave requires a valid public https redirect URL (rejects localhost). Trust the
  // client's only if it qualifies, else fall back to the site base.
  const cand = method.redirectUrl || '';
  const redirectUrl = (/^https:\/\//.test(cand) && !/localhost|127\.0\.0\.1/.test(cand))
    ? cand : `${process.env.PUBLIC_BASE_URL || 'https://efikolearn.online'}/?market`;
  const cust = await getOrCreateFwCustomer(user.userId, user.email || `u_${user.userId}@efiko.app`);
  if (!cust.ok) throw new Error(cust.detail || 'could not set up payment');
  const r = method.type === 'card'
    ? await v4StartCardCharge({ customerId: cust.id, card: method.card, amount: l.price, currency: l.currency, reference, redirectUrl })
    : await v4StartMomoCharge({ customerId: cust.id, network: method.network, countryCode: method.countryCode, phone: method.phone, amount: l.price, currency: l.currency, reference, redirectUrl });
  if (!r.ok) throw new Error(r.detail || 'could not start payment');
  await kvPut(CHARGES, reference, { reference, chargeId: r.chargeId, userId: user.userId, listingId, status: r.status, createdAt: Date.now() });
  return { reference, chargeId: r.chargeId, status: r.status, nextAction: r.nextAction };
}

// Confirm a v4 charge (polled by the client, and by the webhook). Records the purchase + grants
// access once the charge is 'succeeded'. Returns { status, purchase? }.
export async function confirmV4Checkout(userId, reference) {
  const rec = await kvGet(CHARGES, reference);
  if (!rec || (userId && rec.userId !== userId)) return { status: 'not_found' };
  if (rec.recorded) return { status: 'succeeded', already: true };
  const v = await v4GetCharge(rec.chargeId);
  if (!v.ok) return { status: rec.status || 'pending' };
  if (v.status === 'succeeded') {
    const l = await getListing(rec.listingId);
    const user = { userId: rec.userId };
    const purchase = l ? await recordPurchase(user, l, { status: 'paid', ref: reference, provider: 'flutterwave_v4' }) : null;
    rec.recorded = true; rec.status = 'succeeded'; await kvPut(CHARGES, reference, rec);
    return { status: 'succeeded', purchase };
  }
  rec.status = v.status; await kvPut(CHARGES, reference, rec);
  return { status: v.status };
}

// Reconcile a v4 charge by reference from a charge.completed webhook.
export async function reconcileCharge(reference) {
  const rec = await kvGet(CHARGES, reference);
  if (rec) await confirmV4Checkout(null, reference);
}

// Live checkout: the browser paid via Flutterwave and returned a transaction id; verify it
// server-side (amount + currency + status) before recording the purchase and granting access.
export async function purchaseVerified(user, listingId, transactionId) {
  const l = await getListing(listingId);
  if (!l) throw new Error('listing not found');
  if (await hasPurchased(user.userId, listingId)) return { already: true };
  const v = await verifyPayment({ transactionId, amount: l.price, currency: l.currency });
  if (!v.ok) throw new Error(v.detail || 'payment could not be verified');
  return { purchase: await recordPurchase(user, l, { status: 'paid', ref: v.ref, provider: v.provider }) };
}

// --- bachs hosted checkout (primary marketplace purchase path) ---
// Mirrors billing: the SERVER sets the price from the listing (never the client), creates a bachs
// hosted-checkout session, and fulfils only from a signature-verified webhook or a server-side
// verify — never from the browser redirect alone. bachs rejects localhost success/cancel URLs.
export const bachsCheckoutReady = () => bachsConfigured();

export async function startBachsCheckout(user, listingId, baseUrl) {
  const l = await getListing(listingId);
  if (!l) throw new Error('listing not found');
  if ((l.price || 0) <= 0) return { free: true, purchase: (await purchase(user, listingId)).purchase };
  if (await hasPurchased(user.userId, listingId)) return { already: true };
  const reference = `mkt_${user.userId}_${randomBytes(6).toString('hex')}`;
  await kvPut(MKT_PAY, reference, { reference, userId: user.userId, listingId, amount: l.price, currency: l.currency, status: 'pending', createdAt: Date.now() });
  const { checkoutUrl, checkoutId } = await bachsCreateCheckout({
    amount: l.price, currency: l.currency, reference,
    customer: { email: user.email || `u_${user.userId}@efiko.app`, name: user.name },
    successUrl: `${baseUrl}/?market=success&ref=${reference}`,
    cancelUrl: `${baseUrl}/?market=cancel`,
    metadata: { kind: 'market', listingId, userId: user.userId, reference }
  });
  const p = await kvGet(MKT_PAY, reference); if (p) { p.checkoutId = checkoutId; await kvPut(MKT_PAY, reference, p); }
  return { checkoutUrl, reference };
}

// Apply a successful bachs purchase exactly once: grant access + credit earnings via recordPurchase.
async function fulfillBachs(reference) {
  const p = await kvGet(MKT_PAY, reference);
  if (!p) return { ok: false, error: 'unknown reference' };
  if (p.status === 'paid') return { ok: true, duplicate: true };
  if (await hasPurchased(p.userId, p.listingId)) { p.status = 'paid'; await kvPut(MKT_PAY, reference, p); return { ok: true, duplicate: true }; }
  const l = await getListing(p.listingId);
  if (!l) return { ok: false, error: 'listing gone' };
  const purchase = await recordPurchase({ userId: p.userId }, l, { status: 'paid', ref: reference, provider: 'bachs' });
  p.status = 'paid'; p.paidAt = Date.now(); await kvPut(MKT_PAY, reference, p);
  return { ok: true, purchase };
}

// Webhook dispatch: fulfil a market purchase from a signature-verified bachs event. Idempotent.
export async function handleBachsMarketWebhook(event) {
  const success = ['checkout.completed', 'collection.succeeded'].includes(event?.type);
  if (!success) return { ok: true, ignored: 'type' };
  const data = event.data?.object || event.data || {};
  const md = data.metadata || event.metadata || {};
  if (md.kind !== 'market') return { ok: true, ignored: 'not_market' };
  const reference = md.reference || data.reference;
  if (!reference) return { ok: false, error: 'no reference' };
  return fulfillBachs(reference);
}

// Redirect-return fallback: verify with bachs, then fulfil (webhook remains authoritative).
export async function verifyBachsPurchase(user, reference) {
  const p = await kvGet(MKT_PAY, reference);
  if (!p) return { ok: false, error: 'unknown reference' };
  if (user && p.userId !== user.userId) return { ok: false, error: 'unauthorized' };
  if (p.status === 'paid') return { ok: true, duplicate: true };
  try {
    if (p.checkoutId) {
      const chk = await bachsGetCheckout(p.checkoutId);
      const status = chk.status || chk.payment_status;
      const payId = chk.payment_id || chk.charge_id;
      let paid = bachsIsPaid(status);
      if (!paid && payId) { const pay = await bachsGetPayment(payId); paid = bachsIsPaid(pay.status); }
      if (paid) return fulfillBachs(reference);
    }
  } catch { /* leave pending; the webhook will settle it */ }
  return { ok: false, pending: true };
}
