// EFIKO — network-aware reminder. When the learner re-enters a network area (goes from offline
// back online) — and especially when they're on Wi-Fi — nudge them to download lessons for
// offline study while they can. Progress already syncs automatically on reconnect (the outbox
// flushes on the 'online' event); this is the "grab content while you have signal" prompt.
// A PWA cannot join Wi-Fi for the user (OS-level) or see networks it isn't connected to.
import { useEffect, useState } from 'react';

const KEY = 'efiko-reconnect-nudge';
const THROTTLE = 2 * 60 * 60 * 1000; // at most once every 2 hours — never nag
const conn = () => (typeof navigator !== 'undefined' && (navigator.connection || navigator.mozConnection || navigator.webkitConnection)) || null;
const onWifi = () => { const c = conn(); return !!(c && c.type === 'wifi'); };
const recently = () => { try { return Date.now() - (+localStorage.getItem(KEY) || 0) < THROTTLE; } catch { return false; } };

export default function ReconnectNudge({ onGoSection }) {
  const [kind, setKind] = useState(null); // 'wifi' | 'online' | null

  useEffect(() => {
    const show = (k) => { if (!recently()) setKind(k); };
    const onOnline = () => show(onWifi() ? 'wifi' : 'online'); // fired only on offline→online transition
    const onConnChange = () => { if (navigator.onLine && onWifi()) show('wifi'); };
    window.addEventListener('online', onOnline);
    const c = conn();
    if (c && c.addEventListener) c.addEventListener('change', onConnChange);
    return () => {
      window.removeEventListener('online', onOnline);
      if (c && c.removeEventListener) c.removeEventListener('change', onConnChange);
    };
  }, []);

  if (!kind) return null;
  const close = () => { try { localStorage.setItem(KEY, String(Date.now())); } catch { /* ignore */ } setKind(null); };

  return (
    <div className="reconnect-nudge" role="status">
      <span className="rn-ico" aria-hidden="true">📶</span>
      <div className="rn-body">
        <strong>{kind === 'wifi' ? "You're on Wi-Fi" : "You're back online"}</strong>
        <span>{kind === 'wifi'
          ? 'A great moment to download lessons for offline study — no data needed later.'
          : 'Your progress has synced. Download lessons now to keep learning when you lose signal.'}</span>
      </div>
      <div className="rn-actions">
        <button className="rn-yes" onClick={() => { onGoSection?.('library'); close(); }}>Download</button>
        <button className="rn-no" onClick={close}>Later</button>
      </div>
    </div>
  );
}
