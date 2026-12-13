// EFIKO ALWE — lesson player (Batch 3): walks the full arc (Intro → scenes → mini-quiz
// → reflection → summary → final quiz) with Prev/Next, jump-to-scene outline, replay
// scene, bookmarks, and continue-from-last-position. Scene playback lives in SceneNode.
import { useEffect, useMemo, useReducer, useRef, useState, type ReactElement } from 'react';
import type { LessonPackage, LearningMode, Bookmark } from '../types';
import { LessonController } from '../engine/LessonController';
import { savePackage, getPackage, getProgress, saveProgress, getClip, saveClip } from '../store/PackageStore';
import { clipKeyOf } from '../engine/VoiceSync';
import { fetchSegmentAudio } from '../net/voice';
import { AnalyticsRecorder } from '../engine/AnalyticsRecorder';
import { diagnose, type TutorInsight } from '../engine/CognitiveTutor';
import { reportProgress } from '../../progress.js';
import type { QuizResult } from './QuizNode';
import SceneNode from './SceneNode';
import ModeSwitch from './ModeSwitch';
import TutorNudge from './TutorNudge';
import NodeCard from './NodeCard';
import QuizNode from './QuizNode';
import LessonOutline from './LessonOutline';

const GATEWAY = (import.meta.env.VITE_GATEWAY as string) || 'http://localhost:4100';

async function fetchJsonOk(urlStr: string): Promise<LessonPackage | null> {
  try {
    const res = await fetch(urlStr);
    if (!res.ok) return null;
    const pkg = (await res.json()) as LessonPackage;
    return pkg?.manifest?.lessonId ? pkg : null;
  } catch { return null; }
}

async function loadPackage(lessonId: string): Promise<LessonPackage> {
  const stored = await getPackage(lessonId);
  if (stored) return stored;
  // Static bundled lessons (e.g. the sample) first, then gateway-published lessons.
  const pkg = (await fetchJsonOk(`/alwe/${lessonId}.json`)) || (await fetchJsonOk(`${GATEWAY}/alwe/lesson/${encodeURIComponent(lessonId)}`));
  if (!pkg) throw new Error(`Lesson "${lessonId}" not found`);
  await savePackage(pkg, { pinned: true });
  return pkg;
}

