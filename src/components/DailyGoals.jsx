// EFIKO — daily learning goals. A real, learner-owned checklist (stored per day in the browser,
// resets each morning) — not fabricated progress. The ring reflects what the learner has ticked
// today. Goals are gentle, repeatable learning habits.
import { useState } from 'react';

const GOALS = [
  { id: 'lesson', label: 'Complete a lesson' },
  { id: 'quiz', label: 'Take a practice quiz' },
  { id: 'tutor', label: '15 minutes with the AI tutor' }
];
const todayKey = () => `efiko-goals-${new Date().toISOString().slice(0, 10)}`;
const read = () => { try { return JSON.parse(localStorage.getItem(todayKey()) || '{}'); } catch { return {}; } };

export default function DailyGoals() {
  const [done, setDone] = useState(read);
  const count = GOALS.filter((g) => done[g.id]).length;
  const pct = Math.round((count / GOALS.length) * 100);

  function toggle(id) {
    setDone((d) => {
      const next = { ...d, [id]: !d[id] };
      try { localStorage.setItem(todayKey(), JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  }

  return (
    <section className="dash-goals">
      <div className="dash-goals-head">
        <h3>My learning goals</h3>
        <div className="dash-ring" style={{ '--pct': pct }} role="img" aria-label={`${pct}% of today's goals done`}>
          <span>{pct}%</span>
        </div>
      </div>
      <ul className="dash-goals-list">
        {GOALS.map((g) => (
          <li key={g.id}>
            <label className="dash-goal">
              <input type="checkbox" checked={!!done[g.id]} onChange={() => toggle(g.id)} />
              <span className={done[g.id] ? 'done' : ''}>{g.label}</span>
            </label>
          </li>
        ))}
      </ul>
    </section>
  );
}
