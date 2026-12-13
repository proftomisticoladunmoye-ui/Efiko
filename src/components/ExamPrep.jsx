// EFIKO — Exam Prep. Browse real standardized exams (WAEC, JAMB, TOEFL, …), pick a subject, and
// practise with AI-generated, exam-style multiple-choice questions. Shareable per exam.
import { useState } from 'react';
import { EXAMS, generatePractice } from '../examPrep.js';
import CourseCover from './CourseCover.jsx';
import ShareButton from './ShareButton.jsx';

export default function ExamPrep() {
  const [exam, setExam] = useState(null);       // selected exam object
  const [subject, setSubject] = useState('');
  const [questions, setQuestions] = useState(null);
  const [idx, setIdx] = useState(0);
  const [picked, setPicked] = useState(null);   // current selection (index) before confirming
  const [answers, setAnswers] = useState([]);   // chosen index per question
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);

  function reset() { setQuestions(null); setIdx(0); setPicked(null); setAnswers([]); setDone(false); setErr(null); }
  function chooseExam(e) { setExam(e); setSubject(''); reset(); }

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

  // --- Exam catalog ---
  if (!exam) {
    const regions = [...new Set(EXAMS.map((e) => e.region))];
    return (
      <section className="market examprep">
        <h2>🎓 Exam Prep</h2>
        <p className="lib-sub">Practise for real exams with AI-generated, exam-style questions. Pick an exam to begin.</p>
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
        <button className="back" onClick={() => { reset(); }}>← {exam.name} subjects</button>
        <div className="ep-result">
          <span className="ep-result-pct">{pct}%</span>
          <span className="ep-result-sub">{score} of {questions.length} correct · {exam.name} · {subject}</span>
          <div className="ep-result-actions">
            <button className="studio-btn" onClick={() => start(subject)}>Try new questions</button>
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
      <button className="back" onClick={() => { reset(); }}>← {exam.name} subjects</button>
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
