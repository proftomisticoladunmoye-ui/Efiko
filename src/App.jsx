// Efiko — Stage 3 app shell: offline-first router over the Offline Engine.
// Boot: get the catalog (network → cache fallback), seed one capsule on first run
// so there is offline content, then show "My Courses". Lessons open from IndexedDB.
import { useEffect, useState, useCallback, useRef, lazy, Suspense } from 'react';
import { fetchCatalog, buildLibrary, syncAll, downloadCapsule, buildPacks, downloadPack, removePack, syncCampus, offlineStatus, publishLesson, fetchPublished } from './sync/syncEngine.js';
import { getCapsule, listCapsules, deleteCapsule, touchViewed, saveCapsule } from './storage/capsuleStore.js';
import CapsuleView from './components/CapsuleView.jsx';
import Library from './components/Library.jsx';
import Packs from './components/Packs.jsx';
import CampusSync from './components/CampusSync.jsx';
import AskEfiko from './components/AskEfiko.jsx';
import SnapLearn from './components/SnapLearn.jsx';
import Studio from './components/Studio.jsx';
import CourseBuilder from './components/CourseBuilder.jsx';
import ExamPrepBuilder from './components/ExamPrepBuilder.jsx';
import CreatorBranding from './components/CreatorBranding.jsx';
import CreatorStorefront from './components/CreatorStorefront.jsx';
import Faq from './components/Faq.jsx';
import AdminPanel from './components/AdminPanel.jsx';
import ExamReadiness from './components/ExamReadiness.jsx';
import HomeDashboard from './components/HomeDashboard.jsx';
import Sidebar from './components/Sidebar.jsx';
import TopBar from './components/TopBar.jsx';
import ThinkSpace from './components/ThinkSpace.jsx';
import MyWork from './components/MyWork.jsx';
import AuthPanel from './components/AuthPanel.jsx';
import Certificates from './components/Certificates.jsx';
import Achievements from './components/Achievements.jsx';
import Assessments from './components/Assessments.jsx';
import Pricing from './components/Pricing.jsx';
import Credits from './components/Credits.jsx';
import StudyPlanner from './components/StudyPlanner.jsx';
import Career from './components/Career.jsx';
import Community from './components/Community.jsx';
import Marketplace from './components/Marketplace.jsx';
import Originals from './components/Originals.jsx';
import ExamPrep from './components/ExamPrep.jsx';
import Settings from './components/Settings.jsx';
import VerifyCertificate from './components/VerifyCertificate.jsx';
import Programmes from './components/Programmes.jsx';
import { me as fetchMe, logout as authLogout } from './auth.js';
import { can, homeSectionFor } from './rbac.js';
import { storeRef } from './referral.js';
import AskAnswer from './components/AskAnswer.jsx';
import Landing from './components/Landing.jsx';
import LiteSuggest from './components/LiteSuggest.jsx';
import SyncStatus from './components/SyncStatus.jsx';
import BottomNav from './components/BottomNav.jsx';
import InstallPrompt from './components/InstallPrompt.jsx';
import AnnouncementBanner from './components/AnnouncementBanner.jsx';
import ReconnectNudge from './components/ReconnectNudge.jsx';
import TeachingBoard from './components/TeachingBoard.jsx';
import { fetchTeachingSequence } from './whiteboard.js';
import { verifyBilling } from './billing.js';
import { verifyBachsPurchase as verifyMarketPurchase } from './marketplace.js';
import { effectiveMode } from './perfMode.js';
import { aiHeaders, notifyAiUsed, fetchCredits } from './aiClient.js';
import { enrolByCode, enrolCourse, fetchEnrolments } from './enrol.js';
import { enrolProgramme } from './programmes.js';
// ALWE engine is lazy-loaded so it never weighs down the student library bundle.
const AlwenPlayer = lazy(() => import('./alwe/components/AlwenPlayer.tsx'));
const AlweStudio = lazy(() => import('./alwe/components/AlweStudio.tsx'));
const Classes = lazy(() => import('./components/Classes.jsx'));
const ProgrammesConsole = lazy(() => import('./components/ProgrammesConsole.jsx'));
const OpportunitiesConsole = lazy(() => import('./components/OpportunitiesConsole.jsx'));
const MarketplaceConsole = lazy(() => import('./components/MarketplaceConsole.jsx'));
const OperatorConsole = lazy(() => import('./components/OperatorConsole.jsx'));
// Unified Courses catalog (capsules + ALWE) — loads with the library, no engine code.
import Courses from './components/Courses.jsx';
import { computeReadiness } from './exam.js';
import { resolveTenant } from './tenant.js';

