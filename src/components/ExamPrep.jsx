// EFIKO — Exam Prep. Browse real standardized exams (WAEC, JAMB, TOEFL, …), pick a subject, and
// practise with AI-generated, exam-style multiple-choice questions. Shareable per exam.
import { useEffect, useState } from 'react';
import { EXAMS, generatePractice, fetchPublishedPreps, fetchPrep } from '../examPrep.js';
import CourseCover from './CourseCover.jsx';
import ShareButton from './ShareButton.jsx';

const SYMBOL = { NGN: '₦', USD: '$', GHS: '₵', KES: 'KSh', ZAR: 'R', UGX: 'USh', TZS: 'TSh', RWF: 'FRw', XOF: 'CFA', EGP: 'E£', EUR: '€', GBP: '£' };
const money = (n, c) => `${SYMBOL[c] || ''}${Number(n || 0).toLocaleString()}`;

export default function ExamPrep({ onOpenMarket, onOpenStorefront, initialPrepId, onPrepOpened } = {}) {
  const [exam, setExam] = useState(null);       // selected exam object (catalog or creator pack)
  const [subject, setSubject] = useState('');
  const [questions, setQuestions] = useState(null);
  const [idx, setIdx] = useState(0);
  const [picked, setPicked] = useState(null);   // current selection (index) before confirming
  const [answers, setAnswers] = useState([]);   // chosen index per question
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [preps, setPreps] = useState([]);       // published creator/org packs
  const [locked, setLocked] = useState(null);   // a gated pack the learner hasn't bought
  const [cq, setCq] = useState('');             // creator-pack search query
  const [cfilter, setCfilter] = useState('all');// all | free | paid

  useEffect(() => { fetchPublishedPreps().then(setPreps); }, []);

  // Auto-open a specific pack when arriving from a storefront ("more by this creator").
  useEffect(() => {
    if (!initialPrepId) return;
    openPrep({ id: initialPrepId });
    onPrepOpened && onPrepOpened();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialPrepId]);

  function reset() { setQuestions(null); setIdx(0); setPicked(null); setAnswers([]); setDone(false); setErr(null); }
  function chooseExam(e) { setExam(e); setSubject(''); reset(); }

  // Open a creator pack: load it, and either run it or show a buy prompt if it's gated.
  async function openPrep(p) {
    setBusy(true); setErr(null);
    try {
      const full = await fetchPrep(p.id);
      if (full.gated && !full.owned) { setLocked(full); return; }
      setLocked(null);
      setExam({ name: full.title, emoji: '📝', subjects: [], _prep: true, _id: full.id, _by: full.ownerName });
      setSubject(full.subject || full.exam || 'Practice');
      setQuestions(full.questions || []); setIdx(0); setPicked(null); setAnswers([]); setDone(false);
    } catch (e2) { setErr(e2.message); } finally { setBusy(false); }
  }

  async function start(subj) {
    setSubject(subj); setBusy(true); setErr(null);
    try {
      const d = await generatePractice(exam.name, subj);
      setQuestions(d.questions || []); setIdx(0); setPicked(null); setAnswers([]); setDone(false);
    } catch (e2) { setErr(e2.message); } finally { setBusy(false); }
  }

  function confirmAnswer() {
    if (picked === null) return;
    const next = [...answers]; next[idx] = picked; setAnswers(next);
  }
  function nextQ() {
    if (idx + 1 >= questions.length) { setDone(true); return; }
    setIdx(idx + 1); setPicked(null);
  }

  const score = answers.reduce((s, a, i) => s + (a === questions?.[i]?.answer ? 1 : 0), 0);
  const answered = answers[idx] !== undefined;

  // --- Locked (gated) creator pack: show a buy prompt ---
  if (locked) {
    return (
      <section className="market examprep">
        <button className="back" onClick={() => setLocked(null)}>← Exam Prep</button>
        <div className="ep-locked">
          <CourseCover title={locked.title} badge={locked.exam || 'Exam Prep'} className="ep-cover ep-locked-cover" />
          <h2>🔒 {locked.title}</h2>
          <p className="lib-sub">{locked.description || `${locked.exam || 'Exam'} prep by ${locked.ownerName}.`}</p>
          <p className="ep-locked-meta">{locked.questionCount} questions · by {locked.ownerName}</p>
          <p className="ep-locked-price">{money(locked.price, locked.currency)}</p>
          <button className="studio-btn" onClick={() => (onOpenMarket ? onOpenMarket() : (window.location.href = `${window.location.pathname}?market`))}>Unlock in the marketplace →</button>
          {locked.ownerId && onOpenStorefront && (
            <button className="ep-by ep-by-lg" onClick={() => onOpenStorefront(locked.ownerId)}>More from {locked.ownerName} →</button>
          )}
        </div>
      </section>
    );
  }

  // --- Exam catalog ---
  if (!exam) {
    const regions = [...new Set(EXAMS.map((e) => e.region))];
    return (
      <section className="market examprep">
        <h2>🎓 Exam Prep</h2>
        <p className="lib-sub">Practise for real exams with AI-generated, exam-style questions. Pick an exam to begin.</p>
        {preps.length > 0 && (() => {
          const q = cq.trim().toLowerCase();
          const shown = preps.filter((p) => {
            if (cfilter === 'free' && p.price > 0) return false;
            if (cfilter === 'paid' && !(p.price > 0)) return false;
            if (!q) return true;
            return [p.title, p.exam, p.subject, p.ownerName, p.description].filter(Boolean).some((s) => s.toLowerCase().includes(q));
          });
          const showControls = preps.length > 3;
          return (
          <div className="ep-region">
            <h3>From Efiko creators</h3>
            {showControls && (
              <div className="ep-filters">
                <input className="ep-search" placeholder="Search creators’ exam prep…" value={cq} onChange={(e) => setCq(e.target.value)} />
                <div className="ep-chips">
                  {['all', 'free', 'paid'].map((f) => (
                    <button key={f} className={`ep-chip${cfilter === f ? ' is-on' : ''}`} onClick={() => setCfilter(f)}>{f === 'all' ? 'All' : f === 'free' ? 'Free' : 'Paid'}</button>
                  ))}
                </div>
              </div>
            )}
            {shown.length === 0 ? <p className="studio-sub">No packs match your search.</p> : (
            <div className="ep-grid">
              {shown.map((p) => (
                <div key={p.id} className="ep-card" role="button" tabIndex={0}
                  onClick={() => openPrep(p)}
                  onKeyDown={(ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); openPrep(p); } }}>
                  <CourseCover title={p.title} badge={p.exam || 'Exam Prep'} className="ep-cover" />
                  <span className="ep-name">{p.title}</span>
                  <span className="ep-blurb">{p.description || `${p.exam || 'Exam'} practice.`}</span>
                  <span className="ep-meta">{p.questionCount} questions · {p.price > 0 ? money(p.price, p.currency) : 'Free'}</span>
                  {p.ownerId && onOpenStorefront && (
                    <button className="ep-by" onClick={(ev) => { ev.stopPropagation(); onOpenStorefront(p.ownerId); }}>by {p.ownerName} →</button>
                  )}
                </div>
              ))}
            </div>
            )}
          </div>
          );
        })()}
        {regions.map((r) => (
          <div key={r} className="ep-region">
            <h3>{r}</h3>
            <div className="ep-grid">
              {EXAMS.filter((e) => e.region === r).map((e) => (
                <div key={e.id} className="ep-card" role="button" tabIndex={0}
                  onClick={() => chooseExam(e)}
                  onKeyDown={(ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); chooseExam(e); } }}>
                  <CourseCover title={`${e.name} ${e.subjects[0]}`} emoji={e.emoji} badge={e.region} className="ep-cover" />
                  <span className="ep-name">{e.name}</span>
                  <span className="ep-blurb">{e.blurb}</span>
                  <span className="ep-meta">{e.subjects.length} subjects</span>
                  <span className="ep-share" onClick={(ev) => ev.stopPropagation()}>
                    <ShareButton url={typeof window !== 'undefined' ? window.location.origin : 'https://efikolearn.online'} title={`${e.name} prep on EFIKO`} label="Share" message={`Prep for ${e.name} with AI practice questions on EFIKO — learn anywhere, even offline:`} />
                  </span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </section>
    );
  }

  // --- Subject chooser ---
  if (!questions) {
    return (
      <section className="market examprep">
        <button className="back" onClick={() => setExam(null)}>← All exams</button>
        <h2>{exam.emoji} {exam.name}</h2>
        <p className="lib-sub">{exam.blurb} Choose a subject to generate a practice set.</p>
        {err && <p className="error">{err}</p>}
        <div className="ep-subjects">
          {exam.subjects.map((s) => (
            <button key={s} className="ep-subject" disabled={busy} onClick={() => start(s)}>
              {busy && subject === s ? 'Generating…' : s}
            </button>
          ))}
        </div>
        {busy && <p className="studio-sub">✦ Writing exam-style questions — this takes a few seconds…</p>}
      </section>
    );
  }

  // --- Results ---
  if (done) {
    const pct = Math.round((score / questions.length) * 100);
    return (
      <section className="market examprep">
        <button className="back" onClick={() => { if (exam._prep) setExam(null); reset(); }}>← {exam._prep ? 'Exam Prep' : `${exam.name} subjects`}</button>
        <div className="ep-result">
          <span className="ep-result-pct">{pct}%</span>
          <span className="ep-result-sub">{score} of {questions.length} correct · {exam.name} · {subject}</span>
          <div className="ep-result-actions">
            <button className="studio-btn" onClick={() => exam._prep ? (setIdx(0), setPicked(null), setAnswers([]), setDone(false)) : start(subject)}>{exam._prep ? 'Retake' : 'Try new questions'}</button>
            <ShareButton url={typeof window !== 'undefined' ? window.location.origin : 'https://efikolearn.online'} title={`${exam.name} prep`} label="Share result" message={`I scored ${pct}% on a ${exam.name} (${subject}) practice test on EFIKO! Prep for your exams too:`} />
          </div>
        </div>
        <div className="ep-review">
          {questions.map((q, i) => (
            <div key={i} className="ep-rev-item">
              <p className="ep-rev-q">{i + 1}. {q.q}</p>
              {q.options.map((o, oi) => (
                <p key={oi} className={`ep-rev-opt${oi === q.answer ? ' correct' : ''}${answers[i] === oi && oi !== q.answer ? ' wrong' : ''}`}>
                  {oi === q.answer ? '✓ ' : (answers[i] === oi ? '✗ ' : '')}{o}
                </p>
              ))}
            </div>
          ))}
        </div>
      </section>
    );
  }

  // --- Quiz runner ---
  const q = questions[idx];
  return (
    <section className="market examprep">
      <button className="back" onClick={() => { if (exam._prep) setExam(null); reset(); }}>← {exam._prep ? 'Exam Prep' : `${exam.name} subjects`}</button>
      <div className="ep-quiz-top"><span>{exam.name} · {subject}</span><span>Question {idx + 1} of {questions.length}</span></div>
      <div className="ep-bar"><span style={{ width: `${((idx) / questions.length) * 100}%` }} /></div>
      <h3 className="ep-q">{q.q}</h3>
      <div className="ep-options">
        {q.options.map((o, oi) => {
          const isPicked = (answered ? answers[idx] : picked) === oi;
          const showResult = answered;
          const cls = showResult
            ? (oi === q.answer ? 'correct' : (answers[idx] === oi ? 'wrong' : ''))
            : (isPicked ? 'picked' : '');
          return (
            <button key={oi} className={`ep-opt ${cls}`} disabled={answered} onClick={() => setPicked(oi)}>
              <span className="ep-opt-letter">{String.fromCharCode(65 + oi)}</span>{o}
            </button>
          );
        })}
      </div>
      {!answered
        ? <button className="studio-btn" disabled={picked === null} onClick={confirmAnswer}>Check answer</button>
        : <button className="studio-btn" onClick={nextQ}>{idx + 1 >= questions.length ? 'See results' : 'Next question'}</button>}
    </section>
  );
}
