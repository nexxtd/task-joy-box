export function dailyAiKey(userId?: number) {
  return `planora_ai_msg_count_${userId || 'anon'}_${new Date().toISOString().slice(0, 10)}`;
}

export function dailyAiCount(userId?: number) {
  try { return Number(localStorage.getItem(dailyAiKey(userId))) || 0; } catch { return 0; }
}

export function recordAiMessage(userId?: number) {
  const count = dailyAiCount(userId) + 1;
  try { localStorage.setItem(dailyAiKey(userId), String(count)); } catch { /* Storage unavailable */ }
  return count;
}
