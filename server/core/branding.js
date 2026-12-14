// EFIKO — creator/organisation branding. A creator or institution can upload a logo (free) for
// their storefront and certificates. Showing that logo on the certificates issued to their
// learners is a paid add-on (an "equivalent of $2" one-off unlock, see billing.js); until it is
// unlocked, certificates carry the Efiko logo alone. kv-backed, keyed by the owner's account id.
import { kvGet, kvPut } from './kv.js';

const COLL = 'branding';
const CONFIG = 'branding_config';

// Default price for the certificate co-branding unlock. Operator-configurable.
const DEFAULT_PRICE = { amount: '2', currency: 'USD', label: '$2' };
// A generous cap on the logo data URL (~250 KB of image → fine for a kv JSON store).
const MAX_LOGO_CHARS = 360_000;
const LOGO_RE = /^data:image\/(png|jpeg|jpg|webp|svg\+xml|gif);base64,/i;

export async function getBranding(ownerId) {
  if (!ownerId) return null;
  return kvGet(COLL, ownerId);
}

/** Upload / replace / clear the owner's logo and optional display brand name. Free. */
export async function setLogo(user, { logo, brandName } = {}) {
  if (!user?.userId) { const e = new Error('sign in required'); e.code = 401; throw e; }
  const ownerId = user.userId;
  const rec = (await kvGet(COLL, ownerId)) || { ownerId, certBranding: false, createdAt: Date.now() };
  if (logo !== undefined) {
    if (logo === null || logo === '') {
      rec.logo = null;
    } else {
      if (typeof logo !== 'string' || !LOGO_RE.test(logo)) { const e = new Error('Logo must be a PNG, JPEG, WebP, GIF or SVG image.'); e.code = 400; throw e; }
      if (logo.length > MAX_LOGO_CHARS) { const e = new Error('Logo is too large — please keep it under about 250 KB.'); e.code = 400; throw e; }
      rec.logo = logo;
    }
  }
  if (brandName !== undefined) rec.brandName = String(brandName || '').slice(0, 60);
  rec.ownerName = user.name || rec.ownerName || null;
  rec.ownerType = user.accountType === 'organization' ? 'org' : 'creator';
  rec.updatedAt = Date.now();
  await kvPut(COLL, ownerId, rec);
  return rec;
}

/** Mark the owner's certificate co-branding as paid/active. Called from billing on a verified
 *  payment — never from the browser directly. */
export async function activateCertBranding(ownerId) {
  if (!ownerId) return null;
  const rec = (await kvGet(COLL, ownerId)) || { ownerId, createdAt: Date.now() };
  rec.certBranding = true;
  rec.certBrandingPaidAt = Date.now();
  rec.updatedAt = Date.now();
  await kvPut(COLL, ownerId, rec);
  return rec;
}

/** What a certificate should display for this owner: their logo + name, but ONLY when they have
 *  both paid for co-branding AND uploaded a logo. Otherwise null → the certificate uses the Efiko
 *  logo alone. This is the single gate the certificate pipeline consults. */
export async function certBrandFor(ownerId) {
  if (!ownerId) return null;
  const rec = await kvGet(COLL, ownerId);
  if (rec && rec.certBranding && rec.logo) {
    return { logo: rec.logo, brandName: rec.brandName || rec.ownerName || null };
  }
  return null;
}

export async function getBrandingPrice() {
  const p = await kvGet(CONFIG, 'price');
  return p || DEFAULT_PRICE;
}

export async function setBrandingPrice({ amount, currency } = {}) {
  const p = { amount: String(amount ?? DEFAULT_PRICE.amount), currency: currency || DEFAULT_PRICE.currency };
  p.label = `${p.currency} ${p.amount}`;
  await kvPut(CONFIG, 'price', p);
  return p;
}
