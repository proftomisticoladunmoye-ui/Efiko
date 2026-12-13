// EFIKO — transactional email sender. Plain REST (no SDK, so no lockfile/Node-version coupling),
// mirroring the bachs provider style. Uses Resend (https://resend.com) when RESEND_API_KEY is set;
// otherwise it is DORMANT — it logs and returns {ok:false, dormant:true} so nothing ever crashes
// or claims to send before a key is configured. EMAIL_FROM sets the From address (verified sender).
const KEY = () => process.env.RESEND_API_KEY || '';
const FROM = () => process.env.EMAIL_FROM || 'Efiko <noreply@efikolearn.online>';

export const emailConfigured = () => !!KEY();

// Send one email. `to` is a single address; html is the body; text is an optional plain-text part.
export async function sendEmail({ to, subject, html, text, replyTo }) {
  if (!to || !subject || !html) return { ok: false, error: 'to, subject and html are required' };
  if (!emailConfigured()) {
    console.log(`[email] DORMANT (no RESEND_API_KEY) — would send "${subject}" to ${to}`);
    return { ok: false, dormant: true };
  }
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${KEY()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: FROM(), to: [to], subject, html, ...(text ? { text } : {}), ...(replyTo ? { reply_to: replyTo } : {}) })
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) return { ok: false, error: data?.message || `email failed (${r.status})` };
    return { ok: true, id: data.id };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}
