// EFIKO — subscription plans (Billing Phase 2). The four packages, their UGX pricing, monthly
// Efiko-credit allocation and headline features. Prices/allocations are NOT hardcoded across the
// app: they live here as seed defaults and can be overridden at runtime (operator edit later)
// via the kv 'config' store, so admins can change pricing without a code change.
import { kvGet, kvPut } from './kv.js';

const CONFIG = 'config';
const KEY = 'subscription_plans';

// Seed defaults (UGX). Annual = ~10× monthly (two months free), per spec Part 3.
const DEFAULT_PLANS = [
  {
    id: 'free', name: 'Efiko Free', slug: 'free', priceMonthly: 0, priceAnnual: 0, currency: 'UGX',
    monthlyCredits: 5000, isPublic: true, order: 1,
    tagline: 'Start learning, free forever',
    features: ['Basic AI tutor', 'Selected free courses', 'Quizzes & practice', 'Community access', 'Limited ThinkSpace notes', '5,000 Efiko Credits / month']
  },
  {
    id: 'starter', name: 'Efiko Starter', slug: 'starter', priceMonthly: 9900, priceAnnual: 99000, currency: 'UGX',
    monthlyCredits: 25000, isPublic: true, order: 2,
    tagline: 'Regular academic support',
    features: ['25,000 Efiko Credits / month', 'More AI tutor access', 'Standard courses', 'Interactive whiteboard', 'Voice explanations', 'Expanded ThinkSpace', 'Progress reports']
  },
  {
    id: 'scholar', name: 'Efiko Scholar', slug: 'scholar', priceMonthly: 19900, priceAnnual: 199000, currency: 'UGX',
    monthlyCredits: 75000, isPublic: true, order: 3, popular: true,
    tagline: 'For serious university learners',
    features: ['75,000 Efiko Credits / month', 'Advanced AI tutor', 'Full course catalogue', 'Advanced whiteboard', 'Document-assisted learning', 'Learning analytics', 'Certificates for eligible courses']
  },
  {
    id: 'scholar_pro', name: 'Efiko Scholar Pro', slug: 'scholar-pro', priceMonthly: 39900, priceAnnual: 399000, currency: 'UGX',
    monthlyCredits: 200000, isPublic: true, order: 4,
    tagline: 'Intensive learners & researchers',
    features: ['200,000 Efiko Credits / month', 'Priority AI access', 'Advanced document & research support', 'Extensive whiteboard', 'Full ThinkSpace', 'Advanced analytics', 'Priority support']
  }
];

// All plans (admin view): stored override if present, else seed defaults.
export async function getPlans() {
  const stored = await kvGet(CONFIG, KEY);
  return Array.isArray(stored?.plans) && stored.plans.length ? stored.plans : DEFAULT_PLANS;
}

// Public plans only, ordered — for the pricing page.
export async function getPublicPlans() {
  return (await getPlans()).filter((p) => p.isPublic !== false).sort((a, b) => (a.order || 0) - (b.order || 0));
}

export async function getPlan(id) {
  return (await getPlans()).find((p) => p.id === id) || null;
}

// Operator override of the plan set (used by the admin billing config later).
export async function savePlans(plans) {
  await kvPut(CONFIG, KEY, { plans, updatedAt: Date.now() });
  return plans;
}
