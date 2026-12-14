// EFIKO — support contacts. A WhatsApp number + email for quick help, surfaced to users and
// (more prominently) to creators/organisations. Operator-configurable, with env fallbacks so it
// can be set at deploy time. The WhatsApp link is a standard wa.me link the client can prefill.
import { kvGet, kvPut } from './kv.js';

const COLL = 'support_config';
const KEY = 'contacts';

const digits = (s) => String(s || '').replace(/[^\d]/g, '');

function envDefaults() {
  return {
    whatsapp: digits(process.env.SUPPORT_WHATSAPP || ''),
    email: (process.env.SUPPORT_EMAIL || 'support@efikolearn.online').trim()
  };
}

/** Resolve the public support contacts (kv overrides env). Returns a ready-to-use wa.me link. */
export async function getSupport() {
  const cfg = await kvGet(COLL, KEY);
  const env = envDefaults();
  const whatsapp = (cfg && cfg.whatsapp != null && cfg.whatsapp !== '') ? digits(cfg.whatsapp) : env.whatsapp;
  const email = (cfg && cfg.email) ? cfg.email : env.email;
  return { whatsapp, email, waLink: whatsapp ? `https://wa.me/${whatsapp}` : '' };
}

export async function setSupport({ whatsapp, email } = {}) {
  const cfg = (await kvGet(COLL, KEY)) || {};
  if (whatsapp !== undefined) cfg.whatsapp = digits(whatsapp);
  if (email !== undefined) cfg.email = String(email || '').trim();
  cfg.updatedAt = Date.now();
  await kvPut(COLL, KEY, cfg);
  return getSupport();
}
