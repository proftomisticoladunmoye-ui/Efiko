// EFIKO — Achievements & Certificates (brand mockup panel 8). One place for the learner's
// earned recognition: badges, streak and level on the Achievements tab; verifiable certificates
// on the Certificates tab. All from real data (gamification + issued certificates).
import { useEffect, useState } from 'react';
import { fetchGamifyStats } from '../gamify.js';
import { fetchMyCertificates } from '../certificates.js';
import Certificates from './Certificates.jsx';

export default function Achievements() {
  const [tab, setTab] = useState('achievements');
  const [s, setS] = useState(null);
  const [certCount, setCertCount] = useState(0);

  useEffect(() => {
    const load = () => { fetchGamifyStats().then(setS); fetchMyCertificates().then((c) => setCertCount(c.length)); };
    load();
    window.addEventListener('efiko-progress', load);
    return () => window.removeEventListener('efiko-progress', load);
  }, []);

  const pct = s?.xpForLevel ? Math.min(100, Math.round((s.xpIntoLevel / s.xpForLevel) * 100)) : 0;

  return (
    <div className="ach">
      <div className="section-head"><h2>🏆 Achievements</h2><p className="lib-sub">Your badges, streak and certificates — earned through real learning.</p></div>

      <div className="ach-tabs" role="tablist">
        <button className={`ach-tab${tab === 'achievements' ? ' on' : ''}`} role="tab" aria-selected={tab === 'achievements'} onClick={() => setTab('achievements')}>Achievements</button>
        <button className={`ach-tab${tab === 'certificates' ? ' on' : ''}`} role="tab" aria-selected={tab === 'certificates'} onClick={() => setTab('certificates')}>Certificates</button>
      </div>

      {tab === 'achievements' ? (
        <>
          <div className="ach-stats">
            <div className="ach-stat"><span className="ach-stat-ico">🎓</span><span className="ach-stat-n">{certCount}</span><span className="ach-stat-l">Certificate{certCount !== 1 ? 's' : ''} earned</span></div>
            <div className="ach-stat"><span className="ach-stat-ico">🔥</span><span className="ach-stat-n">{s?.streak ?? 0}</span><span className="ach-stat-l">Day streak</span></div>
            <div className="ach-stat"><span className="ach-stat-ico">⭐</span><span className="ach-stat-n">{s?.level ?? 1}</span><span className="ach-stat-l">Level · {s?.xp ?? 0} XP</span></div>
          </div>

          {s && (
            <div className="ach-xp">
              <div className="ach-xp-head"><strong>Level {s.level}</strong><span>{s.xpToNext} XP to level {s.level + 1}</span></div>
              <div className="gs-bar"><span style={{ width: `${pct}%` }} /></div>
            </div>
          )}

          <h3 className="ach-h3">Badges</h3>
          {s && s.badges.length > 0 ? (
            <div className="ach-badges">
              {s.badges.map((b) => (
                <div key={b.id} className="ach-badge"><span className="ach-badge-ico">{b.icon}</span><span className="ach-badge-lbl">{b.label}</span></div>
              ))}
            </div>
          ) : (
            <p className="studio-sub">No badges yet — complete a lesson, pass a quiz or keep a daily streak to earn your first.</p>
          )}
        </>
      ) : (
        <Certificates />
      )}
    </div>
  );
}
