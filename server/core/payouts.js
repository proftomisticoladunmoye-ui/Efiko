// EFIKO — payout dispatcher. Presents one payout API to the app and routes to the active provider:
// bachs.io (primary — same provider as billing/checkout) when configured, else legacy Flutterwave
// v4/v3 (kept only as fallback during migration), else "not live". Keeps index.js/marketplace.js
// free of provider branching.
import { paymentsLive as v3Live, listBanks as v3ListBanks, initiateTransfer as v3Transfer } from './payments.js';
import { v4Configured, v4ListBanks, v4CreateTransfer } from './paymentsV4.js';
import { bachsConfigured, listPayoutBanks as bachsBanks, createPayout as bachsPayout } from './payments/bachs.js';

// Can we send real payouts at all?
export function payoutsLive() { return bachsConfigured() || v4Configured() || v3Live(); }
export function payoutsProvider() {
  if (bachsConfigured()) return 'bachs';
  if (v4Configured()) return 'flutterwave_v4';
  return v3Live() ? 'flutterwave' : 'none';
}

// Bank list for a country's payout picker.
export async function listPayoutBanks(country = 'NG') {
  if (bachsConfigured()) return bachsBanks(country);
  if (v4Configured()) return v4ListBanks(country);
  if (v3Live()) return v3ListBanks(country);
  return { ok: true, banks: [] };
}

// Send a payout to a saved destination `d`. Returns { ok, transferId, status, recipientName, detail? }.
export async function sendPayout(d, { amount, currency, reference, narration }) {
  if (bachsConfigured()) return bachsPayout(d, { amount, currency, reference, narration });
  if (v4Configured()) return v4CreateTransfer({ ...d, currency }, { amount, reference, narration });
  if (v3Live()) return v3Transfer({ bankCode: d.bankCode, accountNumber: d.accountNumber, amount, currency, reference, narration });
  return { ok: false, detail: 'Live payments are not configured.' };
}
