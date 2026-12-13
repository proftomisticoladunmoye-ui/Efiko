// EFIKO — Creator Studio. Any signed-in user (lecturer, expert, trainer) can sell a product
// on the marketplace and track earnings (net of the platform fee). Delivered via a link the
// buyer receives after purchase.
import { useEffect, useState } from 'react';
import { createCreatorListing, listMyCreatorListings, deleteCreatorListing, fetchCreatorEarnings, requestPayout, fetchPayoutDetails, savePayoutDetails, fetchBanks, fetchMyWithdrawals, fetchInstructorEarnings } from '../marketplace.js';
import { me } from '../auth.js';
import { CURRENCIES, formatMoney, formatBalance } from '../currencies.js';
import MiniBarChart from './MiniBarChart.jsx';
import CreatorGuide from './CreatorGuide.jsx';

// Supported payout countries: currency + the payout method(s) that make sense locally, plus
// mobile-money networks where relevant. Bank markets (NG/ZA) use the bank list from the payment provider.
const COUNTRIES = [
  { code: 'NG', name: 'Nigeria', currency: 'NGN', methods: ['bank'] },
  { code: 'GH', name: 'Ghana', currency: 'GHS', methods: ['mobile_money', 'bank'], networks: ['MTN', 'VODAFONE', 'AIRTELTIGO'] },
  { code: 'KE', name: 'Kenya', currency: 'KES', methods: ['mobile_money', 'bank'], networks: ['MPESA', 'AIRTEL'] },
  { code: 'UG', name: 'Uganda', currency: 'UGX', methods: ['mobile_money'], networks: ['MTN', 'AIRTEL'] },
  { code: 'ZA', name: 'South Africa', currency: 'ZAR', methods: ['bank'] },
  { code: 'TZ', name: 'Tanzania', currency: 'TZS', methods: ['mobile_money'], networks: ['AIRTEL', 'TIGO', 'VODACOM', 'HALOTEL'] },
  { code: 'RW', name: 'Rwanda', currency: 'RWF', methods: ['mobile_money'], networks: ['MTN', 'AIRTEL'] }
];
const countryCfg = (code) => COUNTRIES.find((c) => c.code === code) || COUNTRIES[0];

