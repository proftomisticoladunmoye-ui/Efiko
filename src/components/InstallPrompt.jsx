// EFIKO — "Add Efiko to your home screen" prompt (PWA install), aimed at mobile & tablet.
// Shows only to visitors who have NOT installed: a native install on Android/Chrome/Edge (via the
// captured beforeinstallprompt event), and a one-time Add-to-Home-Screen hint on iOS Safari
// (which has no install event). Dismissal is remembered with a cooldown so it never nags.
import { useEffect, useState } from 'react';

const KEY = 'efiko-install-dismissed';
const COOLDOWN_MS = 14 * 24 * 60 * 60 * 1000; // re-ask at most every 2 weeks

const isStandalone = () => {
  try {
    return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  } catch { return false; }
};
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.MSStream;
const isSmallScreen = () => { try { return window.matchMedia('(max-width: 1024px)').matches; } catch { return true; } };
const recentlyDismissed = () => { try { const t = +localStorage.getItem(KEY) || 0; return Date.now() - t < COOLDOWN_MS; } catch { return false; } };

export default function InstallPrompt() {
  const [mode, setMode] = useState(null); // 'native' | 'ios' | null

  useEffect(() => {
    if (isStandalone() || recentlyDismissed() || !isSmallScreen()) return;

    // Already installed (Android, even when opened in the browser)? Then don't prompt.
    let cancelled = false;
    (async () => {
      try {
        if (navigator.getInstalledRelatedApps) {
          const apps = await navigator.getInstalledRelatedApps();
          if (apps && apps.length) return;
        }
      } catch { /* not supported — carry on */ }
      if (cancelled) return;
      if (window.__efikoInstall) setMode('native');
      else if (isIOS()) setMode('ios');
    })();

    const onInstallable = () => { if (!isStandalone()) setMode('native'); };
    const onInstalled = () => setMode(null);
    window.addEventListener('efiko-installable', onInstallable);
    window.addEventListener('efiko-installed', onInstalled);
    return () => { cancelled = true; window.removeEventListener('efiko-installable', onInstallable); window.removeEventListener('efiko-installed', onInstalled); };
  }, []);

  if (!mode) return null;

  const close = () => { try { localStorage.setItem(KEY, String(Date.now())); } catch { /* ignore */ } setMode(null); };

  async function install() {
    const e = window.__efikoInstall;
    if (!e) { close(); return; }
    try { e.prompt(); await e.userChoice; } catch { /* dismissed */ }
    window.__efikoInstall = null;
    close();
  }

  return (
    <div className="install-prompt" role="dialog" aria-label="Install Efiko">
      <img src="/logo.png" alt="" className="install-logo" aria-hidden="true" />
      <div className="install-body">
        <strong>Add Efiko to your {isIOS() ? 'iPad/iPhone' : 'device'}</strong>
        {mode === 'native'
          ? <span>Install the app for one-tap access, offline learning and streak reminders.</span>
          : <span>Tap <b>Share</b> <span aria-hidden="true">⬆️</span>, then <b>Add to Home Screen</b>, to learn offline and keep your streak.</span>}
      </div>
      <div className="install-actions">
        {mode === 'native' && <button className="install-yes" onClick={install}>Install</button>}
        <button className="install-no" onClick={close}>{mode === 'native' ? 'Not now' : 'Got it'}</button>
      </div>
    </div>
  );
}
