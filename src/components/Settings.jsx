// EFIKO — Settings / account hub. For signed-in learners it connects the data we already
// have — account, AI credits, learning stats (XP/level/streak), certificates — into one
// place, with quick links to the sections that manage them. Guests get a sign-in prompt.
import { useEffect, useState } from 'react';
import { fetchCredits } from '../aiClient.js';
import { fetchGamifyStats } from '../gamify.js';
import { fetchMyCertificates } from '../certificates.js';
import { fetchReferral, inviteLink } from '../referral.js';
import { updateProfile } from '../auth.js';
import { segmentLabel } from '../segments.js';
import ShareButton from './ShareButton.jsx';
import { MODES, MODE_LABELS, usePerfMode } from '../perfMode.js';

const PERF_DESC = {
  full: 'Everything on — rich visuals, animation and media. Best on Wi-Fi or a fast connection.',
  smart: 'Efiko adapts to your connection and device automatically.',
  lite: 'Text-first and data-light — minimal animation and media. Best on slow or costly data.'
};

// Settings → Data & Performance. Device-level, so it works for guests too.
function PerfModeCard() {
  const { mode, effective, setMode, constrained } = usePerfMode();
  return (
    <section className="set-card set-perf">
      <h3>📶 Data &amp; Performance</h3>
      <div className="perf-seg" role="group" aria-label="Performance mode">
        {MODES.map((m) => (
          <button key={m} type="button" className={`perf-opt${mode === m ? ' on' : ''}`} aria-pressed={mode === m} onClick={() => setMode(m)}>
            {MODE_LABELS[m]}
          </button>
        ))}
      </div>
      <p className="set-sub">
        {PERF_DESC[mode]}
        {mode === 'smart' && <> Right now: <strong>{MODE_LABELS[effective]}</strong>{constrained ? ' — saving data' : ''}.</>}
      </p>
    </section>
  );
}

