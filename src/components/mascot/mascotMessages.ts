import type { XpSummary } from './useXp';

export interface MascotMessageContext {
  dueTodayOpen?: number;
  hour?: number;
  referral?: string | null;
}

/** Short, kind lines from the mascot. Highest-priority situation wins. */
export function pickMascotMessage(s: XpSummary | null, ctx: MascotMessageContext = {}): { text: string; mood?: 'cheer' | 'calm' | 'focus' | 'happy' } {
  const hour = ctx.hour ?? new Date().getHours();
  if (ctx.referral) return { text: ctx.referral, mood: 'cheer' };
  if (!s) return { text: 'Ready to start it?' };
  if (s.streakAtRisk && hour >= 18) return { text: `Your ${s.streak}-day streak ends at midnight. One small task keeps it going.`, mood: 'focus' };
  const due = ctx.dueTodayOpen ?? 0;
  if (due === 1) return { text: "One task left. You've got this.", mood: 'happy' };
  if (due > 1 && hour < 20) return { text: `${due} tasks due today. Ready to start it?` };
  if (s.todayXp >= 50) return { text: `Great day. +${s.todayXp} XP so far.`, mood: 'cheer' };
  if (s.todayXp > 0) return { text: `Nice work. +${s.todayXp} XP today.`, mood: 'happy' };
  if (s.sessionsToday === 0 && hour >= 10 && hour < 17) return { text: 'Time for a Deep Focus session?', mood: 'calm' };
  if (hour < 12) return { text: 'Good morning. Ready to start it?' };
  return { text: 'Ready to start it?' };
}

/** Recent referral notification (emitted by the referral feature as type referral_*), if any. */
export async function fetchReferralMessage(): Promise<string | null> {
  try {
    const res = await fetch('/api/notifications', { credentials: 'include' });
    if (!res.ok) return null;
    const data = await res.json();
    const list: any[] = Array.isArray(data?.notifications) ? data.notifications : [];
    const weekAgo = Date.now() - 7 * 86400000;
    const hit = list.find(n => typeof n?.type === 'string' && n.type.startsWith('referral_') && !n.read && Date.parse(String(n.createdAt || '').replace(' ', 'T')) >= weekAgo);
    if (!hit) return null;
    if (hit.type === 'referral_paid') return `Your friend upgraded. ${hit.message || 'Credits are on the way.'}`;
    if (hit.type === 'referral_credit' || hit.type === 'referral_credits') return `You earned credits! ${hit.message || ''}`.trim();
    return String(hit.message || hit.title || '').slice(0, 140) || null;
  } catch {
    return null;
  }
}
