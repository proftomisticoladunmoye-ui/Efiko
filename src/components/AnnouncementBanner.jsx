// EFIKO — in-app announcement banner. Shows the operator's latest message to the learner
// (re-engagement, "become a creator & earn", news) when they open the app. Dismissible per
// announcement, so each is seen once. The CTA deep-links into the relevant section.
import { useEffect, useState } from 'react';
import { fetchAnnouncements } from '../announcements.js';

const KEY = 'efiko-ann-dismissed';
const dismissedIds = () => { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } };

export default function AnnouncementBanner({ onGoSection }) {
  const [ann, setAnn] = useState(null);

  useEffect(() => {
    let cancelled = false;
    fetchAnnouncements().then((list) => {
      if (cancelled) return;
      const seen = new Set(dismissedIds());
      setAnn(list.find((a) => !seen.has(a.id)) || null);
    });
    return () => { cancelled = true; };
  }, []);

  if (!ann) return null;

  const close = () => {
    try { localStorage.setItem(KEY, JSON.stringify([...dismissedIds(), ann.id].slice(-50))); } catch { /* ignore */ }
    setAnn(null);
  };

  return (
    <div className="ann-banner" role="status">
      <span className="ann-ico" aria-hidden="true">📣</span>
      <div className="ann-body">
        <strong>{ann.title}</strong>
        {ann.body && <span>{ann.body}</span>}
      </div>
      <div className="ann-actions">
        {ann.cta && ann.ctaSection && (
          <button className="ann-cta" onClick={() => { onGoSection?.(ann.ctaSection); close(); }}>{ann.cta}</button>
        )}
        <button className="ann-close" onClick={close} aria-label="Dismiss">×</button>
      </div>
    </div>
  );
}
