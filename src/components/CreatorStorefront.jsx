// EFIKO — creator / organisation storefront (Phase 3). A public showcase of everything one
// creator or institution has published: their logo + name, their courses, and their exam-prep
// packs — a personal mini-marketplace. Reached from any of their cards ("by <name>") and via a
// ?creator=<id> deep link.
import { useEffect, useState } from 'react';
import CourseCover from './CourseCover.jsx';
import { fetchStorefront } from '../storefront.js';

const SYMBOL = { NGN: '₦', USD: '$', GHS: '₵', KES: 'KSh', ZAR: 'R', UGX: 'USh', TZS: 'TSh', RWF: 'FRw', XOF: 'CFA', EGP: 'E£', EUR: '€', GBP: '£' };
const money = (n, c) => (n > 0 ? `${SYMBOL[c] || ''}${Number(n || 0).toLocaleString()}` : 'Free');

export default function CreatorStorefront({ ownerId, onBack, onOpenPrep, onOpenCourses }) {
  const [sf, setSf] = useState(null);
  const [err, setErr] = useState(null);

  useEffect(() => { let on = true; fetchStorefront(ownerId).then((d) => on && setSf(d)).catch((e) => on && setErr(e.message)); return () => { on = false; }; }, [ownerId]);

  if (err) return <section className="market storefront"><button className="back" onClick={onBack}>← Back</button><p className="error">{err}</p></section>;
  if (!sf) return <section className="market storefront"><button className="back" onClick={onBack}>← Back</button><p className="lib-sub">Loading…</p></section>;

  const { owner, courses, preps } = sf;
  const total = courses.length + preps.length;

  return (
    <section className="market storefront">
      <button className="back" onClick={onBack}>← Back</button>

      <header className="sf-head">
        <div className="sf-logo">
          {owner.logo ? <img src={owner.logo} alt={owner.name} /> : <span className="sf-logo-initial">{(owner.name || '?').slice(0, 1).toUpperCase()}</span>}
        </div>
        <div className="sf-head-main">
          <h2>{owner.name}</h2>
          <span className="sf-type">{owner.type === 'org' ? '🏛️ Institution' : '✍️ Creator'} · on Efiko</span>
          <span className="sf-count">{total} published {total === 1 ? 'item' : 'items'} · {courses.length} course{courses.length === 1 ? '' : 's'} · {preps.length} exam prep{preps.length === 1 ? '' : 's'}</span>
        </div>
      </header>

      {courses.length > 0 && (
        <div className="sf-section">
          <h3>Courses</h3>
          <div className="ep-grid">
            {courses.map((c) => (
              <div key={c.id} className="ep-card" role="button" tabIndex={0}
                onClick={() => onOpenCourses && onOpenCourses()}
                onKeyDown={(ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); onOpenCourses && onOpenCourses(); } }}>
                <CourseCover title={c.title} badge="Course" cover={c.cover} className="ep-cover" />
                <span className="ep-name">{c.title}</span>
                {c.description && <span className="ep-blurb">{c.description}</span>}
                <span className="ep-meta">{money(c.price, c.currency)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {preps.length > 0 && (
        <div className="sf-section">
          <h3>Exam prep</h3>
          <div className="ep-grid">
            {preps.map((p) => (
              <div key={p.id} className="ep-card" role="button" tabIndex={0}
                onClick={() => onOpenPrep && onOpenPrep(p.id)}
                onKeyDown={(ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); onOpenPrep && onOpenPrep(p.id); } }}>
                <CourseCover title={p.title} badge={p.exam || 'Exam Prep'} className="ep-cover" />
                <span className="ep-name">{p.title}</span>
                {p.description && <span className="ep-blurb">{p.description}</span>}
                <span className="ep-meta">{p.questionCount} questions · {money(p.price, p.currency)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {total === 0 && <p className="lib-sub">This creator hasn’t published anything yet.</p>}
    </section>
  );
}
