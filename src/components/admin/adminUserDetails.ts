import type { UserRow } from './adminTypes';

/**
 * Loads the full admin profile for a user. Falls back to the row we already
 * have so clicking a user always opens a profile, even if the detailed
 * endpoint is temporarily unavailable.
 */
export async function fetchUserDetails(userId: number, users: UserRow[]): Promise<any | null> {
  const row = users.find(item => item.id === userId);
  const fallback = row ? { user: { ...row }, featureUsage: {} } : null;
  try {
    const res = await fetch(`/api/admin/users/${userId}/full-details`, { credentials: 'include' });
    if (res.ok) return await res.json();
  } catch { /* fall through to fallback */ }
  return fallback;
}
