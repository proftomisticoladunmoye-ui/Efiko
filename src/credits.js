// EFIKO — client access to the Efiko Credits wallet + ledger (Billing Phase 3).
const GATEWAY = import.meta.env.VITE_GATEWAY || 'http://localhost:4100';
const auth = () => { const t = localStorage.getItem('efiko-user-token'); return t ? { Authorization: `Bearer ${t}` } : {}; };

export async function fetchWallet() {
  try {
    const r = await fetch(`${GATEWAY}/credits/wallet`, { headers: auth() });
    if (!r.ok) return null;
    return await r.json(); // { wallet, costs, ledger }
  } catch { return null; }
}

// Human label for a ledger row.
export function txLabel(t) {
  const op = t.operation || t.transaction_type;
  const map = { allocate: 'Monthly credits', allocation: 'Monthly credits', generation: 'Whiteboard / lesson', assist: 'AI tutor', voice: 'Voice explanation', pdf_analysis: 'PDF analysis', expire: 'Expired (cycle end)', grant: 'Granted', purchase: 'Credit purchase', refund: 'Refund' };
  return map[op] || map[t.transaction_type] || op;
}
