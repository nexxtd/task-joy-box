import { PLAN_LIMITS, normalizePlanTier } from '@/lib/planLimits';

export type PlanTier = 'free' | 'premium' | 'pro' | string;

/** Same normalizer as planLimits so every tier check agrees ('Pro', 'PRO' and 'pro' are all Pro). */
export function normalizeTier(tier?: string | null): 'free' | 'premium' | 'pro' {
  return normalizePlanTier(tier);
}

/**
 * Files/images allowed per task or note. Read from PLAN_LIMITS (Premium 15,
 * Pro 25) so the client matches what the pricing page promises and what the
 * server enforces in SERVER_PLAN_LIMITS.taskMedia — it used to hard-code
 * 10/20, which capped Pro users below their plan.
 */
export function getMediaLimit(tier?: string | null): number {
  return PLAN_LIMITS.taskMedia.maxPerTask[normalizeTier(tier)];
}

/** Max size of one uploaded file on this plan, in bytes (0 when uploads are not included). */
export function getMediaMaxFileBytes(tier?: string | null): number {
  return PLAN_LIMITS.taskMedia.maxFileSizeBytes[normalizeTier(tier)];
}

/** Max size of one uploaded file on this plan, in whole MB, for labels. */
export function getMediaMaxFileMb(tier?: string | null): number {
  return Math.round(getMediaMaxFileBytes(tier) / (1024 * 1024));
}

export function isMaxPlan(tier?: string | null): boolean {
  return normalizeTier(tier) === 'pro';
}

export function limitMessage(tier: string | null | undefined, limit: number): string {
  if (isMaxPlan(tier)) return `Limit reached (${limit} max)`;
  return 'Limit reached — upgrade for more';
}
