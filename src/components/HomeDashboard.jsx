// EFIKO — Home dashboard. Answers "what's next?" at a glance and shows the learner's real
// progress: KPI tiles, Continue Learning, daily goals, recommended courses, classes. Every
// figure comes from the learner's own data (enrolments, progress, certificates) — nothing is
// hardcoded. Visitors get a lighter, sign-in-nudging version.
import { useEffect, useState } from 'react';
import { listCapsules } from '../storage/capsuleStore.js';
import { fetchCourses } from '../courses.js';
import { fetchMyClasses } from '../enrol.js';
import { fetchProgress } from '../progress.js';
import { fetchMyCertificates } from '../certificates.js';
import { fetchPublicStats, niceCount } from '../stats.js';
import ExamReadiness from './ExamReadiness.jsx';
import GameStats from './GameStats.jsx';
import DailyGoals from './DailyGoals.jsx';

export default function HomeDashboard({ user, readiness, enrolledIds = [], onOpenCapsule, onGoSection, onOpenThinkSpace, onSignIn }) {
  const [recent, setRecent] = useState(null);
  const [allCourses, setAllCourses] = useState([]);
  const [classes, setClasses] = useState([]);
  const [stats, setStats] = useState(null);
  const [progress, setProgress] = useState([]);
  const [certCount, setCertCount] = useState(0);

  useEffect(() => { fetchPublicStats().then(setStats); }, []);

  // Last-viewed lesson (client-side; works offline).
  useEffect(() => {
    (async () => {
      try {
        const caps = await listCapsules();
        const viewed = caps.filter((c) => c.lastViewedAt).sort((a, b) => b.lastViewedAt - a.lastViewedAt);
        setRecent(viewed[0] || null);
      } catch { /* no IndexedDB */ }
    })();
  }, []);

  // Signed-in data: courses, classes, progress, certificates.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!user) { setAllCourses([]); setClasses([]); setProgress([]); setCertCount(0); return; }
      const [all, cls, prog, certs] = await Promise.all([
        fetchCourses(), fetchMyClasses(), fetchProgress(), fetchMyCertificates()
      ]);
      if (cancelled) return;
      setAllCourses(all); setClasses(cls); setProgress(prog); setCertCount(certs.length);
    })();
    return () => { cancelled = true; };
  }, [user, enrolledIds]);

  const first = user ? user.name.split(' ')[0] : null;
  const hour = new Date().getHours();
  const partOfDay = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  // --- Real KPIs ---
  const enrolledSet = new Set(enrolledIds);
  const enrolled = allCourses.filter((c) => enrolledSet.has(c.courseId));
  const completedCount = progress.filter((p) => p.completed).length;
  const quizzes = progress.reduce((n, p) => n + (p.attempts || 0), 0);
  const progDenom = enrolledIds.length || progress.length;
  const overallPct = progDenom ? Math.round((completedCount / progDenom) * 100) : 0;
  const recommended = allCourses.filter((c) => !enrolledSet.has(c.courseId)).slice(0, 3);

  const KPIS = [
    { icon: '📘', n: enrolledIds.length, l: enrolledIds.length === 1 ? 'Course' : 'Courses', to: 'courses' },
    { icon: '📈', n: `${overallPct}%`, l: 'Overall progress', to: 'courses' },
    { icon: '✅', n: quizzes, l: quizzes === 1 ? 'Quiz taken' : 'Quizzes taken', to: 'assessments' },
    { icon: '🎓', n: certCount, l: certCount === 1 ? 'Certificate' : 'Certificates', to: 'certificates' }
  ];

  return (
    <div className="home-dash">
      <div className="efiko-greeting">
        {user
          ? <><h2>{partOfDay}, {first}! 👋</h2><p>Ready to learn, practise and make progress today?</p></>
          : <><h2>Learn anything, anywhere — even offline.</h2><p>Ask EFIKO AI above, or explore courses. <button className="footer-link" onClick={onSignIn}>Sign in</button> to save your progress.</p></>}
      </div>

      {user && (
        <div className="dash-kpis">
          {KPIS.map((k) => (
            <button key={k.l} className="dash-kpi" onClick={() => onGoSection(k.to)}>
              <span className="dash-kpi-ico" aria-hidden="true">{k.icon}</span>
              <span className="dash-kpi-n">{k.n}</span>
              <span className="dash-kpi-l">{k.l}</span>
            </button>
          ))}
        </div>
      )}

      {!user && stats?.learners >= 5 && (
        <p className="home-social">🎓 <strong>{niceCount(stats.learners)}</strong> learners on Efiko{stats.certificates >= 5 ? <> · <strong>{niceCount(stats.certificates)}</strong> certificates earned</> : null}</p>
      )}

      <div className="dash-grid">
        {recent && (
          <button className="dash-card dash-continue" onClick={() => onOpenCapsule(recent.capsuleId)}>
            <span className="dash-kicker">▶ Continue learning</span>
            <strong>{recent.meta?.topic}</strong>
            <em>{recent.meta?.university} · {recent.meta?.course}</em>
          </button>
        )}
        <button className="dash-card" onClick={() => onGoSection('learn')}>
          <span className="dash-kicker">✦ Ask &amp; Learn</span>
          <strong>Ask EFIKO AI</strong>
          <em>Any topic, instantly</em>
        </button>
        <button className="dash-card" onClick={() => onGoSection('courses')}>
          <span className="dash-kicker">📚 Explore</span>
          <strong>Browse courses</strong>
          <em>Adaptive lessons &amp; certificates</em>
        </button>
        <button className="dash-card" onClick={() => (onOpenThinkSpace ? onOpenThinkSpace() : onGoSection('thinkspace'))}>
          <span className="dash-kicker">🧠 ThinkSpace</span>
          <strong>{user ? 'Resume a discussion' : 'Try ThinkSpace'}</strong>
          <em>Your AI workspace that remembers</em>
        </button>
      </div>

      {user && <div className="dash-two"><DailyGoals /><GameStats /></div>}

      {recommended.length > 0 && (
        <section className="dash-section">
          <div className="dash-section-head"><h3>Recommended for you</h3><button className="dash-see" onClick={() => onGoSection('courses')}>See all →</button></div>
          <div className="dash-rec-grid">
            {recommended.map((c) => (
              <button key={c.courseId} className="dash-rec" onClick={() => onGoSection('courses')}>
                <span className="dash-rec-ico" aria-hidden="true">▶</span>
                <strong>{c.title}</strong>
                <em>{c.lessonCount} lesson{c.lessonCount !== 1 ? 's' : ''}{c.hasAdaptive ? ' · ✨ adaptive' : ''}</em>
              </button>
            ))}
          </div>
        </section>
      )}

      <ExamReadiness readiness={readiness} />

      {classes.length > 0 && (
        <section className="dash-section">
          <h3>My classes</h3>
          <div className="dash-list">
            {classes.map((c) => (
              <button key={c.cohortId} className="dash-row" onClick={() => onGoSection('courses')}>
                <span>👥 {c.title}</span><em>code {c.code}</em>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