// White-label: limit the catalog to an institution's own courses, if configured.
function filterCatalog(cat, tenant) {
  const f = tenant?.courseFilter;
  if (!f || !f.length) return cat;
  return {
    ...cat,
    capsules: (cat.capsules || []).filter((c) => f.includes(c.course)),
    packs: (cat.packs || []).filter((p) => f.includes(p.course))
  };
}

// Gateway that hosts the AI Processing Engine. Override with VITE_GATEWAY at build time.
const GATEWAY = import.meta.env.VITE_GATEWAY || 'http://localhost:4100';

// Catalog lessons ship with a voice placeholder. When online, point their voice block
// at the gateway's /voice endpoint (it synthesizes + caches any lesson on demand), so
// voice works for ALL lessons, not just AI-generated ones. We don't persist this URL.
function withVoice(capsule) {
  if (!capsule || !navigator.onLine) return capsule;
  const blocks = capsule.blocks.map((b) =>
    b.type === 'voice' && !b.src ? { ...b, src: `${GATEWAY}/voice/${capsule.capsuleId}.ogg` } : b
  );
  return { ...capsule, blocks };
}

function SectionHead({ title, sub }) {
  return <div className="section-head"><h2>{title}</h2>{sub && <p className="lib-sub">{sub}</p>}</div>;
}
function SignInPrompt({ onSignIn, what }) {
  return <div className="signin-prompt"><p>Sign in to {what}.</p><button className="account-btn" onClick={onSignIn}>Sign in</button></div>;
}

