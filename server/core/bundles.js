// EFIKO — credit bundles (Billing Phase 4): one-off top-ups independent of a subscription.
// UGX pricing per the spec; configurable via the kv 'config' store. Purchased credits land in
// the wallet's 'purchased' bucket and are valid 12 months.
import { kvGet, kvPut } from './kv.js';

const CONFIG = 'config';
const KEY = 'credit_bundles';

const DEFAULT_BUNDLES = [
  { id: 'mini', name: 'Mini', credits: 10000, price: 3000, currency: 'UGX', validityDays: 365 },
  { id: 'basic', name: 'Basic', credits: 30000, price: 7500, currency: 'UGX', validityDays: 365 },
  { id: 'plus', name: 'Plus', credits: 75000, price: 15000, currency: 'UGX', validityDays: 365 },
  { id: 'max', name: 'Max', credits: 200000, price: 35000, currency: 'UGX', validityDays: 365 }
];

export async function getBundles() {
  const stored = await kvGet(CONFIG, KEY);
  return Array.isArray(stored?.bundles) && stored.bundles.length ? stored.bundles : DEFAULT_BUNDLES;
}
export async function getBundle(id) { return (await getBundles()).find((b) => b.id === id) || null; }
export async function saveBundles(bundles) { await kvPut(CONFIG, KEY, { bundles, updatedAt: Date.now() }); return getBundles(); }
