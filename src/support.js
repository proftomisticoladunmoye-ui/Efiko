// EFIKO — support contacts client. Fetches the WhatsApp/email support channels.
const GATEWAY = import.meta.env.VITE_GATEWAY || 'http://localhost:4100';

export async function fetchSupport() {
  try { const r = await fetch(`${GATEWAY}/support`); if (!r.ok) return { whatsapp: '', email: 'support@efikolearn.online', waLink: '' }; return await r.json(); }
  catch { return { whatsapp: '', email: 'support@efikolearn.online', waLink: '' }; }
}

// Build a wa.me link with a prefilled message (context helps us route the request).
export function waLinkWith(base, message) {
  if (!base) return '';
  return `${base}?text=${encodeURIComponent(message || 'Hi Efiko support, I need some help.')}`;
}