export default function App() {
  const [view, setView] = useState('library'); // 'library' (shell) | 'capsule' | 'studio' | 'admin'
  const [openOriginalId, setOpenOriginalId] = useState(null); // course to auto-open in Originals
  const [storefrontOwner, setStorefrontOwner] = useState(null); // creator/org storefront to show
  const [pendingPrepId, setPendingPrepId] = useState(null);     // exam-prep pack to auto-open
  const [faqTab, setFaqTab] = useState('learner');              // Help & FAQ initial tab
  const [answer, setAnswer] = useState(null); // streamed Ask answer { topic, text, streaming, err }
  const [board, setBoard] = useState(null);   // AI teaching-whiteboard sequence
  const [boarding, setBoarding] = useState(false); // generating a teaching sequence
  const [marketSell, setMarketSell] = useState(false); // one-shot: open the Marketplace in creator-dashboard mode
  const [section, setSection] = useState('home'); // sidebar section within the shell
  const [navOpen, setNavOpen] = useState(false);   // mobile sidebar drawer
  const [tsOpen, setTsOpen] = useState(false);     // ThinkSpace right panel
  const [active, setActive] = useState(null);
  const [catalog, setCatalog] = useState(null);
  const [library, setLibrary] = useState([]);
  const [packs, setPacks] = useState([]);
  const [busyPackId, setBusyPackId] = useState(null);
  const [packProgress, setPackProgress] = useState(null);
  const [campusSyncing, setCampusSyncing] = useState(false);
  const [campusProgress, setCampusProgress] = useState(null);
  const [offlineStat, setOfflineStat] = useState(null);
  const [readiness, setReadiness] = useState([]);
  const [tenant, setTenant] = useState(null);
  const tenantRef = useRef(null);
  const [catalogSource, setCatalogSource] = useState(null);
  const [online, setOnline] = useState(navigator.onLine);
  const [user, setUser] = useState(null);          // signed-in account (null = visitor)
  const [authOpen, setAuthOpen] = useState(false);  // sign-in/up panel
  const [authMode, setAuthMode] = useState('signup'); // AuthPanel starts in signup or login
  // Visitors meet the marketing landing first; returning users (token present) skip it to
  // avoid a flash, and anyone who enters the app or signs in stays in the shell.
  const [showLanding, setShowLanding] = useState(() => {
    try { return !localStorage.getItem('efiko-user-token'); } catch { return true; }
  });

  const openAuth = useCallback((mode = 'signup') => { setAuthMode(mode); setAuthOpen(true); }, []);
  const enterApp = useCallback(() => setShowLanding(false), []);
  // Remember the segment a visitor picked on the landing so the (upcoming) multi-segment
  // signup can pre-select it; for now it opens the account panel.
  const chooseSegment = useCallback((id) => {
    try { localStorage.setItem('efiko-segment', id); } catch { /* ignore */ }
    setAuthMode('signup'); setAuthOpen(true);
  }, []);

  const [enrolledIds, setEnrolledIds] = useState([]);
  const [credits, setCredits] = useState(null);

  // Restore an existing session on boot (optional login — visitors stay null).
  useEffect(() => { fetchMe().then((u) => u && setUser(u)); }, []);

  // Return from a bachs checkout: ?billing=success&ref=… — verify server-side, refresh, clean URL.
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    if (p.get('billing') !== 'success') return;
    const ref = p.get('ref');
    (async () => {
      if (ref) { await verifyBilling(ref); window.dispatchEvent(new Event('efiko-ai-used')); fetchCredits().then(setCredits); fetchMe().then((u) => u && setUser(u)); }
      setError('✓ Payment received — your plan and credits are being applied.');
      const u = new URL(window.location.href); u.searchParams.delete('billing'); u.searchParams.delete('ref'); u.searchParams.delete('checkout_id'); window.history.replaceState({}, '', u);
    })();
  }, []);

  // Deep link to a creator/organisation storefront: ?creator=<ownerId>.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('creator');
    if (!id) return;
    setStorefrontOwner(id); setView('storefront'); setShowLanding(false);
    const u = new URL(window.location.href); u.searchParams.delete('creator'); window.history.replaceState({}, '', u);
  }, []);

  // Return from a bachs marketplace checkout: ?market=success&ref=… — verify, open Marketplace,
  // clean URL. (The webhook is authoritative; this makes the unlock feel instant.)
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const m = p.get('market');
    if (m !== 'success' && m !== 'cancel') return;
    const ref = p.get('ref');
    (async () => {
      if (m === 'success' && ref) { await verifyMarketPurchase(ref); setError('✓ Payment received — your purchase is unlocking.'); }
      goSection('market');
      const u = new URL(window.location.href); u.searchParams.delete('market'); u.searchParams.delete('ref'); window.history.replaceState({}, '', u);
    })();
  }, []);

  // Per-section document title — better SEO signals for the SPA and clearer browser tabs/history.
  useEffect(() => {
    const T = {
      home: 'Efiko — Learn Anywhere. Understand Everything.',
      learn: 'AI Tutor · Efiko', thinkspace: 'ThinkSpace · Efiko', originals: 'Efiko Originals — Premium Courses',
      courses: 'Courses · Efiko', whiteboard: 'Adaptive Whiteboard Lessons · Efiko', assessments: 'Assessments · Efiko',
      examprep: 'Exam Prep (WAEC, JAMB, TOEFL…) · Efiko', planner: 'Study Planner · Efiko', career: 'Career · Efiko',
      community: 'Community · Efiko', market: 'Marketplace — Premium Courses · Efiko', certificates: 'Certificates · Efiko',
      library: 'Library · Efiko', pricing: 'Pricing · Efiko', credits: 'Efiko Credits'
    };
    document.title = T[section] || T.home;
  }, [section]);

  // AI credit meter: load for signed-in users, and refresh after any AI action.
  useEffect(() => {
    if (user) fetchCredits().then(setCredits); else setCredits(null);
  }, [user]);
  useEffect(() => {
    const onUsed = () => fetchCredits().then(setCredits);
    window.addEventListener('efiko-ai-used', onUsed);
    return () => window.removeEventListener('efiko-ai-used', onUsed);
  }, []);

  // Load enrolments whenever the signed-in user changes.
  useEffect(() => {
    if (user) fetchEnrolments().then(setEnrolledIds);
    else setEnrolledIds([]);
  }, [user]);

  // Deep link: ?ref=<code> is an invite — stash it until this visitor creates an account,
  // then clean it from the URL so it isn't shared onward.
  useEffect(() => {
    const ref = new URLSearchParams(window.location.search).get('ref');
    if (!ref) return;
    storeRef(ref);
    const u = new URL(window.location.href); u.searchParams.delete('ref'); window.history.replaceState({}, '', u);
  }, []);

  // Deep link: ?join=<code> enrols the signed-in user (or prompts sign-in, then enrols).
  useEffect(() => {
    const join = new URLSearchParams(window.location.search).get('join');
    if (!join) return;
    if (!user) { setAuthOpen(true); return; }
    enrolByCode(join)
      .then(() => fetchEnrolments().then(setEnrolledIds))
      .catch(() => {})
      .finally(() => { const u = new URL(window.location.href); u.searchParams.delete('join'); window.history.replaceState({}, '', u); });
  }, [user]);

  // Enrol a signed-in user by course id or class code (prompts sign-in if a visitor).
  async function enrolAction({ courseId, code }) {
    if (!user) { setAuthOpen(true); throw new Error('auth'); }
    if (code) await enrolByCode(code); else await enrolCourse(courseId);
    setEnrolledIds(await fetchEnrolments());
  }
  // Enrol a signed-in user in a whole programme (all its courses).
  async function enrolProgrammeAction(programmeId) {
    if (!user) { setAuthOpen(true); throw new Error('auth'); }
    const ids = await enrolProgramme(programmeId);
    setEnrolledIds(await fetchEnrolments());
    return ids;
  }
  const [syncing, setSyncing] = useState(false);
  const [asking, setAsking] = useState(false);
  const [snapping, setSnapping] = useState(false);
  const [published, setPublished] = useState([]);
  const [studioBusy, setStudioBusy] = useState(false);
  const [studioPublishing, setStudioPublishing] = useState(false);
  const [error, setError] = useState(null);

  const refresh = useCallback(async (cat) => {
    const fcat = filterCatalog(cat, tenantRef.current);
    setLibrary(await buildLibrary(fcat));
    setPacks(await buildPacks(fcat));
    setOfflineStat(await offlineStatus(fcat));
    setReadiness(await computeReadiness(fcat));
  }, []);

  // Boot
  useEffect(() => {
    (async () => {
      try {
        const t = await resolveTenant();          // white-label branding + theme
        tenantRef.current = t;
        setTenant(t);
        const { catalog: cat, source } = await fetchCatalog(GATEWAY);
        setCatalog(cat);
        setCatalogSource(source);
        // First run + online: cache the first capsule so the app teaches offline.
        const local = await listCapsules();
        if (local.length === 0 && navigator.onLine && cat.capsules?.length) {
          try { await downloadCapsule(cat.capsules[0].capsuleId, true); } catch { /* offline ok */ }
        }
        await refresh(cat);
      } catch (e) {
        setError('No catalog yet — connect to the internet once to sync.');
      }
    })();
  }, [refresh]);

  // Connectivity
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);

  const openCapsule = useCallback(async (id) => {
    setError(null);
    let cap = await getCapsule(id);
    if (!cap && navigator.onLine) {
      try { cap = await downloadCapsule(id, false, GATEWAY); } catch { /* handled below */ }
    }
    if (!cap) {
      setError('This lesson isn’t downloaded. Connect to the internet to download it.');
      return;
    }
    await touchViewed(id);
    setActive(withVoice(cap));
    setView('capsule');
  }, []);

  const handleDownload = useCallback(async (id) => {
    setError(null);
    try {
      await downloadCapsule(id, true, GATEWAY);
      if (catalog) await refresh(catalog);
    } catch {
      setError('Download failed — check your connection.');
    }
  }, [catalog, refresh]);

  const handleRemove = useCallback(async (id) => {
    await deleteCapsule(id);
    if (catalog) await refresh(catalog);
  }, [catalog, refresh]);

  // Ask Efiko AI to author a lesson for any topic (Stage 5 — server-side generation).
  // Ask: stream a plain-text answer immediately (fast), then let the learner expand it into a
  // full lesson on demand.
  const handleAsk = useCallback(async (topic) => {
    setError(null);
    setAnswer({ topic, text: '', streaming: true, err: null });
    setView('ask');
    try {
      const res = await fetch(`${GATEWAY}/ask/stream`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...aiHeaders() }, body: JSON.stringify({ topic })
      });
      if (!res.ok || !res.body) { const b = await res.json().catch(() => ({})); throw new Error(b.error || `gateway returned ${res.status}`); }
      const reader = res.body.getReader(); const dec = new TextDecoder();
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        const chunk = dec.decode(value, { stream: true });
        setAnswer((a) => (a ? { ...a, text: a.text + chunk } : a));
      }
      setAnswer((a) => (a ? { ...a, streaming: false } : a));
    } catch (e) {
      setAnswer((a) => (a ? { ...a, streaming: false, err: e.message } : { topic, text: '', streaming: false, err: e.message }));
    } finally {
      notifyAiUsed();
    }
  }, []);

  // Expand the streamed answer into a full offline lesson (whiteboard, quiz, flashcards).
  const makeLesson = useCallback(async (topic) => {
    setAsking(true); setError(null);
    try {
      const res = await fetch(`${GATEWAY}/lessons/generate`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...aiHeaders() }, body: JSON.stringify({ topic })
      });
      if (!res.ok) { const body = await res.json().catch(() => ({})); throw new Error(body.error || `gateway returned ${res.status}`); }
      const { capsule } = await res.json();
      await saveCapsule(capsule, { pinned: true });
      setActive(capsule);
      setView('capsule');
    } catch (e) {
      setError(`Efiko AI couldn’t build that lesson (${e.message}).`);
    } finally {
      setAsking(false);
      notifyAiUsed();
    }
  }, []);

  // AI Teaching Whiteboard: turn a topic into a narrated, step-by-step teaching sequence and
  // open the board player. Requests the low-data fidelity when the effective mode is Lite.
  const teachOnBoard = useCallback(async (topic) => {
    setBoarding(true); setError(null);
    try {
      const sequence = await fetchTeachingSequence(topic, effectiveMode() === 'lite');
      setBoard(sequence);
      setView('board');
    } catch (e) {
      setError(`The whiteboard tutor couldn’t build that (${e.message}).`);
    } finally {
      setBoarding(false);
    }
  }, []);

  // Snap & Learn: send a downscaled photo to Claude vision (Stage 7).
  const handleSnap = useCallback(async (dataUrl) => {
    setSnapping(true);
    setError(null);
    try {
      const [meta, b64] = dataUrl.split(',');
      const mediaType = /data:(.*?);/.exec(meta)?.[1] || 'image/jpeg';
      const res = await fetch(`${GATEWAY}/lessons/snap`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...aiHeaders() },
        body: JSON.stringify({ image: b64, mediaType })
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `gateway returned ${res.status}`);
      }
      const { capsule } = await res.json();
      await saveCapsule(capsule, { pinned: true });
      setActive(capsule);
      setView('capsule');
    } catch (e) {
      setError(`Snap & Learn couldn’t read that photo (${e.message}).`);
    } finally {
      setSnapping(false);
      notifyAiUsed();
    }
  }, []);

  // Lesson Packs: download / remove a whole course (Stage 8).
  const handleDownloadPack = useCallback(async (pack) => {
    setBusyPackId(pack.packId);
    setPackProgress({ done: 0, total: pack.total });
    setError(null);
    try {
      await downloadPack(pack, (done, total) => setPackProgress({ done, total }));
      if (catalog) await refresh(catalog);
    } catch {
      setError('Pack download failed — check your connection.');
    } finally {
      setBusyPackId(null);
      setPackProgress(null);
    }
  }, [catalog, refresh]);

  const handleRemovePack = useCallback(async (pack) => {
    await removePack(pack);
    if (catalog) await refresh(catalog);
  }, [catalog, refresh]);

  // Campus Wi-Fi Sync: pull the whole library + voice for 0-MB offline (Stage 11).
  const handleCampusSync = useCallback(async () => {
    setCampusSyncing(true);
    setError(null);
    try {
      const { catalog: cat } = await fetchCatalog();
      setCampusProgress({ done: 0, total: (cat.capsules || []).length });
      await syncCampus(cat, GATEWAY, (done, total) => setCampusProgress({ done, total }));
      await refresh(cat);
    } catch {
      setError('Campus sync failed — check the Wi-Fi connection.');
    } finally {
      setCampusSyncing(false);
      setCampusProgress(null);
    }
  }, [refresh]);

  const handleSync = useCallback(async () => {
    setSyncing(true);
    setError(null);
    try {
      const { catalog: cat, source } = await fetchCatalog(GATEWAY);
      setCatalog(cat);
      setCatalogSource(source);
      await syncAll();
      await refresh(cat);
    } catch {
      setError('Sync failed — check your connection.');
    } finally {
      setSyncing(false);
    }
  }, [refresh]);

  // --- Lecturer Studio (Stage 12) ---
  const openStudio = useCallback(async () => {
    setView('studio');
    setError(null);
    setPublished(await fetchPublished(GATEWAY));
  }, []);

  const studioGenerate = useCallback(async ({ topic, university, course }) => {
    setStudioBusy(true);
    try {
      const res = await fetch(`${GATEWAY}/lessons/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic, university, course })
      });
      if (!res.ok) return null;
      return (await res.json()).capsule;
    } catch {
      return null;
    } finally {
      setStudioBusy(false);
    }
  }, []);

  const studioPublish = useCallback(async (capsule) => {
    setStudioPublishing(true);
    try {
      await publishLesson(GATEWAY, capsule);
      await saveCapsule(capsule, { pinned: true }); // available on this device immediately
      setPublished(await fetchPublished(GATEWAY));
      const { catalog: cat } = await fetchCatalog(GATEWAY);
      setCatalog(cat);
      await refresh(cat);
      return true;
    } catch {
      return false;
    } finally {
      setStudioPublishing(false);
    }
  }, [refresh]);

  const openPublished = useCallback(async (id) => {
    await openCapsule(id);
  }, [openCapsule]);

  // ALWE preview entry point: open ?alwe=<lessonId> to play an Adaptive Learning
  // Whiteboard lesson full-screen (Batch 2 — not yet wired into the product nav).
  const params = new URLSearchParams(window.location.search);
  const alweLesson = params.get('alwe');
  const alweFallback = <div className="app"><p className="alwe-loading">Loading…</p></div>;
  const verifySerial = params.get('verify');
  if (verifySerial) {
    return <VerifyCertificate serial={verifySerial} onExit={() => { window.location.href = window.location.pathname; }} />;
  }
  if (alweLesson) {
    return (
      <div className="app">
        <Suspense fallback={alweFallback}>
          <AlwenPlayer lessonId={alweLesson} onExit={() => { window.location.href = window.location.pathname; }} />
        </Suspense>
      </div>
    );
  }
  if (params.has('alwe-studio')) {
    return (
      <div className="app">
        <Suspense fallback={alweFallback}>
          <AlweStudio onExit={() => { window.location.href = window.location.pathname; }} />
        </Suspense>
      </div>
    );
  }
  if (params.has('classes')) {
    return (
      <div className="app">
        <Suspense fallback={alweFallback}>
          <Classes onExit={() => { window.location.href = window.location.pathname; }} />
        </Suspense>
      </div>
    );
  }
  if (params.has('programmes')) {
    return (
      <div className="app">
        <Suspense fallback={alweFallback}>
          <ProgrammesConsole onExit={() => { window.location.href = window.location.pathname; }} />
        </Suspense>
      </div>
    );
  }
  if (params.has('opportunities')) {
    return (
      <div className="app">
        <Suspense fallback={alweFallback}>
          <OpportunitiesConsole onExit={() => { window.location.href = window.location.pathname; }} />
        </Suspense>
      </div>
    );
  }
  if (params.has('marketplace')) {
    return (
      <div className="app">
        <Suspense fallback={alweFallback}>
          <MarketplaceConsole onExit={() => { window.location.href = window.location.pathname; }} />
        </Suspense>
      </div>
    );
  }
  if (params.has('operator')) {
    return (
      <div className="app">
        <Suspense fallback={alweFallback}>
          <OperatorConsole onExit={() => { window.location.href = window.location.pathname; }} />
        </Suspense>
      </div>
    );
  }

  // A section-change helper: return to the shell and show a section.
  function goSection(id) { setView('library'); setSection(id); setNavOpen(false); setActive(null); setMarketSell(false); }
  function openStorefront(ownerId) { if (!ownerId) return; setStorefrontOwner(ownerId); setView('storefront'); setShowLanding(false); setNavOpen(false); }
  function openFaq(tab = 'learner') { setFaqTab(tab); setView('faq'); setShowLanding(false); setNavOpen(false); }
  // Creators: jump straight into their dashboard (Marketplace opened in sell mode).
  function openCreatorDashboard() { setView('library'); setSection('market'); setNavOpen(false); setActive(null); setMarketSell(true); }
  // Open a specific EFIKO course in the Originals player (e.g. after buying it in the marketplace).
  function openOriginal(courseId) { setOpenOriginalId(courseId); goSection('originals'); }

  function renderSection() {
    switch (section) {
      case 'learn':
        return (<>
          <SectionHead title="Learn" sub="Ask a question, snap a photo of your notes, or explore lessons." />
          <AskEfiko onAsk={handleAsk} busy={asking} />
          <SnapLearn onSnap={handleSnap} busy={snapping} />
        </>);
      case 'thinkspace':
        return (<div className="ts-soon"><h2>🧠 ThinkSpace</h2><p className="lib-sub">Your AI learning workspace — persistent discussions that remember your context.</p><button className="course-open" onClick={() => setTsOpen(true)}>Open ThinkSpace</button></div>);
      case 'originals':
        return <Originals onAsk={handleAsk} signedIn={!!user} onSignIn={() => setAuthOpen(true)} openId={openOriginalId} onOpened={() => setOpenOriginalId(null)} />;
      case 'examprep':
        return <ExamPrep onOpenMarket={() => goSection('market')} onOpenStorefront={openStorefront} initialPrepId={pendingPrepId} onPrepOpened={() => setPendingPrepId(null)} />;
      case 'courses':
        return (<>
          <Programmes onEnrolProgramme={enrolProgrammeAction} />
          <Courses onOpenCapsule={openCapsule} enrolledIds={enrolledIds} onEnrol={enrolAction} signedIn={!!user} onGoSection={goSection} />
        </>);
      case 'whiteboard':
        return (<Courses onOpenCapsule={openCapsule} enrolledIds={enrolledIds} onEnrol={enrolAction} signedIn={!!user} adaptiveOnly heading="🎨 Adaptive Whiteboard Lessons" onGoSection={goSection} />);
      case 'assessments':
        return <Assessments readiness={readiness} onOpenCapsule={openCapsule} onGoSection={goSection} />;
      case 'pricing':
        return <Pricing user={user} onStart={() => (user ? goSection('home') : openAuth('signup'))} onSignIn={() => openAuth('signup')} />;
      case 'credits':
        return user ? <Credits onGoSection={goSection} /> : <SignInPrompt onSignIn={() => setAuthOpen(true)} what="see your Efiko Credits" />;
      case 'planner':
        return user ? <StudyPlanner /> : <SignInPrompt onSignIn={() => setAuthOpen(true)} what="plan and track your study" />;
      case 'career':
        return <Career signedIn={!!user} onGoSection={goSection} />;
      case 'community':
        return <Community signedIn={!!user} user={user} onSignIn={() => setAuthOpen(true)} />;
      case 'market':
        return <Marketplace signedIn={!!user} onSignIn={() => setAuthOpen(true)} onGoSection={goSection} onOpenOriginal={openOriginal} user={user} startInSell={marketSell} />;
      case 'certificates':
        return user ? <Achievements /> : <SignInPrompt onSignIn={() => setAuthOpen(true)} what="see your achievements and certificates" />;
      case 'library':
        return (<>
          <SectionHead title="Library" sub="Your work and everything you've downloaded — available offline." />
          <SyncStatus />
          <MyWork signedIn={!!user} />
          <CampusSync online={online} syncing={campusSyncing} progress={campusProgress} status={offlineStat} onSync={handleCampusSync} />
          <Packs packs={packs} online={online} busyPackId={busyPackId} progress={packProgress} onDownload={handleDownloadPack} onRemove={handleRemovePack} />
          <Library items={library} online={online} catalogSource={catalogSource} syncing={syncing} onOpen={openCapsule} onDownload={handleDownload} onRemove={handleRemove} onSync={handleSync} />
        </>);
      case 'settings':
        return <Settings user={user} onSignOut={() => { authLogout(); setUser(null); }} onSignIn={() => setAuthOpen(true)} onGoSection={goSection} onUserUpdate={setUser} onOpenFaq={openFaq} />;
      case 'teach': {
        const org = can(user, 'manage_institution');
        return (<div className="teach-page">
          <SectionHead
            title={org ? 'Institution' : 'Teach & create'}
            sub={org ? 'Author lessons, run classes and programmes, and manage your institution.' : 'Author lessons, build adaptive whiteboards and sell your work.'}
          />
          <div className="teach-grid">
            {/* Authoring & selling — everyone who can teach */}
            <button className="teach-card" onClick={() => setView('coursebuilder')}>🏗️ Course Builder<span>Multi-lesson courses, final test & price</span></button>
            <button className="teach-card" onClick={() => setView('examprepbuilder')}>📝 Exam Prep Builder<span>AI, manual or Excel — priced packs</span></button>
            <button className="teach-card" onClick={() => setView('branding')}>🎓 Branding & certificates<span>Your logo on your learners' certificates</span></button>
            <button className="teach-card" onClick={openStudio}>📝 Lecturer Studio<span>Generate & publish lessons</span></button>
            <button className="teach-card" onClick={() => { window.location.href = `${window.location.pathname}?alwe-studio`; }}>🎨 Whiteboard Studio<span>Author adaptive lessons</span></button>
            <button className="teach-card" onClick={openCreatorDashboard}>💼 Creator dashboard<span>Sell resources & track earnings</span></button>
            <button className="teach-card" onClick={() => openFaq('creator')}>💬 Help & quick support<span>Creator FAQ + WhatsApp support</span></button>
            {/* Institution-scoped tools — organizations only */}
            {org && <button className="teach-card" onClick={() => { window.location.href = `${window.location.pathname}?classes`; }}>👥 Classes<span>Rosters & class progress</span></button>}
            {org && <button className="teach-card" onClick={() => { window.location.href = `${window.location.pathname}?programmes`; }}>🧭 Programmes<span>Group courses into tracks</span></button>}
            {org && <button className="teach-card" onClick={() => { window.location.href = `${window.location.pathname}?opportunities`; }}>🚀 Opportunities<span>Post jobs & scholarships</span></button>}
            {org && <button className="teach-card" onClick={() => { window.location.href = `${window.location.pathname}?marketplace`; }}>🛒 Marketplace<span>Sell courses & packs</span></button>}
            {org && <button className="teach-card" onClick={() => setView('admin')}>🏛️ Institution Admin<span>Branding & account</span></button>}
          </div>
        </div>);
      }
      case 'home':
      default:
        return (
          <HomeDashboard
            user={user}
            readiness={readiness}
            enrolledIds={enrolledIds}
            onOpenCapsule={openCapsule}
            onGoSection={goSection}
            onOpenThinkSpace={() => setTsOpen(true)}
            onSignIn={() => setAuthOpen(true)}
          />
        );
    }
  }

  // Visitor front door: the marketing landing, shown until the visitor signs in or
  // steps into the app (try the tutor, explore courses). Its own header + footer, no shell.
  if (!user && showLanding) {
    return (
      <div className="app landing-page">
        <Landing
          onGetStarted={() => openAuth('signup')}
          onSignIn={() => openAuth('login')}
          onSelectSegment={chooseSegment}
          onAsk={(topic) => { enterApp(); handleAsk(topic); }}
          onExplore={(sec) => { enterApp(); goSection(sec); }}
          onPricing={() => { enterApp(); goSection('pricing'); }}
          onOpenContent={(f) => { enterApp(); if (f.kind === 'prep') { setPendingPrepId(f.id); goSection('examprep'); } else if (f.ownerId) { openStorefront(f.ownerId); } else { goSection('courses'); } }}
        />
        {authOpen && (
          <AuthPanel
            initialMode={authMode}
            onAuthed={(u) => { setUser(u); setAuthOpen(false); setShowLanding(false); setView('library'); setSection(homeSectionFor(u)); }}
            onClose={() => setAuthOpen(false)}
          />
        )}
        <footer className="app-footer">
          <a href="/about/">About</a>
          <span className="app-footer-dot" aria-hidden="true">·</span>
          <a href="/privacy/">Privacy Policy</a><span className="app-footer-dot" aria-hidden="true">·</span><a href="/contact/">Contact</a>
          <span className="app-footer-copy">© {new Date().getFullYear()} Efiko · Psychtrix Initiative Ltd</span>
        </footer>
        <InstallPrompt />
      </div>
    );
  }

  return (
    <div className={`app shell ${navOpen ? 'nav-open' : ''}`}>
      <TopBar
        logo={tenant?.logo} name={tenant?.name} institution={tenant?.institution}
        user={user} online={online} asking={asking} credits={credits}
        onAsk={handleAsk}
        onSignIn={() => openAuth('login')}
        onSignOut={() => { authLogout(); setUser(null); }}
        onMenu={() => setNavOpen((o) => !o)}
      />
      {authOpen && (
        <AuthPanel
          initialMode={authMode}
          onAuthed={(u) => { setUser(u); setAuthOpen(false); setShowLanding(false); setView('library'); setSection(homeSectionFor(u)); }}
          onClose={() => setAuthOpen(false)}
        />
      )}
      <div className="shell-body">
        <Sidebar user={user} active={tsOpen ? 'thinkspace' : (view === 'library' ? section : null)} onSelect={(id) => { setNavOpen(false); if (id === 'thinkspace') setTsOpen((o) => !o); else goSection(id); }} onTeach={() => goSection('teach')} />
        {navOpen && <div className="nav-scrim" onClick={() => setNavOpen(false)} />}
        <main className="app-main">
          {view === 'library' && section === 'home' && <AnnouncementBanner onGoSection={goSection} />}
          <ReconnectNudge onGoSection={goSection} />
          <LiteSuggest />
          {error && <p className="error">{error}</p>}
          {view === 'ask' ? (
            <AskAnswer answer={answer} busy={asking} boarding={boarding} onFullLesson={makeLesson} onTeachBoard={teachOnBoard} onBack={() => { setView('library'); setAnswer(null); }} />
          ) : view === 'board' && board ? (
            <TeachingBoard sequence={board} topic={answer?.topic} onExit={() => { setView('ask'); setBoard(null); }} />
          ) : view === 'capsule' && active ? (
            <>
              <button className="back" onClick={() => { setView('library'); setActive(null); if (catalog) computeReadiness(catalog).then(setReadiness); }}>← Back</button>
              <CapsuleView capsule={active} />
            </>
          ) : view === 'studio' ? (
            <Studio onGenerate={studioGenerate} onPublish={studioPublish} onOpenPublished={openPublished} onBack={() => goSection('teach')} published={published} busy={studioBusy} publishing={studioPublishing} />
          ) : view === 'coursebuilder' ? (
            <CourseBuilder onBack={() => goSection('teach')} />
          ) : view === 'examprepbuilder' ? (
            <ExamPrepBuilder onBack={() => goSection('teach')} />
          ) : view === 'branding' ? (
            <CreatorBranding onBack={() => goSection('teach')} />
          ) : view === 'faq' ? (
            <Faq onBack={() => goSection('home')} initialTab={faqTab} />
          ) : view === 'storefront' ? (
            <CreatorStorefront
              ownerId={storefrontOwner}
              onBack={() => goSection('examprep')}
              onOpenPrep={(id) => { setPendingPrepId(id); goSection('examprep'); }}
              onOpenCourses={() => goSection('courses')}
            />
          ) : view === 'admin' ? (
            <AdminPanel onBack={() => goSection('teach')} />
          ) : (
            renderSection()
          )}
        </main>
        <ThinkSpace open={tsOpen} onClose={() => setTsOpen(false)} user={user} onNeedAuth={() => { setTsOpen(false); setAuthOpen(true); }} />
      </div>
      <footer className="app-footer">
        <a href="/about/">About</a>
        <span className="app-footer-dot" aria-hidden="true">·</span>
        <a href="/privacy/">Privacy Policy</a><span className="app-footer-dot" aria-hidden="true">·</span><a href="/contact/">Contact</a>
        <span className="app-footer-copy">© {new Date().getFullYear()} Efiko · Psychtrix Initiative Ltd</span>
      </footer>
      <BottomNav active={view === 'library' ? section : null} onSelect={(id) => goSection(id)} />
      <InstallPrompt />
    </div>
  );
}
