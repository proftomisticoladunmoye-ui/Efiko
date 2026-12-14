// Efiko — renders a LearningResponse. An adapter (here, the PWA) only renders the
// blocks its channel supports; it never contains teaching logic (Stage 1, §3.1).
import { useState, useEffect, useRef } from 'react';
import { getAudio, recordMastery } from '../storage/capsuleStore.js';
import { reportProgress } from '../progress.js';
import YouTubeEmbed from './YouTubeEmbed.jsx';

function TextBlock({ block }) {
  return <p className="capsule-text">{block.value}</p>;
}

// Progressively "draw" the SVG: stroke lines/paths on, then fade in fills + labels.
// This gives the whiteboard-animation feel WITHOUT shipping a video (data-budget safe).
function drawOn(svg) {
  const vb = (svg.getAttribute('viewBox') || '0 0 1 1').split(/\s+/).map(Number);
  const area = (vb[2] || 1) * (vb[3] || 1);
  let delay = 0;

  const strokes = [...svg.querySelectorAll('path, line, polyline, polygon')];
  const fills = [...svg.querySelectorAll('rect, circle, ellipse, text')];

  fills.forEach((el) => {
    const w = parseFloat(el.getAttribute('width')) || 0;
    const h = parseFloat(el.getAttribute('height')) || 0;
    // Leave a full-canvas background rect visible from the start.
    if (el.tagName.toLowerCase() === 'rect' && w * h >= area * 0.8) return;
    el.style.opacity = '0';
    el.dataset.fade = '1';
  });
  strokes.forEach((el) => {
    const stroke = el.getAttribute('stroke');
    if (!stroke || stroke === 'none') return;
    let len = 0;
    try { len = el.getTotalLength(); } catch { len = 0; }
    if (!len) return;
    el.style.strokeDasharray = String(len);
    el.style.strokeDashoffset = String(len);
    el.dataset.draw = '1';
    el.dataset.delay = String(delay);
    delay += 0.3;
  });
  fills.forEach((el) => {
    if (el.dataset.fade) { el.dataset.delay = String(delay); delay += 0.12; }
  });

  requestAnimationFrame(() => {
    svg.querySelectorAll('[data-draw]').forEach((el) => {
      el.style.transition = `stroke-dashoffset 0.7s ease ${el.dataset.delay}s`;
      el.style.strokeDashoffset = '0';
    });
    svg.querySelectorAll('[data-fade]').forEach((el) => {
      el.style.transition = `opacity 0.45s ease ${el.dataset.delay}s`;
      el.style.opacity = '1';
    });
  });
}

