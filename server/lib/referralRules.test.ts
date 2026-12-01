import { describe, it, expect } from 'vitest';
import {
  validateCustomCodeFormat, normalizeCode, generateRandomCode, applyFriendDiscount, computeCreatorEarning,
  isWithinEarningWindow, addMonths, earningAvailableAt, resolveEarningStatus, isPayoutEligible, canAffordReward,
  stackRewardEnd, creditsForPayment, checkDeviceLock, checkCodeUse, rankLeaderboard, DAY_MS,
} from './referralRules';

describe('custom code validation', () => {
  it('accepts 4-16 alphanumeric codes', () => {
    expect(validateCustomCodeFormat('anna2024')).toBeNull();
    expect(validateCustomCodeFormat('ABCD')).toBeNull();
    expect(validateCustomCodeFormat('A'.repeat(16))).toBeNull();
  });
  it('rejects bad length or characters', () => {
    expect(validateCustomCodeFormat('abc')).toMatch(/at least 4/);
    expect(validateCustomCodeFormat('A'.repeat(17))).toMatch(/at most 16/);
    expect(validateCustomCodeFormat('ab-cd')).toMatch(/letters and numbers/);
    expect(validateCustomCodeFormat('')).toMatch(/Enter/);
  });
  it('blocks official-looking and rude codes, including digit swaps', () => {
    expect(validateCustomCodeFormat('admin')).toMatch(/official/);
    expect(validateCustomCodeFormat('PlanoraTeam')).toMatch(/official/);
    expect(validateCustomCodeFormat('SUPPORT1')).toMatch(/official/);
    expect(validateCustomCodeFormat('adm1n99')).toMatch(/official/);
    expect(validateCustomCodeFormat('staffpick')).toMatch(/official/);
    expect(validateCustomCodeFormat('sh1tcode')).toMatch(/not allowed/);
  });
  it('normalizes to upper case without spaces', () => {
    expect(normalizeCode(' ab cd ')).toBe('ABCD');
  });
  it('generates random codes that pass validation format', () => {
    const c = generateRandomCode(8);
    expect(c).toMatch(/^[A-Z0-9]{8}$/);
  });
});

describe('discount and creator earnings', () => {
  it('applies the friend discount', () => {
    expect(applyFriendDiscount(10, 10)).toEqual({ discountUsd: 1, finalUsd: 9 });
    expect(applyFriendDiscount(4.99, 10)).toEqual({ discountUsd: 0.5, finalUsd: 4.49 });
  });
  it('computes creator cut on the amount actually paid', () => {
    expect(computeCreatorEarning(9, 10)).toBe(0.9);
    expect(computeCreatorEarning(0, 10)).toBe(0);
    expect(computeCreatorEarning(19.99, 10)).toBe(2);
  });
  it('limits earnings to the window from first payment', () => {
    const first = new Date('2026-01-31T00:00:00Z');
    expect(addMonths(first, 1).toISOString().slice(0, 10)).toBe('2026-02-28');
    expect(isWithinEarningWindow(null, 12)).toBe(true);
    expect(isWithinEarningWindow(first, 12, new Date('2026-12-30T00:00:00Z'))).toBe(true);
    expect(isWithinEarningWindow(first, 12, new Date('2027-02-01T00:00:00Z'))).toBe(false);
  });
  it('holds earnings for 30 days, then they are payable', () => {
    const paid = new Date('2026-03-01T00:00:00Z');
    const avail = earningAvailableAt(paid, 30);
    expect(avail.getTime() - paid.getTime()).toBe(30 * DAY_MS);
    expect(resolveEarningStatus('held', avail, new Date('2026-03-15T00:00:00Z'))).toBe('held');
    expect(resolveEarningStatus('held', avail, new Date('2026-04-01T00:00:00Z'))).toBe('payable');
    expect(resolveEarningStatus('reversed', avail, new Date('2026-04-01T00:00:00Z'))).toBe('reversed');
  });
  it('enforces the minimum payout', () => {
    expect(isPayoutEligible(49.99, 50)).toBe(false);
    expect(isPayoutEligible(50, 50)).toBe(true);
    expect(isPayoutEligible(0, 0)).toBe(false);
  });
});

describe('credits and rewards', () => {
  it('awards credits once at the first payment only', () => {
    expect(creditsForPayment({ isFirstPayment: true, alreadyAwarded: 0, creditsPerReferral: 10, blocked: false })).toBe(10);
    expect(creditsForPayment({ isFirstPayment: false, alreadyAwarded: 0, creditsPerReferral: 10, blocked: false })).toBe(0);
    expect(creditsForPayment({ isFirstPayment: true, alreadyAwarded: 10, creditsPerReferral: 10, blocked: false })).toBe(0);
    expect(creditsForPayment({ isFirstPayment: true, alreadyAwarded: 0, creditsPerReferral: 10, blocked: true })).toBe(0);
  });
  it('checks balance before spending', () => {
    expect(canAffordReward(20, 20)).toBe(true);
    expect(canAffordReward(19, 20)).toBe(false);
  });
  it('stacks reward time on remaining plan time', () => {
    const now = new Date('2026-05-01T00:00:00Z');
    expect(stackRewardEnd(null, 7, now).toISOString()).toBe('2026-05-08T00:00:00.000Z');
    expect(stackRewardEnd('2026-05-10T00:00:00Z', 7, now).toISOString()).toBe('2026-05-17T00:00:00.000Z');
    expect(stackRewardEnd('2026-04-10T00:00:00Z', 7, now).toISOString()).toBe('2026-05-08T00:00:00.000Z');
  });
});

