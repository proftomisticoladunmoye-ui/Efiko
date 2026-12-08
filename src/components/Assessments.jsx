// EFIKO — Assessments hub (brand mockup panel 5). Two honest tabs built from real data:
// Performance (the learner's quiz readiness per course) and Practice (lessons they hold that
// contain a quiz, with the real question count). No fabricated time limits or pass marks —
// those aren't modelled yet, so we don't invent them.
import { useEffect, useState } from 'react';
import { listCapsules } from '../storage/capsuleStore.js';
import ExamReadiness from './ExamReadiness.jsx';

function quizCount(capsule) {
  const b = (capsule.blocks || []).find((x) => x.type === 'quiz');
  return b && Array.isArray(b.items) ? b.items.length : 0;
}

export default function Assessments({ readiness = [], onOpenCapsule, onGoSection }) {
  const [tab, setTab] = useState('performance');
  const [quizzes, setQuizzes] = useState([]);

  useEffect(() => {
    (async () => {
      try {
        const caps = await listCapsules();
        const withQuiz = caps
          .map((c) => ({ id: c.capsuleId, topic: c.meta?.topic || c.capsuleId, course: c.meta?.course, n: quizCount(c), viewedAt: c.lastViewedAt || 0 }))
          .filter((c) => c.n > 0)
          .sort((a, b) => b.viewedAt - a.viewedAt);
        setQuizzes(withQuiz);
      } catch { /* no IndexedDB */ }
    })();
  }, []);

  return (
    <div className="asmt">
      <div className="section-head"><h2>📝 Assessments</h2><p className="lib-sub">Check your readiness and practise with quizzes.</p></div>

      <div className="ach-tabs" role="tablist">
        <button className={`ach-tab${tab === 'performance' ? ' on' : ''}`} role="tab" aria-selected={tab === 'performance'} onClick={() => setTab('performance')}>Performance</button>
        <button className={`ach-tab${tab === 'practice' ? ' on' : ''}`} role="tab" aria-selected={tab === 'practice'} onClick={() => setTab('practice')}>Practice</button>
      </div>

      {tab === 'performance' ? (
        <ExamReadiness readiness={readiness} />
      ) : (
        <>
          <button className="asmt-generate" onClick={() => onGoSection('learn')}>
            <span className="asmt-gen-ico" aria-hidden="true">✦</span>
            <span><strong>Practise any topic</strong><em>Ask Efiko to build a lesson with a quiz on anything</em></span>
          </button>

          {quizzes.length === 0 ? (
            <p className="studio-sub">No downloaded quizzes yet. Open or download a lesson — each one ends with a quick quiz you can practise with offline.</p>
          ) : (
            <div className="asmt-grid">
              {quizzes.map((q) => (
                <div key={q.id} className="asmt-card">
                  <span className="asmt-card-ico" aria-hidden="true">📝</span>
                  <strong className="asmt-card-title">{q.topic}</strong>
                  <em className="asmt-card-meta">{q.course ? `${q.course} · ` : ''}{q.n} question{q.n !== 1 ? 's' : ''}</em>
                  <button className="asmt-start" onClick={() => onOpenCapsule(q.id)}>Start practice →</button>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