function WhiteboardBlock({ block }) {
  const ref = useRef(null);
  const [markup, setMarkup] = useState(block.inlineSvg || null);

  // AI capsules carry inline SVG; catalog capsules carry a precached .svg URL — fetch
  // and inline it so we can animate it (an <img> can't be animated internally).
  useEffect(() => {
    if (block.inlineSvg) { setMarkup(block.inlineSvg); return; }
    if (!block.src) return;
    let cancelled = false;
    fetch(block.src)
      .then((r) => (r.ok ? r.text() : null))
      .then((txt) => { if (!cancelled && txt && txt.includes('<svg')) setMarkup(txt); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [block.src, block.inlineSvg]);

  useEffect(() => {
    const svg = ref.current?.querySelector('svg');
    if (svg) drawOn(svg);
  }, [markup]);

  if (!markup) {
    return (
      <figure className="whiteboard">
        {block.src && <img src={block.src} alt={block.caption || 'whiteboard'} />}
        {block.caption && <figcaption>{block.caption}</figcaption>}
      </figure>
    );
  }
  return (
    <figure className="whiteboard">
      <div className="whiteboard-stage" ref={ref} dangerouslySetInnerHTML={{ __html: markup }} />
      {block.caption && <figcaption>{block.caption}</figcaption>}
    </figure>
  );
}

function VoiceBlock({ block, capsule }) {
  const capsuleId = capsule?.capsuleId;
  const [src, setSrc] = useState(block.src || block.ref || null);
  const [cached, setCached] = useState(false);

  // Prefer voice bytes saved by Campus Sync — plays with zero network (Stage 11).
  useEffect(() => {
    let url;
    let cancelled = false;
    (async () => {
      const rec = capsuleId && (await getAudio(capsuleId));
      if (!cancelled && rec?.blob) {
        url = URL.createObjectURL(rec.blob);
        setSrc(url);
        setCached(true);
      }
    })();
    return () => { cancelled = true; if (url) URL.revokeObjectURL(url); };
  }, [capsuleId]);

  if (src) {
    return (
      <div className="voice">
        <audio controls preload="none" src={src} />
        {cached && <span className="voice-offline">✓ saved for offline</span>}
      </div>
    );
  }
  return (
    <div className="voice voice--pending">
      🔊 Voice note — <em>{block.pending || 'coming soon'}</em>
    </div>
  );
}

// Pass mark a learner must reach on the final test to earn the certificate (mirrors the
// server's CERT_PASS_MARK default). The server is the real gate; this just guides the UI.
const PASS_MARK = 70;

// Shared question runner. mode 'practice' reveals correctness as each question is answered
// (self-check during the lesson). mode 'exam' hides correctness until the learner submits all
// answers, then grades against PASS_MARK — a real final test.
function QuizRunner({ items, mode, onComplete, retryLabel }) {
  const [picked, setPicked] = useState({});
  const [submitted, setSubmitted] = useState(false);
  const recorded = useRef(false);
  const exam = mode === 'exam';
  const answered = Object.keys(picked).length;
  const allAnswered = answered === items.length;
  const graded = exam ? submitted : allAnswered; // when results are visible
  const score = items.reduce((s, it, i) => s + (picked[i] === it.answer ? 1 : 0), 0);
  const pct = items.length ? Math.round((score / items.length) * 100) : 0;
  const passed = pct >= PASS_MARK;

  useEffect(() => {
    if (graded && !recorded.current) {
      recorded.current = true;
      onComplete?.(score, items.length, pct, passed);
    }
  }, [graded]); // eslint-disable-line react-hooks/exhaustive-deps

  const retry = () => { setPicked({}); setSubmitted(false); recorded.current = false; };

  return (
    <div className={`quiz ${exam ? 'quiz-exam' : ''}`}>
      {items.map((item, i) => (
        <div key={i} className="quiz-item">
          <p className="quiz-q">{i + 1}. {item.q}</p>
          <div className="quiz-options">
            {item.options.map((opt, o) => {
              const chosen = picked[i];
              const isChosen = chosen === o;
              const reveal = exam ? submitted : chosen !== undefined;
              const correct = o === item.answer;
              const cls = !reveal ? (isChosen ? 'picked' : '') : correct ? 'correct' : isChosen ? 'wrong' : '';
              return (
                <button
                  key={o}
                  className={`quiz-opt ${cls}`}
                  disabled={exam ? submitted : chosen !== undefined}
                  onClick={() => setPicked((p) => ({ ...p, [i]: o }))}
                >
                  {opt}
                </button>
              );
            })}
          </div>
        </div>
      ))}

      {exam && !submitted && (
        <button className="quiz-submit" disabled={!allAnswered} onClick={() => setSubmitted(true)}>
          {allAnswered ? 'Submit final test' : `Answer all ${items.length} questions to submit`}
        </button>
      )}

      {graded && (
        <div className={`quiz-result ${exam ? (passed ? 'is-pass' : 'is-fail') : ''}`}>
          {exam ? (
            <span>
              {passed
                ? <>✅ <strong>Passed — {pct}%</strong> ({score}/{items.length}). You’ve met the {PASS_MARK}% requirement — claim your certificate from the course.</>
                : <>📚 <strong>{pct}%</strong> ({score}/{items.length}). You need {PASS_MARK}% to pass — review the lesson and retake the test.</>}
            </span>
          ) : (
            <span>You scored <strong>{score}/{items.length}</strong> ({pct}%) {pct >= 80 ? '🎉' : pct >= 50 ? '👍' : '📚'}</span>
          )}
          <button className="quiz-retry" onClick={retry}>{retryLabel || 'Try again'}</button>
        </div>
      )}
    </div>
  );
}

function QuizBlock({ block, capsule }) {
  const items = block.items || [];
  // If this lesson has a dedicated final test, the practice quiz no longer gates the
  // certificate (it reports a non-gating 'practice' event); the final test is the gate.
  const hasFinal = capsule?.blocks?.some((b) => b.type === 'finalTest' && b.items?.length);
  const onComplete = (score, total) => {
    recordMastery(capsule, score, total).catch(() => {});
    reportProgress({ university: capsule?.meta?.university, course: capsule?.meta?.course, event: hasFinal ? 'practice' : 'quiz', score, total });
  };
  return (
    <>
      {hasFinal && <p className="quiz-intro">Practice questions — check your understanding. Your certificate is earned on the <strong>Final Test</strong> tab.</p>}
      <QuizRunner items={items} mode="practice" onComplete={onComplete} />
    </>
  );
}

function FinalTestBlock({ block, capsule }) {
  const items = block.items || [];
  const onComplete = (score, total) => {
    recordMastery(capsule, score, total).catch(() => {});
    // The graded final test is the authoritative certificate gate (server checks bestQuizPct).
    reportProgress({ university: capsule?.meta?.university, course: capsule?.meta?.course, event: 'quiz', score, total });
  };
  return (
    <>
      <p className="quiz-intro">🎓 <strong>Final Test</strong> — {items.length} questions. Score {PASS_MARK}% or higher to earn this lesson’s certificate. Answer every question, then submit.</p>
      <QuizRunner items={items} mode="exam" onComplete={onComplete} retryLabel="Retake test" />
    </>
  );
}

function FlashcardsBlock({ block }) {
  const [flipped, setFlipped] = useState({});
  return (
    <div className="flashcards">
      {block.items.map((card, i) => (
        <button
          key={i}
          className={`flashcard ${flipped[i] ? 'is-flipped' : ''}`}
          onClick={() => setFlipped((f) => ({ ...f, [i]: !f[i] }))}
        >
          {flipped[i] ? card.back : card.front}
        </button>
      ))}
    </div>
  );
}

function VideoBlock({ block }) {
  return (
    <figure className="lesson-video">
      <YouTubeEmbed url={block.url} title={block.caption || 'Lesson video'} />
      {block.caption && <figcaption>{block.caption}</figcaption>}
    </figure>
  );
}

function SummaryBlock({ block }) {
  return (
    <div className="summary">
      <strong>Summary</strong>
      <p>{block.value}</p>
    </div>
  );
}

const RENDERERS = {
  text: TextBlock,
  whiteboard: WhiteboardBlock,
  video: VideoBlock,
  voice: VoiceBlock,
  quiz: QuizBlock,
  finalTest: FinalTestBlock,
  flashcards: FlashcardsBlock,
  summary: SummaryBlock
};

// Tab label + icon per block type (EFIKO 2.0 tabbed AI response — R1b).
const TAB = {
  text: { icon: '📄', label: 'Text' },
  whiteboard: { icon: '🖼️', label: 'Whiteboard' },
  video: { icon: '📺', label: 'Video' },
  voice: { icon: '🔊', label: 'Voice' },
  quiz: { icon: '✅', label: 'Quiz' },
  finalTest: { icon: '🎓', label: 'Final Test' },
  flashcards: { icon: '🃏', label: 'Flashcards' },
  summary: { icon: '📌', label: 'Summary' }
};

export default function CapsuleView({ capsule }) {
  const { meta } = capsule;
  // One tab per renderable block (drops unknown/empty voice placeholders).
  const tabs = capsule.blocks
    .map((block, i) => ({ i, type: block.type, block }))
    .filter((t) => RENDERERS[t.type]);
  const defaultTab = () => { const ti = tabs.findIndex((t) => t.type === 'text'); return ti >= 0 ? ti : 0; };
  const [active, setActive] = useState(defaultTab);

  // Mark started (signed-in only) and reset to the first tab when a new lesson opens.
  useEffect(() => {
    reportProgress({ university: meta?.university, course: meta?.course, event: 'opened' });
    setActive(defaultTab());
  }, [capsule.capsuleId]); // eslint-disable-line react-hooks/exhaustive-deps

  const current = tabs[active] || tabs[0];
  const Renderer = current ? RENDERERS[current.type] : null;

  return (
    <article className="capsule">
      <header className="capsule-header">
        <span className="badge">{meta.university} · {meta.course}</span>
        <h1>{meta.topic}</h1>
        <p className="capsule-sub">
          Capsule {meta.sequence} · {meta.durationMin} min · {capsule.totalSizeKB} KB
        </p>
      </header>

      <div className="capsule-tabs" role="tablist" aria-label="Lesson formats">
        {tabs.map((t, idx) => (
          <button
            key={idx} role="tab" aria-selected={idx === active}
            className={`capsule-tab ${idx === active ? 'on' : ''}`}
            onClick={() => setActive(idx)}
          >
            <span aria-hidden="true">{(TAB[t.type] || {}).icon}</span> {(TAB[t.type] || {}).label || t.type}
          </button>
        ))}
      </div>

      <div className="capsule-panel" role="tabpanel">
        {Renderer ? <Renderer block={current.block} capsule={capsule} /> : <p className="lib-sub">Nothing to show.</p>}
      </div>
    </article>
  );
}
