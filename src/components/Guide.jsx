// EFIKO — reusable collapsible visual guide. Drop it at the top of any creator/authoring area to
// show numbered steps, an optional "chips" row (what you can add / what students get), and do/don't
// tips. Remembers open/closed state per storageKey. Shares the .cg-* styles with the Creator
// Playbook. Pure presentation — no data fetching.
import { useState } from 'react';

export default function Guide({ storageKey, icon = '📘', title, subtitle, steps = [], chips = [], chipsTitle, tips = [] }) {
  const KEY = `efiko.guide.${storageKey}`;
  const [open, setOpen] = useState(() => { try { return localStorage.getItem(KEY) !== '0'; } catch { return true; } });
  const toggle = () => setOpen((o) => { const n = !o; try { localStorage.setItem(KEY, n ? '1' : '0'); } catch {} return n; });

  return (
    <section className={`cg ${open ? 'is-open' : 'is-closed'}`}>
      <button className="cg-bar" onClick={toggle} aria-expanded={open}>
        <span className="cg-bar-main">
          <span className="cg-bar-ic" aria-hidden="true">{icon}</span>
          <span>
            <span className="cg-bar-title">{title}</span>
            {subtitle && <span className="cg-bar-sub">{subtitle}</span>}
          </span>
        </span>
        <span className="cg-bar-chev" aria-hidden="true">{open ? '▲' : '▼'}</span>
      </button>

      {open && (
        <div className="cg-body">
          {steps.length > 0 && (
            <ol className="cg-steps">
              {steps.map((s, i) => (
                <li key={i} className="cg-step">
                  <span className="cg-step-num" aria-hidden="true">{i + 1}</span>
                  <div className="cg-step-card">
                    <span className="cg-step-ic" aria-hidden="true">{s.icon}</span>
                    <h4 className="cg-step-title">{s.title}</h4>
                    <p className="cg-step-body">{s.body}</p>
                  </div>
                </li>
              ))}
            </ol>
          )}

          {chips.length > 0 && (
            <div className="cg-chips-wrap">
              {chipsTitle && <h4 className="cg-tips-h">{chipsTitle}</h4>}
              <div className="cg-chips">
                {chips.map((c, i) => (
                  <span key={i} className="cg-chip"><span aria-hidden="true">{c.icon}</span> {c.label}</span>
                ))}
              </div>
            </div>
          )}

          {tips.length > 0 && (
            <div className="cg-tips">
              <h4 className="cg-tips-h">Tips from top creators</h4>
              <ul className="cg-tips-list">
                {tips.map((t, i) => (
                  <li key={i} className={`cg-tip ${t.good ? 'ok' : 'no'}`}>
                    <span className="cg-tip-ic" aria-hidden="true">{t.good ? '✓' : '✕'}</span>{t.text}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
