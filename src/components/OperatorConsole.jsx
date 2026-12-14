// EFIKO — Platform Operator console (YOU, the owner). Reached at ?operator. A real
// email+password login (distinct from learner and institution logins) unlocks the owner
// dashboard: platform stats, the EFIKO Originals review/publish queue, course generation,
// creator payout approvals, and career-aggregation control. All actions hit operator-gated
// endpoints with the operator bearer token.
import { useState, useEffect, useCallback } from 'react';

const GATEWAY = import.meta.env.VITE_GATEWAY || 'http://localhost:4100';
// Operator-driven withdrawal transitions (excludes 'paid', which goes through the disbursement flow).
const WD_NEXT = { pending: ['under_review', 'rejected'], under_review: ['approved', 'rejected'], approved: ['processing', 'rejected'], processing: ['failed'] };
const WD_LABEL = { under_review: 'Review', approved: 'Approve', processing: 'Process', rejected: 'Reject', failed: 'Mark failed' };
const fmtMoney = (n, c) => `${c} ${Number(n || 0).toLocaleString()}`;
const TOKEN_KEY = 'efiko-operator-token';

const STATUS_LABEL = { draft: 'Draft', in_review: 'In review', published: 'Published', archived: 'Archived' };

export default function OperatorConsole({ onExit }) {
  const [token, setToken] = useState(() => localStorage.getItem(TOKEN_KEY) || '');
  const [operator, setOperator] = useState(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);

  const [tab, setTab] = useState('overview');
  const [stats, setStats] = useState(null);
  const [originals, setOriginals] = useState(null);
  const [payouts, setPayouts] = useState(null);
  const [payoutsLive, setPayoutsLive] = useState(false);
  const [note, setNote] = useState(null);
  const [gen, setGen] = useState({ topic: '', audience: 'African university students', hours: 2, level: 'beginner' });
  const [anns, setAnns] = useState([]);
  const [annForm, setAnnForm] = useState({ title: '', body: '', cta: '', ctaSection: 'market', audience: 'learner' });
  const [finance, setFinance] = useState(null);
  const [pendingWds, setPendingWds] = useState([]);
  const [cfg, setCfg] = useState({ platformPct: '', holdDays: '' });
  const [featurable, setFeaturable] = useState(null);
  const [featuredSel, setFeaturedSel] = useState([]); // [{kind,id}]

  const authed = useCallback((path, opts = {}) => fetch(`${GATEWAY}${path}`, {
    ...opts,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...(opts.headers || {}) }
  }), [token]);

  function logout() { localStorage.removeItem(TOKEN_KEY); setToken(''); setOperator(null); }

  const loadStats = useCallback(async () => {
    try { const r = await authed('/operator/stats'); if (r.ok) setStats(await r.json()); } catch { /* offline */ }
  }, [authed]);
  const loadOriginals = useCallback(async () => {
    try { const r = await authed('/admin/originals'); if (r.ok) setOriginals((await r.json()).courses || []); } catch { /* offline */ }
  }, [authed]);
  const loadPayouts = useCallback(async () => {
    try { const r = await authed('/operator/payouts'); if (r.ok) { const d = await r.json(); setPayouts(d.payouts || []); setPayoutsLive(!!d.live); } } catch { /* offline */ }
  }, [authed]);
  const loadAnns = useCallback(async () => {
    try { const r = await authed('/operator/announcements'); if (r.ok) setAnns((await r.json()).announcements || []); } catch { /* offline */ }
  }, [authed]);
  const loadFinance = useCallback(async () => {
    try { const r = await authed('/operator/finance'); if (r.ok) { const d = await r.json(); setFinance(d.finance); setPendingWds(d.pendingWithdrawals || []); setCfg({ platformPct: String(d.finance?.feePct ?? ''), holdDays: String(d.finance?.holdDays ?? '') }); } } catch { /* offline */ }
  }, [authed]);
  const loadFeatured = useCallback(async () => {
    try {
      const [a, b] = await Promise.all([authed('/operator/featurable'), authed('/operator/featured')]);
      if (a.ok) setFeaturable(await a.json());
      if (b.ok) setFeaturedSel((await b.json()).items || []);
    } catch { /* offline */ }
  }, [authed]);
  const isFeatured = (kind, id) => featuredSel.some((f) => f.kind === kind && f.id === id);
  const toggleFeatured = (kind, id) => setFeaturedSel((cur) => isFeatured(kind, id) ? cur.filter((f) => !(f.kind === kind && f.id === id)) : [...cur, { kind, id }]);
  async function saveFeatured() {
    setBusy(true); setNote(null);
    try { const r = await authed('/operator/featured', { method: 'POST', body: JSON.stringify({ items: featuredSel }) }); if (r.ok) { setFeaturedSel((await r.json()).items || []); setNote('✓ Featured list saved.'); } else setNote('Could not save.'); }
    catch { setNote('Could not save.'); } finally { setBusy(false); }
  }

  async function saveCfg(e) {
    e.preventDefault(); setBusy(true); setNote(null);
    try {
      await authed('/operator/revenue-share', { method: 'POST', body: JSON.stringify({ platformPct: Number(cfg.platformPct) }) });
      await authed('/operator/settlement', { method: 'POST', body: JSON.stringify({ holdDays: Number(cfg.holdDays) }) });
      await loadFinance(); setNote('✓ Finance settings saved.');
    } catch { setNote('⚠ Could not save settings.'); } finally { setBusy(false); }
  }
  async function wdTransition(id, status) {
    setNote(null);
    try { const r = await authed('/operator/withdrawals/transition', { method: 'POST', body: JSON.stringify({ id, status }) });
      if (r.ok) { await loadFinance(); setNote(`✓ Withdrawal → ${status.replace('_', ' ')}`); }
      else { const d = await r.json().catch(() => ({})); setNote(`⚠ ${d.error || 'failed'}`); }
    } catch { setNote('⚠ failed'); }
  }
  async function markWdPaid(w) {
    setNote(null);
    try { const r = await authed('/operator/payouts/mark-paid', { method: 'POST', body: JSON.stringify({ creatorId: w.ownerId, currency: w.currency }) });
      if (r.ok) { await loadFinance(); await loadPayouts(); setNote('✓ Marked paid.'); }
      else { const d = await r.json().catch(() => ({})); setNote(`⚠ ${d.error || 'failed'}`); }
    } catch { setNote('⚠ failed'); }
  }

  async function postAnn(e) {
    e.preventDefault();
    if (!annForm.title.trim()) return;
    setBusy(true); setNote(null);
    try {
      const r = await authed('/operator/announcements', { method: 'POST', body: JSON.stringify(annForm) });
      if (r.ok) { setAnnForm({ title: '', body: '', cta: '', ctaSection: 'market', audience: 'learner' }); setNote('✓ Announcement posted — learners will see it on next open.'); await loadAnns(); }
      else setNote('Could not post announcement.');
    } catch { setNote('Could not post announcement.'); } finally { setBusy(false); }
  }
  async function toggleAnn(id, active) { try { await authed('/operator/announcements/toggle', { method: 'POST', body: JSON.stringify({ id, active }) }); await loadAnns(); } catch { /* offline */ } }
  async function deleteAnn(id) { setAnns((a) => a.filter((x) => x.id !== id)); try { await authed('/operator/announcements/delete', { method: 'POST', body: JSON.stringify({ id }) }); } catch { /* offline */ } }

  // Validate the stored token on mount, then load the dashboard data.
  useEffect(() => {
    if (!token) return;
    (async () => {
      try {
        const r = await authed('/operator/me');
        if (!r.ok) { logout(); return; }
        setOperator((await r.json()).operator);
        loadStats(); loadOriginals(); loadPayouts(); loadAnns();
      } catch { /* gateway down */ }
    })();
  }, []); // eslint-disable-line

  // Load finance data when its tab is first opened.
  useEffect(() => { if (token && tab === 'finance' && !finance) loadFinance(); }, [token, tab]); // eslint-disable-line
  // Load featurable content when the Featured tab is first opened.
  useEffect(() => { if (token && tab === 'featured' && !featurable) loadFeatured(); }, [token, tab]); // eslint-disable-line

  async function login(e) {
    e.preventDefault();
    setErr(null); setBusy(true);
    try {
      const r = await fetch(`${GATEWAY}/operator/login`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'Login failed');
      localStorage.setItem(TOKEN_KEY, d.token);
      setToken(d.token); setOperator(d.operator);
      setEmail(''); setPassword('');
      // token state updates async; fetch with the fresh token directly
      const h = { 'Content-Type': 'application/json', Authorization: `Bearer ${d.token}` };
      fetch(`${GATEWAY}/operator/stats`, { headers: h }).then((x) => x.ok && x.json().then(setStats));
      fetch(`${GATEWAY}/admin/originals`, { headers: h }).then((x) => x.ok && x.json().then((j) => setOriginals(j.courses || [])));
      fetch(`${GATEWAY}/operator/payouts`, { headers: h }).then((x) => x.ok && x.json().then((j) => setPayouts(j.payouts || [])));
    } catch (e2) { setErr(e2.message); } finally { setBusy(false); }
  }

  async function setStatus(courseId, status) {
    setNote(null);
    try {
      const r = await authed(`/originals/${encodeURIComponent(courseId)}/status`, { method: 'POST', body: JSON.stringify({ status }) });
      if (!r.ok) { const d = await r.json().catch(() => ({})); throw new Error(d.error || 'Update failed'); }
      await loadOriginals(); await loadStats();
      setNote(`✓ ${courseId} → ${STATUS_LABEL[status] || status}`);
    } catch (e2) { setNote(`⚠ ${e2.message}`); }
  }

  async function generate(e) {
    e.preventDefault();
    if (!gen.topic.trim()) return;
    setBusy(true); setNote('Generating course — this can take a minute…');
    try {
      const r = await authed('/originals/generate', { method: 'POST', body: JSON.stringify({ ...gen, hours: Number(gen.hours) || 2 }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || d.detail || 'Generation failed');
      setNote(`✓ Created “${d.title}” (${d.sessionCount} sessions, ${d.status}). Review it below, then publish.`);
      setGen((g) => ({ ...g, topic: '' }));
      await loadOriginals(); await loadStats();
    } catch (e2) { setNote(`⚠ ${e2.message}`); } finally { setBusy(false); }
  }

  async function markPaid(p, transfer = false) {
    setNote(transfer ? `Sending ${p.currency} ${p.net} to ${p.creatorName}…` : null);
    try {
      const r = await authed('/operator/payouts/mark-paid', { method: 'POST', body: JSON.stringify({ creatorId: p.creatorId, currency: p.currency, transfer }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'Failed');
      setNote(transfer
        ? `✓ Transfer queued (${d.transfer?.status || 'processing'}) — ${p.currency} ${d.net} to ${p.creatorName}. Final status confirms via webhook.`
        : `✓ Marked ${d.paid} earning(s) paid (${p.currency} ${d.net}) for ${p.creatorName}.`);
      await loadPayouts(); await loadStats();
    } catch (e2) { setNote(`⚠ ${e2.message}`); }
  }

  async function runAggregation() {
    setNote('Fetching latest opportunities…');
    try {
      const r = await authed('/career/aggregate', { method: 'POST', body: '{}' });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'Aggregation failed');
      setNote(`✓ Aggregation ran. ${d.added || 0} new · ${d.total ?? '?'} in the pool.`);
      await loadStats();
    } catch (e2) { setNote(`⚠ ${e2.message}`); }
  }

  if (!operator) {
    return (
      <div className="admin op-console">
        <button className="back" onClick={onExit}>← Exit</button>
        <h2>🛠️ EFIKO Operator</h2>
        <form className="admin-form" onSubmit={login}>
          <p className="admin-sub">Platform owner sign-in. This is separate from learner and institution accounts.</p>
          <input className="ask-input" type="email" placeholder="Operator email" value={email} onChange={(e) => setEmail(e.target.value)} disabled={busy} />
          <input className="ask-input" type="password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} disabled={busy} />
          <button className="admin-btn" type="submit" disabled={busy || !email || !password}>{busy ? 'Signing in…' : 'Sign in'}</button>
          {err && <p className="error">{err}</p>}
          <p className="admin-sub op-hint">No operator account yet? Set <code>OPERATOR_EMAIL</code> + <code>OPERATOR_PASSWORD</code> in your Render env — the first operator is seeded on startup.</p>
        </form>
      </div>
    );
  }

  const reviewQueue = (originals || []).filter((c) => c.status !== 'published' && c.status !== 'archived');
  const published = (originals || []).filter((c) => c.status === 'published');

  return (
    <div className="admin op-console">
      <button className="back" onClick={onExit}>← Exit</button>
      <div className="op-topbar">
        <h2>🛠️ EFIKO Operator</h2>
        <span className="op-who">{operator.name} · <button className="ghost" onClick={logout}>Sign out</button></span>
      </div>

      <div className="op-tabs">
        {['overview', 'originals', 'featured', 'finance', 'payouts', 'announcements', 'careers'].map((t) => (
          <button key={t} className={`op-tab${tab === t ? ' active' : ''}`} onClick={() => setTab(t)}>
            {t === 'overview' ? 'Overview' : t === 'originals' ? `Originals${reviewQueue.length ? ` (${reviewQueue.length})` : ''}` : t === 'featured' ? 'Featured' : t === 'finance' ? 'Finance' : t === 'payouts' ? `Payouts${(payouts?.length) ? ` (${payouts.length})` : ''}` : t === 'announcements' ? 'Announcements' : 'Careers'}
          </button>
        ))}
      </div>

      {note && <p className="op-note">{note}</p>}

      {tab === 'overview' && (
        <div className="op-stats">
          {stats ? <>
            <Stat n={stats.users} label="Learners" />
            <Stat n={stats.certificates} label="Certificates issued" />
            <Stat n={stats.originals?.published} label="Originals published" />
            <Stat n={stats.originals?.review} label="Awaiting review" warn={stats.originals?.review > 0} />
            <Stat n={stats.opportunities} label="Opportunities live" />
            <Stat n={stats.listings} label="Marketplace listings" />
            <Stat n={stats.payoutsPending} label="Payouts pending" warn={stats.payoutsPending > 0} />
            <div className="op-stat">
              <strong className={stats.durableAccounts ? '' : 'op-bad'}>{stats.durableAccounts ? 'Durable' : 'Ephemeral'}</strong>
              <span>Account storage</span>
            </div>
          </> : <p className="admin-sub">Loading platform stats…</p>}
        </div>
      )}

      {tab === 'originals' && (
        <div className="op-section">
          <form className="op-gen" onSubmit={generate}>
            <h3>Generate a new Original</h3>
            <div className="op-gen-row">
              <input className="ask-input" placeholder="Topic (e.g. Introduction to Epidemiology)" value={gen.topic} onChange={(e) => setGen({ ...gen, topic: e.target.value })} disabled={busy} />
              <select className="ask-input op-sel" value={gen.level} onChange={(e) => setGen({ ...gen, level: e.target.value })} disabled={busy}>
                <option value="beginner">Beginner</option>
                <option value="intermediate">Intermediate</option>
                <option value="advanced">Advanced</option>
              </select>
              <input className="ask-input op-hours" type="number" min="1" max="8" value={gen.hours} onChange={(e) => setGen({ ...gen, hours: e.target.value })} disabled={busy} title="Estimated hours" />
              <button className="admin-btn" type="submit" disabled={busy || !gen.topic.trim()}>{busy ? 'Working…' : 'Generate'}</button>
            </div>
            <input className="ask-input" placeholder="Audience" value={gen.audience} onChange={(e) => setGen({ ...gen, audience: e.target.value })} disabled={busy} />
          </form>

          <h3>Review queue {reviewQueue.length ? `(${reviewQueue.length})` : ''}</h3>
          {originals === null ? <p className="admin-sub">Loading…</p>
            : reviewQueue.length === 0 ? <p className="admin-sub">Nothing awaiting review. 🎉</p>
              : reviewQueue.map((c) => (
                <div key={c.courseId} className="op-course">
                  <div>
                    <strong>{c.title}</strong>
                    <span className="op-meta">{STATUS_LABEL[c.status] || c.status} · {c.sessions?.length || c.sessionCount || 0} sessions</span>
                  </div>
                  <div className="op-course-actions">
                    <button className="admin-btn" onClick={() => setStatus(c.courseId, 'published')}>Publish</button>
                    {c.status === 'draft' && <button className="ghost" onClick={() => setStatus(c.courseId, 'in_review')}>Mark in review</button>}
                  </div>
                </div>
              ))}

          <h3>Published {published.length ? `(${published.length})` : ''}</h3>
          {published.map((c) => (
            <div key={c.courseId} className="op-course op-pub">
              <div><strong>{c.title}</strong><span className="op-meta">Live · {c.sessions?.length || c.sessionCount || 0} sessions</span></div>
              <button className="ghost" onClick={() => setStatus(c.courseId, 'draft')}>Unpublish</button>
            </div>
          ))}
        </div>
      )}

      {tab === 'featured' && (
        <div className="op-section">
          <h3>Featured on the landing page</h3>
          <p className="admin-sub">Pick the courses and exam-prep packs to promote on Efiko’s landing page. Selected items appear to visitors in the order you tick them.</p>
          {!featurable ? <p className="admin-sub">Loading…</p> : (
            <>
              {featuredSel.length > 0 && <p className="admin-sub">{featuredSel.length} selected</p>}
              {(featurable.courses?.length || featurable.preps?.length) ? (
                <>
                  {featurable.courses?.length > 0 && (
                    <div className="op-feat-group">
                      <h4>Courses</h4>
                      {featurable.courses.map((c) => (
                        <label key={c.id} className={`op-feat-row${isFeatured('course', c.id) ? ' is-on' : ''}`}>
                          <input type="checkbox" checked={isFeatured('course', c.id)} onChange={() => toggleFeatured('course', c.id)} />
                          <span className="op-feat-title">{c.title}</span>
                          <span className="op-feat-meta">{c.ownerName} · {c.price > 0 ? `${c.currency} ${c.price}` : 'Free'}</span>
                        </label>
                      ))}
                    </div>
                  )}
                  {featurable.preps?.length > 0 && (
                    <div className="op-feat-group">
                      <h4>Exam prep</h4>
                      {featurable.preps.map((p) => (
                        <label key={p.id} className={`op-feat-row${isFeatured('prep', p.id) ? ' is-on' : ''}`}>
                          <input type="checkbox" checked={isFeatured('prep', p.id)} onChange={() => toggleFeatured('prep', p.id)} />
                          <span className="op-feat-title">{p.title}</span>
                          <span className="op-feat-meta">{p.ownerName}{p.exam ? ` · ${p.exam}` : ''} · {p.price > 0 ? `${p.currency} ${p.price}` : 'Free'}</span>
                        </label>
                      ))}
                    </div>
                  )}
                  <button className="op-primary" disabled={busy} onClick={saveFeatured}>{busy ? 'Saving…' : 'Save featured list'}</button>
                </>
              ) : <p className="admin-sub">No published courses or exam-prep packs yet.</p>}
            </>
          )}
        </div>
      )}

      {tab === 'finance' && (
        <div className="op-section">
          <h3>Platform finance</h3>
          {!finance ? <p className="admin-sub">Loading…</p> : (
            <>
              <p className="admin-sub">{finance.sales} sale{finance.sales !== 1 ? 's' : ''} · {finance.creators} creator{finance.creators !== 1 ? 's' : ''} · {finance.buyers} buyer{finance.buyers !== 1 ? 's' : ''}</p>
              {Object.keys(finance.byCurrency).length === 0
                ? <p className="admin-sub">No marketplace sales yet.</p>
                : Object.entries(finance.byCurrency).map(([c, v]) => (
                  <div key={c} className="op-fin">
                    <h4>{c}</h4>
                    <div className="op-fin-grid">
                      <div className="op-fin-tile"><span className="n">{fmtMoney(v.gmv, c)}</span><span className="l">GMV (gross)</span></div>
                      <div className="op-fin-tile good"><span className="n">{fmtMoney(v.fees, c)}</span><span className="l">platform fees</span></div>
                      <div className="op-fin-tile"><span className="n">{fmtMoney(v.creatorNet, c)}</span><span className="l">creator earnings</span></div>
                      <div className="op-fin-tile warn"><span className="n">{fmtMoney(v.pendingSettlement, c)}</span><span className="l">settlement liability (held)</span></div>
                      <div className="op-fin-tile"><span className="n">{fmtMoney(v.available, c)}</span><span className="l">available to withdraw</span></div>
                      <div className="op-fin-tile"><span className="n">{fmtMoney(v.requested, c)}</span><span className="l">in withdrawal</span></div>
                      <div className="op-fin-tile"><span className="n">{fmtMoney(v.paid, c)}</span><span className="l">paid out</span></div>
                    </div>
                  </div>
                ))}

              <form className="op-gen" onSubmit={saveCfg}>
                <h4>Controls</h4>
                <div className="opp-form-row">
                  <label className="op-cfg">Platform fee %<input className="ask-input" type="number" min="0" max="100" value={cfg.platformPct} onChange={(e) => setCfg((s) => ({ ...s, platformPct: e.target.value }))} disabled={busy} /></label>
                  <label className="op-cfg">Settlement hold (days)<input className="ask-input" type="number" min="0" max="180" value={cfg.holdDays} onChange={(e) => setCfg((s) => ({ ...s, holdDays: e.target.value }))} disabled={busy} /></label>
                  <button className="admin-btn" type="submit" disabled={busy}>Save</button>
                </div>
                <p className="admin-sub">Creators keep {100 - (Number(cfg.platformPct) || 0)}%. Changes apply to future sales; already-settled dates don’t move.</p>
              </form>

              <h4>Withdrawal queue</h4>
              {pendingWds.length === 0 ? <p className="admin-sub">No pending withdrawals.</p>
                : pendingWds.map((w) => (
                  <div key={w.id} className="op-course">
                    <div>
                      <strong>{fmtMoney(w.amount, w.currency)}</strong>
                      <span className="op-meta">{w.ownerType} · {w.methodLabel || '⚠ no method on file'} · {new Date(w.createdAt).toLocaleDateString()}</span>
                      <span className="op-meta">status: {w.status.replace('_', ' ')}</span>
                    </div>
                    <div className="op-course-actions">
                      {(WD_NEXT[w.status] || []).map((s) => (
                        <button key={s} className={s === 'rejected' || s === 'failed' ? 'ghost' : 'admin-btn'} onClick={() => wdTransition(w.id, s)}>{WD_LABEL[s]}</button>
                      ))}
                      {w.status === 'processing' && <button className="admin-btn" onClick={() => markWdPaid(w)}>Mark paid</button>}
                    </div>
                  </div>
                ))}
            </>
          )}
        </div>
      )}

      {tab === 'payouts' && (
        <div className="op-section">
          <h3>Creator payout requests</h3>
          <p className="admin-sub">{payoutsLive
            ? '“Send payout” transfers directly to the creator’s bank or mobile money via bachs; final status confirms via webhook. “Mark paid” records a manual/out-of-band disbursement.'
            : 'Live payments aren’t configured, so disburse manually and record it with “Mark paid”. Set the bachs keys to enable direct transfers.'}</p>
          {payouts === null ? <p className="admin-sub">Loading…</p>
            : payouts.length === 0 ? <p className="admin-sub">No pending payout requests.</p>
              : payouts.map((p) => (
                <div key={`${p.creatorId}:${p.currency}`} className="op-course">
                  <div>
                    <strong>{p.creatorName}</strong>
                    <span className="op-meta">{p.creatorEmail} · {p.count} sale(s)</span>
                    <span className="op-meta">{!p.bank ? '⚠ no payout details on file'
                      : p.bank.method === 'mobile_money'
                        ? `→ ${p.bank.network} · ${p.bank.phone}${p.bank.accountName ? ` · ${p.bank.accountName}` : ''} (${p.bank.country})`
                        : `→ ${p.bank.bankName || p.bank.bankCode} · ${p.bank.accountNumber}${p.bank.accountName ? ` · ${p.bank.accountName}` : ''} (${p.bank.country})`}</span>
                  </div>
                  <div className="op-course-actions">
                    <span className="op-amount">{p.currency} {p.net}</span>
                    {payoutsLive && p.bank && <button className="admin-btn" onClick={() => markPaid(p, true)}>Send payout</button>}
                    <button className="ghost" onClick={() => markPaid(p, false)}>Mark paid</button>
                  </div>
                </div>
              ))}
        </div>
      )}

      {tab === 'announcements' && (
        <div className="op-section">
          <h3>Announcements</h3>
          <p className="admin-sub">Post a message learners see in-app on their next open — e.g. invite them to create a course and earn, or welcome back existing users.</p>
          <form className="op-gen" onSubmit={postAnn}>
            <input className="ask-input" placeholder="Title, e.g. Create a course on Efiko & earn" value={annForm.title} onChange={(e) => setAnnForm((f) => ({ ...f, title: e.target.value }))} disabled={busy} />
            <textarea className="ask-input" rows={3} placeholder="Message — tell them what they get and why now." value={annForm.body} onChange={(e) => setAnnForm((f) => ({ ...f, body: e.target.value }))} disabled={busy} />
            <div className="opp-form-row">
              <input className="ask-input" placeholder="Button text (optional), e.g. Start creating" value={annForm.cta} onChange={(e) => setAnnForm((f) => ({ ...f, cta: e.target.value }))} disabled={busy} />
              <select className="ask-input" value={annForm.ctaSection} onChange={(e) => setAnnForm((f) => ({ ...f, ctaSection: e.target.value }))} disabled={busy} aria-label="Button destination">
                <option value="market">Creator / Marketplace</option>
                <option value="teach">Teach</option>
                <option value="courses">Courses</option>
                <option value="learn">AI Tutor</option>
                <option value="">No button</option>
              </select>
              <select className="ask-input" value={annForm.audience} onChange={(e) => setAnnForm((f) => ({ ...f, audience: e.target.value }))} disabled={busy} aria-label="Audience">
                <option value="all">Everyone</option>
                <option value="learner">Learners</option>
                <option value="creator">Creators</option>
                <option value="organization">Institutions</option>
              </select>
            </div>
            <button className="admin-btn" type="submit" disabled={busy || !annForm.title.trim()}>Post announcement</button>
          </form>
          <div className="op-ann-list">
            {anns.length === 0 ? <p className="admin-sub">No announcements yet.</p> : anns.map((a) => (
              <div key={a.id} className={`op-ann${a.active ? '' : ' off'}`}>
                <div className="op-ann-body"><strong>{a.title}</strong><span>{a.body}</span><em>{a.audience} · {a.active ? 'live' : 'hidden'}</em></div>
                <div className="op-ann-actions">
                  <button className="ghost" onClick={() => toggleAnn(a.id, !a.active)}>{a.active ? 'Hide' : 'Show'}</button>
                  <button className="planner-del" onClick={() => deleteAnn(a.id)} aria-label="Delete">×</button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'careers' && (
        <div className="op-section">
          <h3>Career aggregation</h3>
          <p className="admin-sub">Pulls fresh opportunities from permitted job feeds (Remotive, RemoteOK), filters for Africa relevance, and auto-delists expired ones. Normally runs on a schedule (~3×/week); trigger a run manually here.</p>
          {stats?.aggregation && <p className="admin-sub">Last run: {stats.aggregation.at ? new Date(stats.aggregation.at).toLocaleString() : 'never'} · {stats.aggregation.count ?? stats.opportunities} in pool</p>}
          <button className="admin-btn" onClick={runAggregation}>Run aggregation now</button>
        </div>
      )}
    </div>
  );
}

function Stat({ n, label, warn }) {
  return (
    <div className="op-stat">
      <strong className={warn ? 'op-warn' : ''}>{n ?? '—'}</strong>
      <span>{label}</span>
    </div>
  );
}
