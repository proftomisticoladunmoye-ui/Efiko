// EFIKO — Efiko Credits page (Billing Phase 3b). Shows the learner's wallet balance, where the
// credits come from (buckets), this cycle's usage, and the immutable transaction history. All
// from the server wallet — the backend decides and records every credit movement.
import { useEffect, useState } from 'react';
import { fetchWallet, txLabel } from '../credits.js';
import { fetchBundles, startCreditCheckout } from '../billing.js';
import { formatMoney } from '../currencies.js';

export default function Credits({ onGoSection }) {
  const [data, setData] = useState(null);
  const [bundles, setBundles] = useState([]);
  const [buying, setBuying] = useState(null);
  const [note, setNote] = useState(null);

  useEffect(() => {
    fetchWallet().then(setData);
    fetchBundles().then(setBundles);
    const refresh = () => fetchWallet().then(setData);
    window.addEventListener('efiko-ai-used', refresh);
    return () => window.removeEventListener('efiko-ai-used', refresh);
  }, []);

  async function buy(b) {
    setBuying(b.id); setNote(null);
    try {
      const { checkoutUrl } = await startCreditCheckout(b.id);
      if (checkoutUrl) window.location.href = checkoutUrl;
    } catch (e) {
      setNote(e.notConfigured ? '💳 Secure checkout is being activated — credit top-ups will be available very soon.' : `Couldn’t start checkout: ${e.message}`);
      setBuying(null);
    }
  }

  if (!data) return <div className="credits-page"><div className="section-head"><h2>⚡ Efiko Credits</h2></div><p className="lib-sub">Loading your wallet…</p></div>;

  const w = data.wallet;
  const used = Math.max(0, (w.allocation || 0) - w.subscription); // consumed from this cycle's allocation
  const pct = w.allocation ? Math.min(100, Math.round((w.available / Math.max(w.available, w.allocation)) * 100)) : 0;
  const buckets = [
    { k: 'subscription', label: 'Plan (monthly)', v: w.subscription },
    { k: 'purchased', label: 'Purchased', v: w.purchased },
    { k: 'promotional', label: 'Bonus', v: w.promotional },
    { k: 'admin', label: 'Granted', v: w.admin }
  ].filter((b) => b.v > 0 || b.k === 'subscription');

  return (
    <div className="credits-page">
      <div className="section-head"><h2>⚡ Efiko Credits</h2><p className="lib-sub">Credits power live AI — asking, whiteboards, voice. Downloaded lessons are always free.</p></div>

      <div className="cr-balance">
        <div className="cr-balance-main">
          <span className="cr-balance-n">{w.available.toLocaleString()}</span>
          <span className="cr-balance-l">credits available</span>
        </div>
        <div className="cr-balance-side">
          <div className="cr-bar"><span style={{ width: `${pct}%` }} /></div>
          <span className="cr-balance-sub">{used.toLocaleString()} used of {(w.allocation || 0).toLocaleString()} this cycle · refreshes monthly with your plan</span>
          <button className="course-open cr-upgrade" onClick={() => onGoSection('pricing')}>Get more credits</button>
        </div>
      </div>

      <div className="cr-buckets">
        {buckets.map((b) => (
          <div key={b.k} className="cr-bucket"><span className="cr-bucket-n">{b.v.toLocaleString()}</span><span className="cr-bucket-l">{b.label}</span></div>
        ))}
      </div>

      {bundles.length > 0 && (
        <>
          <h3 className="cr-h3">Buy more credits</h3>
          <div className="cr-bundles">
            {bundles.map((b) => (
              <div key={b.id} className="cr-bundle">
                <span className="cr-bundle-credits">{b.credits.toLocaleString()}</span>
                <span className="cr-bundle-name">{b.name}</span>
                <button className="cr-bundle-buy" disabled={buying === b.id} onClick={() => buy(b)}>
                  {buying === b.id ? '…' : formatMoney(b.price, b.currency || 'UGX')}
                </button>
              </div>
            ))}
          </div>
          {note && <p className="studio-sub cr-note">{note}</p>}
        </>
      )}

      <h3 className="cr-h3">Usage history</h3>
      {(!data.ledger || data.ledger.length === 0) ? (
        <p className="studio-sub">No credit activity yet.</p>
      ) : (
        <div className="cr-ledger">
          {data.ledger.map((t) => (
            <div key={t.id} className="cr-tx">
              <span className="cr-tx-label">{txLabel(t)}</span>
              <span className="cr-tx-date">{new Date(t.createdAt).toLocaleString()}</span>
              <span className={`cr-tx-amt ${t.amount < 0 ? 'neg' : 'pos'}`}>{t.amount < 0 ? '' : '+'}{t.amount.toLocaleString()}</span>
              <span className="cr-tx-bal">{(t.balance_after ?? 0).toLocaleString()}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
