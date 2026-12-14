// EFIKO — Help & FAQ. Answers for learners and for creators/organisations, plus quick-support
// contacts (WhatsApp + email). Shown in-app; the same content also powers the public /faq SEO page.
import { useEffect, useState } from 'react';
import { LEARNER_FAQ, CREATOR_FAQ } from '../faqData.js';
import { fetchSupport, waLinkWith } from '../support.js';

function Accordion({ items }) {
  const [open, setOpen] = useState(0);
  return (
    <div className="faq-list">
      {items.map((it, i) => (
        <div key={i} className={`faq-item${open === i ? ' is-open' : ''}`}>
          <button className="faq-q" onClick={() => setOpen(open === i ? -1 : i)} aria-expanded={open === i}>
            <span>{it.q}</span><span className="faq-caret" aria-hidden="true">{open === i ? '−' : '+'}</span>
          </button>
          {open === i && <p className="faq-a">{it.a}</p>}
        </div>
      ))}
    </div>
  );
}

export default function Faq({ onBack, initialTab = 'learner' }) {
  const [tab, setTab] = useState(initialTab);
  const [support, setSupport] = useState(null);

  useEffect(() => { fetchSupport().then(setSupport); }, []);

  const items = tab === 'creator' ? CREATOR_FAQ : LEARNER_FAQ;
  const waMsg = tab === 'creator' ? 'Hi Efiko, I’m a creator/organisation and I need help.' : 'Hi Efiko, I need some help.';
  const wa = support?.waLink ? waLinkWith(support.waLink, waMsg) : '';
  const email = support?.email || 'support@efikolearn.online';

  return (
    <div className="studio faq-page">
      {onBack && <button className="back" onClick={onBack}>← Back</button>}
      <h2>Help & FAQ</h2>
      <p className="studio-sub">Answers to common questions — and quick ways to reach us.</p>

      <div className="faq-tabs">
        <button className={`faq-tab${tab === 'learner' ? ' is-on' : ''}`} onClick={() => setTab('learner')}>For learners</button>
        <button className={`faq-tab${tab === 'creator' ? ' is-on' : ''}`} onClick={() => setTab('creator')}>For creators & institutions</button>
      </div>

      <Accordion items={items} />

      <section className="faq-support">
        <h3>Still need help?</h3>
        <p className="studio-sub">Reach us directly — we’re happy to help.</p>
        <div className="faq-support-actions">
          {wa && <a className="faq-wa" href={wa} target="_blank" rel="noreferrer">💬 Chat on WhatsApp</a>}
          <a className="ghost" href={`mailto:${email}`}>✉️ {email}</a>
        </div>
      </section>
    </div>
  );
}
