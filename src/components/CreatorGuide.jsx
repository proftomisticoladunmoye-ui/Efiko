// EFIKO — Creator Playbook. A visual, step-by-step guide shown at the top of the Creator Studio so
// creators know exactly how to build, list, and get paid. Collapsible; remembers its state so it
// doesn't crowd returning creators. Pure presentation — no data fetching.
import { useState } from 'react';

const STEPS = [
  { n: 1, icon: '🎨', title: 'Create your lesson', body: 'In Lecturer Studio, generate a draft with AI, then refine it. Add a YouTube video and the AI whiteboard so learners can watch, read and practise — all in one lesson.' },
  { n: 2, icon: '🖼️', title: 'Make it stand out', body: 'Give it a clear, specific title and a cover that fits. Your name or institution shows on every card, so learners can tell your course apart from similar ones.' },
  { n: 3, icon: '💳', title: 'Set up payouts', body: 'Add your bank or mobile-money details once. This is where your earnings land — you can’t withdraw until it’s set.' },
  { n: 4, icon: '🏷️', title: 'List & price it', body: 'Publish it to the marketplace with a fair price (set 0 to offer it free). You can edit or remove it anytime.' },
  { n: 5, icon: '📣', title: 'Share & grow', body: 'Share your course link anywhere. Track sales, your audience and weekly revenue right here in the dashboard.' }
];

const TIPS = [
  { good: true, text: 'Promise a clear outcome in the title — “Master t-tests in 30 min”.' },
  { good: true, text: 'Keep lessons short and add a quiz so learners can self-check.' },
  { good: true, text: 'Combine whiteboard + video for concepts that are hard to read alone.' },
  { good: false, text: 'Don’t reuse a vague title that clashes with other sellers’ courses.' },
  { good: false, text: 'Don’t set a price before your payout method is saved.' }
];

export default function CreatorGuide({ feePct = 30, holdDays = 30 }) {
  const KEY = 'efiko.creatorGuide.open';
  const [open, setOpen] = useState(() => {
    try { return localStorage.getItem(KEY) !== '0'; } catch { return true; }
  });
  const toggle = () => setOpen((o) => { const n = !o; try { localStorage.setItem(KEY, n ? '1' : '0'); } catch {} return n; });

  return (
    <section className={`cg ${open ? 'is-open' : 'is-closed'}`}>
      <button className="cg-bar" onClick={toggle} aria-expanded={open}>
        <span className="cg-bar-main">
          <span className="cg-bar-ic" aria-hidden="true">📘</span>
          <span>
            <span className="cg-bar-title">Creator playbook</span>
            <span className="cg-bar-sub">Build it, list it, get paid — in five steps</span>
          </span>
        </span>
        <span className="cg-bar-chev" aria-hidden="true">{open ? '▲' : '▼'}</span>
      </button>

      {open && (
        <div className="cg-body">
          {/* Journey — numbered visual steps with a connecting rail */}
          <ol className="cg-steps">
            {STEPS.map((s) => (
              <li key={s.n} className="cg-step">
                <span className="cg-step-num" aria-hidden="true">{s.n}</span>
                <div className="cg-step-card">
                  <span className="cg-step-ic" aria-hidden="true">{s.icon}</span>
                  <h4 className="cg-step-title">{s.title}</h4>
                  <p className="cg-step-body">{s.body}</p>
                </div>
              </li>
            ))}
          </ol>

          {/* Money mechanics — three plain tiles */}
          <div className="cg-money">
            <div className="cg-money-tile">
              <span className="cg-money-n">{100 - feePct}%</span>
              <span className="cg-money-l">you keep of every sale</span>
            </div>
            <div className="cg-money-arrow" aria-hidden="true">→</div>
            <div className="cg-money-tile">
              <span className="cg-money-n">{holdDays} days</span>
              <span className="cg-money-l">for each sale to clear</span>
            </div>
            <div className="cg-money-arrow" aria-hidden="true">→</div>
            <div className="cg-money-tile cg-money-tile--go">
              <span className="cg-money-n">Withdraw</span>
              <span className="cg-money-l">to bank or mobile money</span>
            </div>
          </div>

          {/* Best practices */}
          <div className="cg-tips">
            <h4 className="cg-tips-h">Tips from top creators</h4>
            <ul className="cg-tips-list">
              {TIPS.map((t, i) => (
                <li key={i} className={`cg-tip ${t.good ? 'ok' : 'no'}`}>
                  <span className="cg-tip-ic" aria-hidden="true">{t.good ? '✓' : '✕'}</span>{t.text}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </section>
  );
}