describe('abuse rules', () => {
  const base = { codeExists: true, codeStatus: 'active', ownerUserId: 1, userId: 2, alreadyReferred: false, hasPaidBefore: false };
  it('accepts a normal code use', () => expect(checkCodeUse(base)).toBeNull());
  it('blocks self referrals, repeats, paused codes and repeat buyers', () => {
    expect(checkCodeUse({ ...base, userId: 1 })).toMatch(/own code/);
    expect(checkCodeUse({ ...base, alreadyReferred: true })).toMatch(/already/);
    expect(checkCodeUse({ ...base, codeStatus: 'paused' })).toMatch(/not active/);
    expect(checkCodeUse({ ...base, codeStatus: 'banned' })).toMatch(/not active/);
    expect(checkCodeUse({ ...base, ownerBanned: true })).toMatch(/not active/);
    expect(checkCodeUse({ ...base, hasPaidBefore: true })).toMatch(/first plan/);
    expect(checkCodeUse({ ...base, codeExists: false })).toMatch(/doesn't exist/);
  });
  it('device lock', () => {
    const d = { deviceId: 'dev1', referrerDeviceIds: [], deviceAlreadyReferredUserId: null, referredUserId: 5, deviceAccountOwnerUserId: null };
    expect(checkDeviceLock(d)).toBeNull();
    expect(checkDeviceLock({ ...d, referrerDeviceIds: ['dev1'] })).toMatch(/code owner/);
    expect(checkDeviceLock({ ...d, deviceAlreadyReferredUserId: 9 })).toMatch(/already referred/);
    expect(checkDeviceLock({ ...d, deviceAlreadyReferredUserId: 5 })).toBeNull();
    expect(checkDeviceLock({ ...d, deviceAccountOwnerUserId: 3 })).toMatch(/another account/);
    expect(checkDeviceLock({ ...d, deviceId: '' })).toBeNull();
  });
});

describe('leaderboard', () => {
  it('ranks by paid friends and hides names unless opted in', () => {
    const rows = rankLeaderboard([
      { userId: 1, name: 'Ann', paidFriends: 3, showName: true },
      { userId: 2, name: 'Bob', paidFriends: 5, showName: false },
      { userId: 3, name: 'Cy', paidFriends: 3, showName: false },
      { userId: 4, name: 'Zero', paidFriends: 0, showName: true },
    ], 3);
    expect(rows.map(r => r.rank)).toEqual([1, 2, 2]);
    expect(rows[0].displayName).toBe('Hidden user');
    expect(rows[1].displayName).toBe('Ann');
    expect(rows[2].displayName).toBe('Cy');
    expect(rows[2].isYou).toBe(true);
  });
});

import { milestonesDue, nextMilestone, parseCreatorAnswers, totalFollowers, REFERRAL_MILESTONES } from './referralRules';

describe('referral milestones', () => {
  it('returns every reached milestone not granted yet, lowest first', () => {
    expect(milestonesDue(0, []).length).toBe(0);
    expect(milestonesDue(1, []).map(m => m.threshold)).toEqual([1]);
    expect(milestonesDue(6, [1]).map(m => m.threshold)).toEqual([3, 5]);
    expect(milestonesDue(100, REFERRAL_MILESTONES.map(m => m.threshold))).toEqual([]);
  });
  it('finds the next milestone ahead', () => {
    expect(nextMilestone(0)?.threshold).toBe(1);
    expect(nextMilestone(3)?.threshold).toBe(5);
    expect(nextMilestone(1000)).toBeNull();
  });
});

describe('creator application answers', () => {
  const good = {
    region: 'United States', languages: 'English',
    channels: [{ platform: 'YouTube', url: 'https://youtube.com/@me', followers: '12,000' }, { platform: 'TikTok', url: 'https://tiktok.com/@me', followers: 3000 }],
    niche: 'Productivity', postingFrequency: 'Weekly', examples: ['https://youtube.com/watch?v=1'], planoraUsage: '3-12 months',
    contentPlan: 'A weekly planning series showing how I organize my week in Planora, plus a short monthly review video with tips.',
    whyPlanora: 'I use it every day and my audience keeps asking which planner I use.', agreedDisclosure: true,
  };
  it('accepts a complete application and parses follower counts', () => {
    const r = parseCreatorAnswers(good);
    expect('answers' in r).toBe(true);
    if ('answers' in r) expect(totalFollowers(r.answers.channels)).toBe(15000);
  });
  it('rejects missing or weak answers', () => {
    expect(parseCreatorAnswers({ ...good, channels: [] })).toEqual({ error: expect.stringMatching(/channel/) });
    expect(parseCreatorAnswers({ ...good, channels: [{ platform: 'YouTube', url: 'youtube.com' }] })).toEqual({ error: expect.stringMatching(/https/) });
    expect(parseCreatorAnswers({ ...good, contentPlan: 'short' })).toEqual({ error: expect.stringMatching(/content plan/) });
    expect(parseCreatorAnswers({ ...good, agreedDisclosure: false })).toEqual({ error: expect.stringMatching(/disclose/) });
  });
});