export default function AlwenPlayer({ lessonId, onExit }: { lessonId: string; onExit?: () => void }): ReactElement {
  const [pkg, setPkg] = useState<LessonPackage | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [, bump] = useReducer((n: number) => n + 1, 0);

  const [index, setIndex] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [mode, setMode] = useState<LearningMode>('normal');
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [resume, setResume] = useState<{ index: number; elapsedMs: number } | null>(null);
  const [resumeConsumedAt, setResumeConsumedAt] = useState(-1);
  const [epoch, setEpoch] = useState(0); // bumped on every navigation to force a fresh SceneNode
  const [coachOpen, setCoachOpen] = useState(false);
  const [coachInsights, setCoachInsights] = useState<TutorInsight[]>([]);

  // Offline voice pack: clipKey → object URL of the stored Opus blob.
  const [clipUrls, setClipUrls] = useState<Map<string, string>>(new Map());
  const [voiceCount, setVoiceCount] = useState({ have: 0, total: 0 });
  const [downloading, setDownloading] = useState(false);
  const [dlProgress, setDlProgress] = useState(0);
  const [dlError, setDlError] = useState<string | null>(null);

  const ctrl = useMemo(() => (pkg ? new LessonController(pkg) : null), [pkg]);
  const analytics = useRef<AnalyticsRecorder | null>(null);

  // Free clip object URLs when the player unmounts (avoid leaks on low-end devices).
  const clipUrlsRef = useRef(clipUrls);
  clipUrlsRef.current = clipUrls;
  useEffect(() => () => clipUrlsRef.current.forEach((u) => URL.revokeObjectURL(u)), []);

  const allSegments = useMemo(() => (pkg ? pkg.scenes.flatMap((s) => s.segments) : []), [pkg]);

  // Build object URLs for any clips already stored offline; report have/total.
  async function loadClips(p: LessonPackage): Promise<void> {
    const segs = p.scenes.flatMap((s) => s.segments);
    const map = new Map<string, string>();
    for (const seg of segs) {
      const key = clipKeyOf(seg);
      const clip = await getClip(p.manifest.lessonId, key);
      if (clip) map.set(key, URL.createObjectURL(clip.blob));
    }
    setClipUrls((old) => { old.forEach((u) => URL.revokeObjectURL(u)); return map; });
    setVoiceCount({ have: map.size, total: segs.length });
  }

  async function downloadVoice(): Promise<void> {
    if (!pkg) return;
    setDownloading(true); setDlError(null); setDlProgress(0);
    try {
      let done = 0;
      for (const seg of allSegments) {
        const key = clipKeyOf(seg);
        const existing = await getClip(pkg.manifest.lessonId, key);
        if (!existing && seg.text) {
          const blob = await fetchSegmentAudio(seg.text);
          await saveClip(pkg.manifest.lessonId, key, blob, blob.type || 'audio/ogg');
        }
        done += 1; setDlProgress(Math.round((done / allSegments.length) * 100));
      }
      await loadClips(pkg);
    } catch (e) {
      setDlError((e as Error).message);
    } finally {
      setDownloading(false);
    }
  }

  // Narration default: ON for every lesson unless the lecturer switched it off in the Studio.
  const voiceOn = (pkg?.manifest.voice ?? 'on') !== 'off';
  const fetchingRef = useRef<Set<string>>(new Set());

  // Auto-narration: when voice is on and the device is online, lazily fetch the CURRENT scene's
  // narration (2-3 short clips) so it just plays — no manual download step. Clips are cached, so
  // each is synthesized once; offline learners use the full "Download voice" pack. Fetching only
  // the scene in view keeps data use low. Failures stay silent — captions still carry the scene.
  useEffect(() => {
    if (!pkg || !ctrl || !voiceOn || !navigator.onLine) return;
    const n = ctrl.arc[index];
    const sc = n?.sceneId ? pkg.scenes.find((s) => s.id === n.sceneId) : null;
    if (!sc) return;
    let cancelled = false;
    (async () => {
      for (const seg of sc.segments) {
        const key = clipKeyOf(seg);
        if (!seg.text || clipUrlsRef.current.has(key) || fetchingRef.current.has(key)) continue;
        fetchingRef.current.add(key);
        try {
          let clip = await getClip(pkg.manifest.lessonId, key);
          if (!clip) {
            const blob = await fetchSegmentAudio(seg.text);
            await saveClip(pkg.manifest.lessonId, key, blob, blob.type || 'audio/ogg');
            clip = await getClip(pkg.manifest.lessonId, key);
          }
          if (clip && !cancelled) {
            const u = URL.createObjectURL(clip.blob);
            setClipUrls((old) => { if (old.has(key)) { URL.revokeObjectURL(u); return old; } const m = new Map(old); m.set(key, u); return m; });
            setVoiceCount((v) => ({ total: v.total, have: Math.min(v.have + 1, v.total || v.have + 1) }));
          }
        } catch { /* silent — narration is an enhancement, not a requirement */ }
        finally { fetchingRef.current.delete(key); }
      }
    })();
    return () => { cancelled = true; };
  }, [index, pkg, ctrl, voiceOn]);

  // Load package, then restore any saved progress (offer to resume).
  useEffect(() => {
    let cancelled = false;
    loadPackage(lessonId).then(async (p) => {
      if (cancelled) return;
      setPkg(p);
      setMode(p.manifest.defaultMode || 'normal');
      reportProgress({ university: p.manifest.meta.university, course: p.manifest.meta.course, event: 'opened' });
      analytics.current = await AnalyticsRecorder.load(lessonId);
      await loadClips(p);
      const prog = await getProgress(lessonId);
      if (cancelled) return;
      if (prog) {
        setSpeed(prog.speed || 1);
        if (prog.mode) setMode(prog.mode);
        setBookmarks(prog.bookmarks || []);
        if (prog.lastNodeIndex > 0 || prog.lastElapsedMs > 0) setResume({ index: prog.lastNodeIndex, elapsedMs: prog.lastElapsedMs });
      }
    }).catch((e) => !cancelled && setErr(e.message));
    return () => { cancelled = true; };
  }, [lessonId]);

  function persist(elapsedMs: number, marks = bookmarks): void {
    if (!ctrl) return;
    void saveProgress(ctrl.toProgress(lessonId, { elapsedMs, speed, mode, bookmarks: marks }));
  }

  function go(i: number): void {
    if (!ctrl) return;
    ctrl.goTo(i);
    setIndex(ctrl.index);
    setEpoch((e) => e + 1);
    setOutlineOpen(false);
    persist(0);
  }
  function next(): void {
    if (!ctrl) return;
    const sc = ctrl.sceneOf();
    if (sc) ctrl.markCompleted(sc.id);
    go(ctrl.index + 1);
  }

  // Adaptive replay: jump straight back to the scene that taught a missed concept.
  function replayScene(sceneId: string): void {
    if (!ctrl) return;
    analytics.current?.recordReplay(sceneId);
    analytics.current?.recordHelp();
    const i = ctrl.arc.findIndex((n) => n.sceneId === sceneId);
    if (i >= 0) { setResume({ index: i, elapsedMs: 0 }); go(i); }
  }
  function handleCheckResult(_sceneId: string, correct: boolean, conceptTags: string[]): void {
    analytics.current?.recordQuiz(conceptTags, correct);
  }
  function handleQuizComplete(r: QuizResult): void {
    r.results.forEach((x) => analytics.current?.recordQuiz(x.conceptTags, x.correct));
    if (pkg) reportProgress({ university: pkg.manifest.meta.university, course: pkg.manifest.meta.course, event: 'quiz', score: r.correct, total: r.total });
    openCoach(); // personalised guidance after every assessment
  }
  function openCoach(): void {
    if (!pkg) return;
    setCoachInsights(diagnose(analytics.current?.data, pkg));
    setCoachOpen(true);
  }

  function addBookmark(sceneId: string, atMs: number): void {
    const marks = [...bookmarks, { sceneId, atMs }];
    setBookmarks(marks);
    persist(atMs, marks);
  }
  function jumpToBookmark(b: Bookmark): void {
    if (!ctrl) return;
    const i = ctrl.arc.findIndex((n) => n.sceneId === b.sceneId);
    if (i >= 0) { setResume({ index: i, elapsedMs: b.atMs }); go(i); }
  }

  if (err) return <div className="alwe-player"><button className="back" onClick={onExit}>← Back</button><p className="error">{err}</p></div>;
  if (!pkg || !ctrl) return <div className="alwe-player"><p className="alwe-loading">Loading lesson…</p></div>;

  // Resume banner (shown until the learner chooses).
  if (resume && index === 0 && resumeConsumedAt === -1) {
    const node = ctrl.arc[resume.index];
    const label = LessonController.labelFor(node, ctrl.sceneOf(node)?.title);
    return (
      <div className="alwe-player">
        <div className="alwe-topbar"><button className="back" onClick={onExit}>← Exit</button>
          <div className="alwe-titles"><strong>{pkg.manifest.meta.topic}</strong><span>{pkg.manifest.meta.course}</span></div></div>
        <div className="alwe-resume">
          <p>Welcome back. Continue from <strong>{label}</strong>?</p>
          <div className="alwe-resume-actions">
            <button className="alwe-submit" onClick={() => { setResumeConsumedAt(resume.index); go(resume.index); }}>Continue</button>
            <button className="ghost" onClick={() => { setResume(null); setResumeConsumedAt(0); go(0); }}>Start over</button>
          </div>
        </div>
      </div>
    );
  }

  const node = ctrl.node;
  const scene = ctrl.sceneOf(node);
  const title = LessonController.labelFor(node, scene?.title);
  const initialElapsedMs = resume && resume.index === index ? resume.elapsedMs : 0;

  return (
    <div className="alwe-player">
      <div className="alwe-topbar">
        <button className="back" onClick={onExit}>← Exit</button>
        <div className="alwe-titles">
          <strong>{title}</strong>
          <span>{pkg.manifest.meta.course} · {pkg.manifest.meta.topic} · Step {index + 1} of {ctrl.count}</span>
        </div>
        <button className="alwe-outline-toggle" onClick={() => setOutlineOpen((o) => !o)} aria-expanded={outlineOpen}>☰ Scenes</button>
      </div>

      <div className="alwe-progress-dots" role="progressbar" aria-valuenow={index + 1} aria-valuemax={ctrl.count}>
        {ctrl.arc.map((_, i) => <span key={i} className={`dot ${i === index ? 'on' : i < index ? 'past' : ''}`} />)}
      </div>

      <div className="alwe-mode-row">
        <ModeSwitch mode={mode} onChange={setMode} />
        <button className="alwe-coach-btn" onClick={() => (coachOpen ? setCoachOpen(false) : openCoach())} aria-expanded={coachOpen}>🎓 Study Coach</button>
      </div>

      {coachOpen && (
        <TutorNudge
          insights={coachInsights}
          topic={pkg.manifest.meta.topic}
          onReplayScene={(id) => { setCoachOpen(false); replayScene(id); }}
          onClose={() => setCoachOpen(false)}
          onHelp={() => analytics.current?.recordHelp()}
        />
      )}

      <div className="alwe-pack">
        {!voiceOn ? (
          <span className="alwe-pack-muted">🔇 Narration is off for this lesson — captions are shown instead.</span>
        ) : voiceCount.total > 0 && voiceCount.have >= voiceCount.total ? (
          <span className="alwe-pack-ready">🔊 Narration on · voice saved for offline</span>
        ) : downloading ? (
          <span className="alwe-pack-progress">Saving voice for offline… {dlProgress}%</span>
        ) : (
          <span className="alwe-pack-row">
            <span className="alwe-pack-ready">🔊 Narration on</span>
            <button className="alwe-pack-btn" onClick={downloadVoice} disabled={!navigator.onLine}>
              ⬇ Save voice for offline {voiceCount.total ? `(${voiceCount.have}/${voiceCount.total})` : ''}
            </button>
          </span>
        )}
        {dlError && <span className="alwe-pack-err">{dlError}</span>}
      </div>

      {outlineOpen && <LessonOutline ctrl={ctrl} currentIndex={index} onJump={go} />}

      {bookmarks.length > 0 && outlineOpen && (
        <div className="alwe-bookmarks">
          <span className="alwe-bookmarks-h">🔖 Bookmarks</span>
          {bookmarks.map((b, i) => (
            <button key={i} className="alwe-bookmark-chip" onClick={() => jumpToBookmark(b)}>
              {ctrl.pkg.scenes.find((s) => s.id === b.sceneId)?.title || b.sceneId} · {Math.round(b.atMs / 1000)}s
            </button>
          ))}
        </div>
      )}

      {scene ? (
        <SceneNode
          key={`${scene.id}:${epoch}`}
          scene={scene}
          initialElapsedMs={initialElapsedMs}
          autoPlay={!initialElapsedMs}
          speed={speed}
          onSpeedChange={setSpeed}
          onCompleted={(id) => { ctrl.markCompleted(id); analytics.current?.recordSceneCompleted(id); bump(); }}
          onPersist={(ms) => persist(ms)}
          onBookmark={addBookmark}
          onCheckResult={handleCheckResult}
          onReplayScene={replayScene}
          onHelp={() => analytics.current?.recordHelp()}
          clipUrlFor={voiceOn ? (key) => clipUrls.get(key) : undefined}
          mode={mode}
          topic={pkg.manifest.meta.topic}
        />
      ) : node.kind === 'miniQuiz' || node.kind === 'finalQuiz' ? (
        <QuizNode
          title={node.kind === 'finalQuiz' ? 'Final Quiz' : 'Mini Quiz'}
          quiz={node.quiz || []}
          pkg={pkg}
          onComplete={handleQuizComplete}
          onReplayScene={replayScene}
        />
      ) : (
        <NodeCard node={node} />
      )}

      <div className="alwe-nav">
        <button className="ghost" onClick={() => go(index - 1)} disabled={!ctrl.canPrev}>← Previous</button>
        {scene && <button className="ghost" onClick={() => { setResume({ index, elapsedMs: 0 }); go(index); }}>↺ Replay scene</button>}
        {ctrl.canNext
          ? <button className="alwe-next" onClick={next}>Next →</button>
          : <button className="alwe-next" onClick={() => { reportProgress({ university: pkg.manifest.meta.university, course: pkg.manifest.meta.course, event: 'completed' }); onExit?.(); }}>Finish ✓</button>}
      </div>
    </div>
  );
}