export default function Settings({ user, onSignOut, onSignIn, onGoSection, onUserUpdate, onOpenFaq }) {
  const [credits, setCredits] = useState(null);
  const [stats, setStats] = useState(null);
  const [certs, setCerts] = useState(null);
  const [ref, setRef] = useState(null);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(user?.name || '');
  const [savingName, setSavingName] = useState(false);
  const [joinCode, setJoinCode] = useState('');
  const [joinMsg, setJoinMsg] = useState(null);
  const [emailOn, setEmailOn] = useState(!(user?.emailOptOut));
  const [savingEmail, setSavingEmail] = useState(false);

  async function toggleEmail() {
    const next = !emailOn; setEmailOn(next); setSavingEmail(true);
    try {
      const gw = import.meta.env.VITE_GATEWAY || 'http://localhost:4100';
      await fetch(`${gw}/me/email-prefs`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('efiko-user-token') || ''}` }, body: JSON.stringify({ optOut: !next }) });
    } catch { setEmailOn(!next); /* revert on failure */ } finally { setSavingEmail(false); }
  }

  async function joinInstitution() {
    const code = joinCode.trim();
    if (!code) return;
    setJoinMsg(null);
    try {
      const gw = import.meta.env.VITE_GATEWAY || 'http://localhost:4100';
      const r = await fetch(`${gw}/institution/join`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('efiko-user-token') || ''}` }, body: JSON.stringify({ code }) });
      const d = await r.json().catch(() => ({}));
      setJoinMsg(r.ok ? `✓ Joined ${d.institution || 'your institution'}.` : (d.error || 'Could not join.'));
      if (r.ok) setJoinCode('');
    } catch { setJoinMsg('Could not join — check your connection.'); }
  }

  async function saveName() {
    const n = name.trim();
    if (!n || n === user.name) { setEditing(false); return; }
    setSavingName(true);
    try { const u = await updateProfile({ name: n }); onUserUpdate?.(u); setEditing(false); }
    catch { /* keep editing on failure */ } finally { setSavingName(false); }
  }

  useEffect(() => {
    if (!user) return;
    fetchCredits().then(setCredits);
    fetchGamifyStats().then(setStats);
    fetchMyCertificates().then((c) => setCerts(c.length));
    fetchReferral().then(setRef);
    const refresh = () => { fetchCredits().then(setCredits); fetchGamifyStats().then(setStats); fetchReferral().then(setRef); };
    window.addEventListener('efiko-ai-used', refresh);
    window.addEventListener('efiko-progress', refresh);
    return () => { window.removeEventListener('efiko-ai-used', refresh); window.removeEventListener('efiko-progress', refresh); };
  }, [user]);

  if (!user) {
    return (
      <div className="settings-page">
        <h2 className="set-h">⚙️ Settings</h2>
        <p className="lib-sub">You're browsing as a guest. <button className="footer-link" onClick={onSignIn}>Sign in</button> to save your progress, credits and certificates across devices.</p>
        <div className="set-grid"><PerfModeCard /></div>
      </div>
    );
  }

  const tier = credits?.tier || 'free';
  return (
    <div className="settings-page">
      <h2 className="set-h">⚙️ Settings</h2>

      {ref?.code && (
        <section className="set-card set-invite">
          <h3>🎁 Invite friends, earn XP</h3>
          <p className="set-sub">Share EFIKO — when a friend joins with your link, you earn {ref.xpPerReferral || 40} XP and a badge.</p>
          <div className="set-invite-row">
            <input className="ask-input set-invite-link" readOnly value={inviteLink(ref.code)} onFocus={(e) => e.target.select()} aria-label="Your invite link" />
            <ShareButton url={inviteLink(ref.code)} title="Learn on EFIKO" label="Share invite"
              message="Join me on EFIKO — free courses, an AI tutor and real certificates. Learn anywhere, understand everything:" />
          </div>
          <p className="set-sub">{ref.count > 0 ? `🎉 ${ref.count} friend${ref.count !== 1 ? 's' : ''} joined via your link.` : 'No friends yet — share your link to get started.'}</p>
        </section>
      )}

      <div className="set-grid">
        <section className="set-card set-account">
          <div className="set-avatar">{(user.name || '?').slice(0, 1).toUpperCase()}</div>
          <div className="set-account-body">
            {editing ? (
              <div className="set-name-edit">
                <input className="ask-input" value={name} onChange={(e) => setName(e.target.value)} disabled={savingName} aria-label="Your name" maxLength={80} />
                <button className="set-name-save" onClick={saveName} disabled={savingName}>{savingName ? '…' : 'Save'}</button>
                <button className="set-name-cancel" onClick={() => { setName(user.name); setEditing(false); }} disabled={savingName}>Cancel</button>
              </div>
            ) : (
              <strong className="set-name-row">{user.name} <button className="set-name-edit-btn" onClick={() => setEditing(true)} aria-label="Edit name">✏️</button></strong>
            )}
            <span>{user.email}</span>
            <span className="set-badges">
              {user.segment && <span className="set-seg-badge">{segmentLabel(user.segment)}</span>}
              <span className="set-tier">{tier} plan</span>
            </span>
          </div>
        </section>

        <button className="set-card set-link" onClick={() => onGoSection('credits')}>
          <h3>⚡ Efiko Credits</h3>
          {credits
            ? <><p className="set-big">{(credits.balance ?? 0).toLocaleString()}<em> / {(credits.allocation ?? credits.dailyGrant ?? 0).toLocaleString()} monthly</em></p><p className="set-sub">Refreshes monthly with your {tier} plan. View wallet & usage →</p></>
            : <p className="set-sub">View your credits →</p>}
        </button>

        <section className="set-card">
          <h3>🎮 Learning</h3>
          {stats
            ? <><p className="set-big">Level {stats.level}<em> · {stats.xp} XP</em></p><p className="set-sub">🔥 {stats.streak}-day streak · {(stats.badges || []).length} badge{(stats.badges || []).length !== 1 ? 's' : ''}</p></>
            : <p className="set-sub">Start learning to earn XP.</p>}
        </section>

        <button className="set-card set-link" onClick={() => onGoSection('certificates')}>
          <h3>🎓 Certificates</h3>
          <p className="set-big">{certs ?? '—'}</p>
          <p className="set-sub">View & verify your certificates →</p>
        </button>

        <button className="set-card set-link" onClick={() => onGoSection('pricing')}>
          <h3>💳 Subscription & plans</h3>
          <p className="set-sub">You're on the <strong>{tier}</strong> plan. See plans & upgrade →</p>
        </button>

        <button className="set-card set-link" onClick={() => onGoSection('library')}>
          <h3>📥 Offline & downloads</h3>
          <p className="set-sub">Manage downloaded lessons for offline learning →</p>
        </button>

        <PerfModeCard />

        <section className="set-card">
          <h3>🏫 Join your institution</h3>
          <p className="set-sub">Got a code from your school or university? Enter it to unlock their courses.</p>
          <div className="set-join-row">
            <input className="ask-input" placeholder="INSTITUTION CODE" value={joinCode} onChange={(e) => setJoinCode(e.target.value)} aria-label="Institution code" />
            <button className="set-name-save" onClick={joinInstitution} disabled={!joinCode.trim()}>Join</button>
          </div>
          {joinMsg && <p className="set-sub">{joinMsg}</p>}
        </section>

        <section className="set-card">
          <h3>✉️ Email preferences</h3>
          <p className="set-sub">Occasional emails from Efiko — a welcome, course-completion certificates, and the odd nudge to keep learning. No spam.</p>
          <label className="set-toggle">
            <input type="checkbox" checked={emailOn} onChange={toggleEmail} disabled={savingEmail} />
            <span>{emailOn ? 'Emails on' : 'Emails off'}</span>
          </label>
        </section>

        <section className="set-card">
          <h3>💬 Help & support</h3>
          <p className="set-sub">Questions or a problem? We're here to help.</p>
          {onOpenFaq && <button className="course-open set-faq-btn" onClick={() => onOpenFaq('learner')}>Browse FAQs & contact support</button>}
          <p className="set-sub"><a className="footer-link" href="mailto:support@efikolearn.online">support@efikolearn.online</a></p>
          <p className="set-sub"><a className="footer-link" href="/about/">About Efiko</a> · <a className="footer-link" href="/privacy/">Privacy</a> · <a className="footer-link" href="/faq/">FAQ</a></p>
        </section>
      </div>

      <div className="set-actions">
        <button className="course-share-btn" onClick={onSignOut}>Sign out</button>
      </div>
      <p className="set-ver">Efiko · Learn Anywhere. Understand Everything.</p>
    </div>
  );
}
