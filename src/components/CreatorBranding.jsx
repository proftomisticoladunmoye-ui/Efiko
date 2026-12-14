// EFIKO — Creator / organisation branding. Upload a logo (free, used on your storefront) and
// unlock paid certificate co-branding: once unlocked, your logo appears on every certificate your
// courses issue. Until then, certificates carry the Efiko logo alone.
import { useEffect, useRef, useState } from 'react';
import Guide from './Guide.jsx';
import { getBranding, saveLogo, startBrandingCheckout, fileToLogoDataUrl } from '../creatorBranding.js';

export default function CreatorBranding({ onBack }) {
  const [data, setData] = useState(null);
  const [brandName, setBrandName] = useState('');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState(null);
  const [err, setErr] = useState(null);
  const fileRef = useRef(null);

  useEffect(() => { getBranding().then((d) => { setData(d); setBrandName(d.branding.brandName || ''); }).catch((e) => setErr(e.message)); }, []);

  const note = (m) => { setMsg(m); setErr(null); };
  const fail = (e) => { setErr(e.message || String(e)); setMsg(null); };

  const onPickLogo = async (file) => {
    if (!file) return;
    setBusy('logo'); setErr(null);
    try {
      const logo = await fileToLogoDataUrl(file);
      const branding = await saveLogo({ logo, brandName });
      setData((d) => ({ ...d, branding }));
      note('✓ Logo saved.');
    } catch (e) { fail(e); } finally { setBusy(''); if (fileRef.current) fileRef.current.value = ''; }
  };
  const removeLogo = async () => {
    setBusy('logo'); try { const branding = await saveLogo({ logo: null, brandName }); setData((d) => ({ ...d, branding })); note('Logo removed.'); } catch (e) { fail(e); } finally { setBusy(''); }
  };
  const saveName = async () => {
    setBusy('name'); try { const branding = await saveLogo({ brandName }); setData((d) => ({ ...d, branding })); note('✓ Saved.'); } catch (e) { fail(e); } finally { setBusy(''); }
  };
  const unlock = async () => {
    setBusy('unlock'); setErr(null);
    try { const { checkoutUrl } = await startBrandingCheckout(); if (checkoutUrl) window.location.href = checkoutUrl; else fail(new Error('Could not start checkout.')); }
    catch (e) { fail(e); } finally { setBusy(''); }
  };

  if (!data) return <div className="studio"><button className="back" onClick={onBack}>← Teach</button><p className="studio-sub">{err || 'Loading…'}</p></div>;

  const { branding, price, paymentsConfigured } = data;
  const active = branding.certBranding;

  return (
    <div className="studio creator-branding">
      <button className="back" onClick={onBack}>← Teach</button>
      <h2>Branding & certificates</h2>
      <p className="studio-sub">Add your logo for your storefront, and put it on the certificates your learners earn.</p>

      <Guide
        storageKey="creatorBranding"
        icon="🎓"
        title="How certificate branding works"
        subtitle="Upload free · show on certificates for a one-off unlock"
        steps={[
          { icon: '🖼️', title: 'Upload your logo', body: 'Free. Your logo appears on your public storefront right away.' },
          { icon: '🎓', title: 'Unlock certificate branding', body: `For a one-off ${price?.label || '$2'}, your logo is printed on every certificate your courses issue — alongside Efiko.` },
          { icon: '✅', title: 'Automatic from then on', body: 'Every new certificate your learners earn carries your logo. Nothing else to do.' }
        ]}
      />

      {msg && <p className="studio-msg">{msg}</p>}
      {err && <p className="error">{err}</p>}

      {/* Logo */}
      <section className="cb-section">
        <h3 className="cb-h">Your logo</h3>
        <div className="brand-logo-row">
          <div className="brand-logo-preview">
            {branding.logo ? <img src={branding.logo} alt="Your logo" /> : <span className="brand-logo-empty">No logo yet</span>}
          </div>
          <div className="brand-logo-actions">
            <input ref={fileRef} type="file" accept="image/*" disabled={busy === 'logo'} onChange={(e) => onPickLogo(e.target.files?.[0])} />
            <p className="cb-hint">PNG, JPEG, WebP or SVG. We downscale large images automatically.</p>
            {branding.logo && <button className="ghost" disabled={busy === 'logo'} onClick={removeLogo}>Remove logo</button>}
          </div>
        </div>
        <label className="brand-name-label">Display name on certificates
          <input className="ask-input" placeholder="e.g. Kampala Business School" value={brandName} onChange={(e) => setBrandName(e.target.value)} />
        </label>
        <button className="ghost" disabled={busy === 'name'} onClick={saveName}>{busy === 'name' ? 'Saving…' : 'Save name'}</button>
      </section>

      {/* Certificate unlock */}
      <section className="cb-section">
        <h3 className="cb-h">Certificate co-branding</h3>
        {active ? (
          <div className="brand-status is-active">
            <span className="brand-status-badge">✓ Active</span>
            <p>Your logo is printed on every certificate your courses issue, alongside Efiko.{!branding.logo ? ' Upload a logo above to see it appear.' : ''}</p>
          </div>
        ) : (
          <div className="brand-status">
            <p>Right now, certificates your courses issue carry the <strong>Efiko logo only</strong>. Unlock co-branding to add your own logo to every certificate.</p>
            <div className="brand-unlock-row">
              <span className="brand-price">{price?.label || '$2'} <small>one-off</small></span>
              {paymentsConfigured
                ? <button className="alwe-next" disabled={busy === 'unlock'} onClick={unlock}>{busy === 'unlock' ? 'Opening checkout…' : 'Unlock certificate branding'}</button>
                : <button className="alwe-next" disabled title="Payments are being activated">Unlock (activating soon)</button>}
            </div>
            {!paymentsConfigured && <p className="cb-hint">Payments are being activated — this unlock will be available shortly.</p>}
          </div>
        )}
      </section>
    </div>
  );
}
