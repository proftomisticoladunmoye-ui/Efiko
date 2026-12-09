// EFIKO — public Pricing page (Billing Phase 2 / mockup). Shows the four plans with a
// monthly/annual switch, Scholar marked Most Popular, feature comparison and clear CTAs.
// Prices are fetched from the server. Checkout (mobile money / card) is Phase 4 — until it's
// wired and tested we do NOT pretend a paid plan is active; the CTA captures the account and
// says checkout is being activated. No fabricated "active subscription".
import { useEffect, useState } from 'react';
import { fetchPlans } from '../pricing.js';
import { fetchSubscription, cancelSubscription } from '../subscription.js';
import { startSubscriptionCheckout } from '../billing.js';
import { formatMoney } from '../currencies.js';

export default function Pricing({ user, onStart, onSignIn, onBack }) {
  const [plans, setPlans] = useState([]);
  const [cycle, setCycle] = useState('monthly');
  const [sub, setSub] = useState(null); // { subscription, plan }
  const [busy, setBusy] = useState(false);
  const [checkoutPlan, setCheckoutPlan] = useState(null); // plan id being checked out
  const [note, setNote] = useState(null);

  useEffect(() => { fetchPlans().then(setPlans); }, []);
  useEffect(() => { if (user) fetchSubscription().then(setSub); else setSub(null); }, [user]);

  const currentId = sub?.subscription?.planId || (user ? 'free' : null);
  const paid = sub && currentId && currentId !== 'free';

  async function choose(plan) {
    if ((plan.priceMonthly || 0) === 0) { onStart(); return; }   // free
    if (!user) { onSignIn(); return; }                            // need an account to pay
    setCheckoutPlan(plan.id); setNote(null);
    try {
      const { checkoutUrl } = await startSubscriptionCheckout(plan.id, cycle);
      if (checkoutUrl) window.location.href = checkoutUrl;        // bachs hosted checkout
    } catch (e) {
      setNote(e.notConfigured
        ? '💳 Secure checkout is being activated — you’ll be able to upgrade here very soon.'
        : `Couldn’t start checkout: ${e.message}`);
      setCheckoutPlan(null);
    }
  }

  async function cancel() {
    if (!window.confirm('Cancel your subscription? You keep access until the current period ends.')) return;
    setBusy(true);
    try { await cancelSubscription(); setSub(await fetchSubscription()); } catch { /* ignore */ } finally { setBusy(false); }
  }
  const when = (ts) => ts ? new Date(ts).toLocaleDateString() : null;

  return (
    <div className="pricing">
      {onBack && <button className="back" onClick={onBack}>← Back</button>}
      <div className="pricing-head">
        <h2>Simple plans for every learner</h2>
        <p className="lib-sub">Start free. Upgrade when you're ready. Pay with mobile money or card, in UGX.</p>
        <div className="pricing-toggle" role="group" aria-label="Billing cycle">
          <button className={`pt-opt${cycle === 'monthly' ? ' on' : ''}`} onClick={() => setCycle('monthly')}>Monthly</button>
          <button className={`pt-opt${cycle === 'annual' ? ' on' : ''}`} onClick={() => setCycle('annual')}>Annual <span className="pt-save">2 months free</span></button>
        </div>
      </div>

      {sub && (
        <div className="sub-strip">
          <div className="sub-strip-info">
            <span className="sub-strip-label">Your plan</span>
            <strong>{sub.plan?.name || 'Efiko Free'}</strong>
            <span className="sub-strip-meta">
              {(sub.plan?.monthlyCredits || 0).toLocaleString()} credits/month
              {paid && sub.subscription?.currentPeriodEnd && <> · {sub.subscription.status === 'cancelled' ? 'ends' : 'renews'} {when(sub.subscription.currentPeriodEnd)}</>}
              {paid && sub.subscription?.status === 'cancelled' && <> · auto-renew off</>}
            </span>
          </div>
          {paid && sub.subscription?.status !== 'cancelled' && (
            <button className="sub-strip-cancel" onClick={cancel} disabled={busy}>{busy ? '…' : 'Cancel'}</button>
          )}
        </div>
      )}

      <div className="pricing-grid">
        {plans.map((p) => {
          const free = (p.priceMonthly || 0) === 0;
          const price = cycle === 'annual' ? p.priceAnnual : p.priceMonthly;
          return (
            <section key={p.id} className={`plan-card${p.popular ? ' popular' : ''}`}>
              {p.popular && <span className="plan-ribbon">Most popular</span>}
              <h3 className="plan-name">{p.name}</h3>
              <p className="plan-tagline">{p.tagline}</p>
              <div className="plan-price">
                {free ? <strong>Free</strong>
                  : <><strong>{formatMoney(price, p.currency || 'UGX')}</strong><span>/{cycle === 'annual' ? 'year' : 'month'}</span></>}
              </div>
              {!free && cycle === 'annual' && <p className="plan-permo">≈ {formatMoney(Math.round(p.priceAnnual / 12), p.currency || 'UGX')}/mo</p>}
              {p.id === currentId ? (
                <button className="plan-cta" disabled>Current plan</button>
              ) : (
                <button className={`plan-cta${p.popular ? ' primary' : ''}`} disabled={checkoutPlan === p.id} onClick={() => choose(p)}>
                  {checkoutPlan === p.id ? 'Starting checkout…' : free ? (user ? 'Switch to Free' : 'Start free') : `Choose ${p.name.replace('Efiko ', '')}`}
                </button>
              )}
              <ul className="plan-features">
                {(p.features || []).map((f, i) => <li key={i}>✓ {f}</li>)}
              </ul>
            </section>
          );
        })}
      </div>

      {note && <p className="pricing-note">{note}</p>}
      <p className="pricing-note">💳 Pay with mobile money or card in UGX via secure checkout. Your plan activates the moment payment is confirmed.</p>
    </div>
  );
}