export default function CreatorStudio({ onBack }) {
  const [listings, setListings] = useState([]);
  const [earnings, setEarnings] = useState(null);
  const [f, setF] = useState({ title: '', description: '', price: '', currency: 'NGN', deliverableUrl: '', instructorName: '' });
  const [isOrg, setIsOrg] = useState(false);
  const [taught, setTaught] = useState(null); // earnings attributed to me by institutions
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [msg, setMsg] = useState(null);
  const [payoutInfo, setPayoutInfo] = useState({ details: null, live: false });
  const [withdrawals, setWithdrawals] = useState([]);
  const [banks, setBanks] = useState([]);
  const [editPayout, setEditPayout] = useState(false);
  const [pf, setPf] = useState({ country: 'NG', method: 'bank', bankCode: '', accountNumber: '', network: '', phone: '', firstName: '', lastName: '' });
  const cfg = countryCfg(pf.country);

  // Fetch the bank list for a country (only when live + bank method); clears otherwise.
  function loadBanksFor(country, method, live) {
    if (live && method === 'bank') fetchBanks(country).then(setBanks); else setBanks([]);
  }
  async function load() {
    setListings(await listMyCreatorListings());
    setEarnings(await fetchCreatorEarnings());
    setWithdrawals(await fetchMyWithdrawals());
    setTaught(await fetchInstructorEarnings());
    const pd = await fetchPayoutDetails();
    setPayoutInfo(pd);
    loadBanksFor(pf.country, pf.method, pd.live); // deterministic: load banks once details/live are known
  }
  useEffect(() => { load(); me().then((u) => setIsOrg(u?.accountType === 'organization')); }, []);
  const set = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.value }));
  const setP = (k) => (e) => setPf((p) => {
    const next = (k === 'country')
      ? { ...p, country: e.target.value, method: countryCfg(e.target.value).methods[0], bankCode: '', network: (countryCfg(e.target.value).networks || [])[0] || '' }
      : { ...p, [k]: e.target.value };
    if (k === 'country' || k === 'method') loadBanksFor(next.country, next.method, payoutInfo.live);
    return next;
  });

  async function savePayout(e) {
    e.preventDefault();
    const isBank = pf.method === 'bank';
    if (isBank ? (!pf.bankCode.trim() || !pf.accountNumber.trim()) : (!pf.network || !pf.phone.trim() || !pf.firstName.trim())) return;
    setBusy(true); setErr(null); setMsg(null);
    try {
      const payload = isBank
        ? { method: 'bank', country: pf.country, currency: cfg.currency, bankCode: pf.bankCode.trim(), bankName: banks.find((b) => b.code === pf.bankCode)?.name || '', accountNumber: pf.accountNumber.trim() }
        : { method: 'mobile_money', country: pf.country, currency: cfg.currency, network: pf.network, phone: pf.phone.trim(), firstName: pf.firstName.trim(), lastName: pf.lastName.trim() };
      const d = await savePayoutDetails(payload);
      setPayoutInfo((p) => ({ ...p, details: d }));
      setEditPayout(false);
      setMsg(`✓ Payout method saved${d.accountName ? ` — ${d.accountName}` : ''}.`);
    } catch (e2) { setErr(e2.message); } finally { setBusy(false); }
  }

  async function create(e) {
    e.preventDefault();
    if (!f.title.trim()) return;
    setBusy(true); setErr(null); setMsg(null);
    try {
      await createCreatorListing({ title: f.title.trim(), description: f.description.trim(), price: Number(f.price) || 0, currency: f.currency, deliverableUrl: f.deliverableUrl.trim(), ...(isOrg && f.instructorName.trim() ? { instructorName: f.instructorName.trim() } : {}) });
      setF({ title: '', description: '', price: '', currency: f.currency, deliverableUrl: '', instructorName: '' });
      setMsg('✓ Listed — it’s now on the marketplace.');
      await load();
    } catch (e2) { setErr(e2.message); } finally { setBusy(false); }
  }

  async function remove(id) { setListings((p) => p.filter((x) => x.id !== id)); await deleteCreatorListing(id); load(); }

  async function payout() {
    setBusy(true); setErr(null);
    try { const r = await requestPayout(); setMsg(`✓ Payout requested (${r.count} sale${r.count !== 1 ? 's' : ''}). Our team will process it.`); await load(); }
    catch (e2) { setErr(e2.message); } finally { setBusy(false); }
  }

  const cur = earnings ? Object.entries(earnings.byCurrency) : [];
  const anyAvailable = cur.some(([, v]) => (v.available || 0) > 0);
  // Primary currency = the one with the most sales — used for the revenue trend chart.
  const primaryCur = cur.length ? [...cur].sort((a, b) => b[1].sales - a[1].sales)[0][0] : null;
  const trendData = (primaryCur && earnings?.trend?.[primaryCur]) || [];
  const compact = (n) => n >= 1000 ? `${(n / 1000).toFixed(n >= 100000 ? 0 : 1).replace(/\.0$/, '')}k` : String(Math.round(n));
  const activeCount = listings.length;
  const totalSales = earnings?.totalSales ?? 0;
  // Per-product performance: every product, with its sales + net (0 for ones that haven't sold).
  const byListing = earnings?.byListing || {};
  const products = listings
    .map((l) => ({ ...l, perf: byListing[l.id] || { sales: 0, net: 0 } }))
    .sort((a, b) => b.perf.sales - a.perf.sales);

  return (
    <section className="market">
      <button className="back" onClick={onBack}>← Marketplace</button>
      <h2>💼 Creator dashboard</h2>
      <p className="lib-sub">Sell your own courses, packs or resources. You keep {100 - (earnings?.feePct ?? 30)}% of every sale; earnings clear {earnings?.holdDays ?? 30} days after each purchase.</p>

      <CreatorGuide feePct={earnings?.feePct ?? 30} holdDays={earnings?.holdDays ?? 30} />

      {cur.length > 0 && primaryCur && (
        <div className="cs-hero">
          <div className="cs-hero-main">
            <span className="cs-hero-label">Available to withdraw</span>
            <span className="cs-hero-amt">{formatBalance(earnings.byCurrency[primaryCur].available || 0, primaryCur)}</span>
            <div className="cs-hero-sub">
              <span><b>{formatBalance(earnings.byCurrency[primaryCur].pendingSettlement || 0, primaryCur)}</b> clearing</span>
              {(earnings.byCurrency[primaryCur].requested || 0) > 0 && <span><b>{formatBalance(earnings.byCurrency[primaryCur].requested, primaryCur)}</b> requested</span>}
              <span><b>{formatBalance(earnings.byCurrency[primaryCur].paid || 0, primaryCur)}</b> withdrawn</span>
            </div>
          </div>
          <button className="cs-hero-btn" disabled={busy || !anyAvailable} onClick={payout}>{busy ? 'Requesting…' : anyAvailable ? 'Withdraw' : 'Nothing to withdraw yet'}</button>
        </div>
      )}

      <div className="cs-kpis">
        <div className="cs-kpi"><span className="cs-kpi-ic" aria-hidden="true">🛒</span><span className="cs-kpi-n">{totalSales}</span><span className="cs-kpi-l">total sale{totalSales !== 1 ? 's' : ''}</span></div>
        <div className="cs-kpi"><span className="cs-kpi-ic" aria-hidden="true">📦</span><span className="cs-kpi-n">{activeCount}</span><span className="cs-kpi-l">product{activeCount !== 1 ? 's' : ''} listed</span></div>
        <div className="cs-kpi"><span className="cs-kpi-ic" aria-hidden="true">💰</span><span className="cs-kpi-n">{primaryCur ? compact(earnings.byCurrency[primaryCur].net || 0) : 0}</span><span className="cs-kpi-l">lifetime earned{primaryCur ? ` (${primaryCur})` : ''}</span></div>
      </div>

      {earnings?.audience?.paying > 0 && (
        <div className="cs-audience">
          <h3>Your audience</h3>
          <div className="cs-aud-grid">
            <div className="cs-aud"><span className="cs-aud-n">{earnings.audience.paying}</span><span className="cs-aud-l">paying learner{earnings.audience.paying !== 1 ? 's' : ''}</span></div>
            <div className="cs-aud"><span className="cs-aud-n">{earnings.audience.active30}</span><span className="cs-aud-l">active (30 days)</span></div>
            <div className="cs-aud"><span className="cs-aud-n">{earnings.audience.new30}</span><span className="cs-aud-l">new (30 days)</span></div>
            <div className="cs-aud"><span className="cs-aud-n">{earnings.audience.repeatRate}%</span><span className="cs-aud-l">repeat buyers</span></div>
          </div>
        </div>
      )}

      {trendData.some((d) => d.net > 0) && (
        <div className="cs-earnings">
          <MiniBarChart data={trendData} title={`Revenue — last 8 weeks (${primaryCur})`} format={compact} />
        </div>
      )}

      {taught && Object.keys(taught.byCurrency || {}).length > 0 && (
        <div className="cs-earnings cs-taught">
          <h3>Teaching earnings</h3>
          <p className="studio-sub">Attributed to you by institutions you teach for. The institution holds and pays out these funds.</p>
          <div className="cs-earn-grid">
            {Object.entries(taught.byCurrency).map(([c, v]) => (
              <div key={c} className="cs-earn-card">
                <span className="cs-earn-net">{formatBalance(v.net, c)}</span>
                <span className="cs-earn-lbl">attributed · {v.sales} sale{v.sales !== 1 ? 's' : ''}</span>
              </div>
            ))}
          </div>
          {Object.keys(taught.byListing || {}).length > 0 && (
            <div className="cs-inst-list" style={{ marginTop: '10px' }}>
              <div className="cs-inst-head" aria-hidden="true"><span>Course</span><span>Sales</span><span>Attributed</span></div>
              {Object.values(taught.byListing).sort((a, b) => b.net - a.net).map((l) => (
                <div key={l.listingId} className="cs-inst-row"><span className="cs-inst-name">{l.title}</span><span>{l.sales}</span><span className="cs-inst-net">{formatBalance(l.net, l.currency)}</span></div>
              ))}
            </div>
          )}
        </div>
      )}

      {isOrg && earnings?.byInstructor && Object.keys(earnings.byInstructor).length > 0 && (
        <div className="cs-earnings">
          <h3>Revenue by instructor</h3>
          <div className="cs-inst-list">
            <div className="cs-inst-head" aria-hidden="true"><span>Instructor</span><span>Sales</span><span>Net earned</span></div>
            {Object.values(earnings.byInstructor).sort((a, b) => b.net - a.net).map((i) => (
              <div key={i.instructorId || i.name} className="cs-inst-row">
                <span className="cs-inst-name">{i.name}</span>
                <span>{i.sales}</span>
                <span className="cs-inst-net">{formatBalance(i.net, i.currency)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {cur.length > 1 && (
        <div className="cs-earnings">
          <h3>Earnings by currency</h3>
          <div className="cs-earn-grid">
            {cur.map(([c, v]) => (
              <div key={c} className="cs-earn-card">
                <span className="cs-earn-net">{formatBalance(v.available || 0, c)}</span>
                <span className="cs-earn-lbl">available · {v.sales} sale{v.sales !== 1 ? 's' : ''}</span>
                <span className="cs-earn-pending">{formatBalance(v.pendingSettlement || 0, c)} clearing{(v.requested || 0) > 0 ? ` · ${formatBalance(v.requested, c)} requested` : ''}{(v.paid || 0) > 0 ? ` · ${formatBalance(v.paid, c)} withdrawn` : ''}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {withdrawals.length > 0 && (
        <div className="cs-wd">
          <h3>Withdrawal history</h3>
          <div className="cs-wd-list">
            <div className="cs-wd-head" aria-hidden="true"><span>Date</span><span>Amount</span><span>Method</span><span>Status</span></div>
            {withdrawals.map((w) => (
              <div key={w.id} className="cs-wd-row">
                <span className="cs-wd-date">{new Date(w.createdAt).toLocaleDateString()}</span>
                <span className="cs-wd-amt">{formatBalance(w.amount, w.currency)}</span>
                <span className="cs-wd-method">{w.methodLabel || '—'}</span>
                <span className={`cs-wd-status s-${w.status}`}>{w.status.replace('_', ' ')}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="cs-payout">
        <h3>💳 Payout method</h3>
        {payoutInfo.details && !editPayout ? (
          <div className="cs-payout-saved">
            <span>Paid to{' '}
              {payoutInfo.details.method === 'mobile_money'
                ? <><strong>{payoutInfo.details.network}</strong> · {payoutInfo.details.phone}{payoutInfo.details.accountName ? ` · ${payoutInfo.details.accountName}` : ''}</>
                : <><strong>{payoutInfo.details.bankName || payoutInfo.details.bankCode}</strong> · {payoutInfo.details.accountNumber}{payoutInfo.details.accountName ? ` · ${payoutInfo.details.accountName}` : ''}</>}
              {' '}({payoutInfo.details.currency})
            </span>
            <button className="ghost" onClick={() => { const c = countryCfg(payoutInfo.details.country || 'NG'); setEditPayout(true); setPf({ country: c.code, method: payoutInfo.details.method || c.methods[0], bankCode: '', accountNumber: '', network: (c.networks || [])[0] || '', phone: '', firstName: '', lastName: '' }); }}>Change</button>
          </div>
        ) : (
          <form className="studio-form cs-payout-form" onSubmit={savePayout}>
            <p className="studio-sub">{payoutInfo.live ? 'Where should we send your earnings? Bank names are confirmed automatically.' : 'Add where your earnings should be sent. (Live transfers activate once payments are configured.)'}</p>
            <div className="opp-form-row">
              <select className="ask-input" value={pf.country} onChange={setP('country')} disabled={busy} aria-label="Country">
                {COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.name} ({c.currency})</option>)}
              </select>
              {cfg.methods.length > 1 && (
                <select className="ask-input" value={pf.method} onChange={setP('method')} disabled={busy} aria-label="Payout method">
                  {cfg.methods.map((m) => <option key={m} value={m}>{m === 'mobile_money' ? 'Mobile money' : 'Bank account'}</option>)}
                </select>
              )}
            </div>
            {pf.method === 'bank' ? (
              <>
                {payoutInfo.live && banks.length > 0
                  ? <select className="ask-input" value={pf.bankCode} onChange={setP('bankCode')} disabled={busy} aria-label="Bank"><option value="">Select bank…</option>{banks.map((b) => <option key={b.code} value={b.code}>{b.name}</option>)}</select>
                  : <input className="ask-input" placeholder="Bank code (e.g. 044)" value={pf.bankCode} onChange={setP('bankCode')} disabled={busy} />}
                <input className="ask-input" placeholder="Account number" value={pf.accountNumber} onChange={setP('accountNumber')} disabled={busy} />
              </>
            ) : (
              <>
                <div className="opp-form-row">
                  <select className="ask-input" value={pf.network} onChange={setP('network')} disabled={busy} aria-label="Mobile network">
                    <option value="">Select network…</option>
                    {(cfg.networks || []).map((n) => <option key={n} value={n}>{n}</option>)}
                  </select>
                  <input className="ask-input" placeholder="Mobile money number (e.g. 2547…)" value={pf.phone} onChange={setP('phone')} disabled={busy} />
                </div>
                <div className="opp-form-row">
                  <input className="ask-input" placeholder="First name" value={pf.firstName} onChange={setP('firstName')} disabled={busy} />
                  <input className="ask-input" placeholder="Last name" value={pf.lastName} onChange={setP('lastName')} disabled={busy} />
                </div>
              </>
            )}
            <div className="opp-form-row">
              <button className="studio-btn" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save payout method'}</button>
              {payoutInfo.details && <button type="button" className="ghost" onClick={() => setEditPayout(false)} disabled={busy}>Cancel</button>}
            </div>
          </form>
        )}
      </div>

      <div className="cs-panel">
      <h3>List a new product</h3>
      <form className="studio-form" onSubmit={create}>
        <input className="ask-input" placeholder="Product title, e.g. Statistics Crash Course" value={f.title} onChange={set('title')} disabled={busy} />
        <textarea className="ask-input" rows={3} placeholder="What the buyer gets (optional)" value={f.description} onChange={set('description')} disabled={busy} />
        <div className="opp-form-row">
          <select className="ask-input" value={f.currency} onChange={set('currency')} disabled={busy} aria-label="Currency">
            {CURRENCIES.map((c) => <option key={c.code} value={c.code}>{c.code} ({c.symbol})</option>)}
          </select>
          <input className="ask-input" type="number" min="0" placeholder="Price (0 = free)" value={f.price} onChange={set('price')} disabled={busy} />
        </div>
        <input className="ask-input" placeholder="Delivery link (buyers get this after purchase — Drive, site, etc.)" value={f.deliverableUrl} onChange={set('deliverableUrl')} disabled={busy} />
        {isOrg && <input className="ask-input" placeholder="Instructor name (optional — for revenue attribution)" value={f.instructorName} onChange={set('instructorName')} disabled={busy} />}
        <button className="studio-btn" type="submit" disabled={busy || !f.title.trim()}>{busy ? 'Listing…' : 'List product'}</button>
      </form>
      {msg && <p className="studio-msg">{msg}</p>}
      {err && <p className="error">{err}</p>}
      </div>

      <div className="cs-panel">
      <h3 className="studio-pub-h">Product performance</h3>
      {products.length === 0 ? <p className="studio-sub">None yet — list one above.</p> : (
        <div className="cs-perf">
          <div className="cs-perf-head" aria-hidden="true">
            <span>Product</span><span>Price</span><span>Sales</span><span>Earned</span><span />
          </div>
          {products.map((l) => (
            <div key={l.id} className="cs-perf-row">
              <span className="cs-perf-title">{l.title}</span>
              <span className="cs-perf-price">{formatMoney(l.price, l.currency)}</span>
              <span className="cs-perf-sales">{l.perf.sales}</span>
              <span className="cs-perf-net">{l.perf.sales > 0 ? formatMoney(l.perf.net, l.currency) : '—'}</span>
              <button className="planner-del" onClick={() => remove(l.id)} aria-label={`Delete ${l.title}`}>×</button>
            </div>
          ))}
        </div>
      )}
      </div>
    </section>
  );
}
