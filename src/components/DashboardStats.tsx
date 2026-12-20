import type { CSSProperties } from 'react';
import { useLanguage } from '@/context/LanguageContext';

type Stat = 'active' | 'completion' | 'focus' | 'streak';

interface StatsProps {
  active: number;
  completed: number;
  overdue: number;
  focusMinutes: number;
  streak: number;
  rate: number;
  onTasks: () => void;
  onFocus: () => void;
}

// These illustrations scale with the tile. Only the completion ring represents a fraction.
function StatIcon({ type, rate }: { type: Stat; rate: number }) {
  return (
    <svg className="dashboard-stat-icon" viewBox="0 0 84 84" fill="none" aria-hidden="true">
      <circle cx="42" cy="42" r="36" fill="currentColor" opacity=".08" />
      <g strokeLinecap="round" strokeLinejoin="round">
        {type === 'active' && (
          <g transform="rotate(9 42 42)">
            <rect x="15" y="21" width="40" height="51" rx="9" fill="currentColor" opacity=".18" transform="rotate(-22 35 45)" />
            <rect x="22" y="16" width="42" height="54" rx="9" fill="currentColor" />
            <rect x="26" y="20" width="34" height="46" rx="6" fill="white" />
            <rect x="34" y="12" width="18" height="11" rx="4" fill="currentColor" />
            <path d="m31 33 3 3 5-6m-8 16 3 3 5-6" stroke="currentColor" strokeWidth="3" />
            <path d="M45 34h9M45 47h9M32 58h22" stroke="currentColor" strokeWidth="3" opacity=".35" />
          </g>
        )}
        {type === 'completion' && (
          <>
            <circle cx="42" cy="42" r="26" stroke="currentColor" strokeWidth="9" opacity=".2" />
            {rate > 0 && (
              <circle cx="42" cy="42" r="26" pathLength="100" stroke="currentColor" strokeWidth="9"
                strokeDasharray={`${rate} 100`} transform="rotate(-90 42 42)" />
            )}
            <path d="m31 42 7 7 15-15" stroke="currentColor" strokeWidth="5" />
          </>
        )}
        {type === 'focus' && (
          <g transform="rotate(10 42 42)">
            <path d="M42 14v8m-6-9h12M60 26l4-4" stroke="currentColor" strokeWidth="6" />
            <circle cx="42" cy="46" r="26" fill="white" stroke="currentColor" strokeWidth="5" />
            <path d="M42 46V26a20 20 0 0 1 17 30z" fill="currentColor" opacity=".2" />
            <path d="M42 31v15l11 6" stroke="currentColor" strokeWidth="4" />
            <circle cx="42" cy="46" r="3" fill="currentColor" />
          </g>
        )}
        {type === 'streak' && (
          <>
            <path d="M42 73c-15 0-26-11-25-26 .5-9 6-17 12-21-1 9 3 13 6 14C43 31 43 20 39 9c13 6 22 18 20 31 4-2 6-5 7-8 13 23-4 41-24 41Z" fill="currentColor" />
            <path d="M44 41c0 10-13 14-13 22a12 11 0 0 0 23-2c0-8-6-16-10-20Z" fill="#ffda78" />
          </>
        )}
        <path d="M69 9v10m-5-5h10" stroke="currentColor" strokeWidth="3" opacity=".8" />
        <circle cx="10" cy="60" r="3" fill="currentColor" opacity=".45" />
      </g>
    </svg>
  );
}

export function DashboardStats({ active, completed, overdue, focusMinutes, streak, rate, onTasks, onFocus }: StatsProps) {
  const { t } = useLanguage();
  const stats = [
    {
      type: 'active', label: t('Tasks Active'), value: active, accent: 'purple',
      detail: overdue ? t('{{count}} overdue', { count: overdue }) : active ? t('All on time') : t('No open tasks'),
    },
    {
      type: 'completion', label: t('Completion'), value: `${rate}%`, accent: 'green',
      detail: completed + active
        ? t('{{done}} of {{total}} completed', { done: completed, total: completed + active })
        : t('No tasks yet'),
    },
    {
      type: 'focus', label: t('Deep Work'), value: `${(focusMinutes / 60).toFixed(1)}h`, accent: 'blue',
      detail: focusMinutes ? t('{{min}}m today', { min: focusMinutes }) : t('Start a focus session'),
    },
    {
      type: 'streak', label: t('Daily Streak'), value: `${streak}d`, accent: 'orange',
      detail: streak ? t('Keep it going') : t('Finish one task today'),
    },
  ] as const;

  return (
    <div className="dashboard-stats-grid">
      {stats.map(stat => (
        <button
          key={stat.type}
          type="button"
          className="dashboard-stat"
          style={{ '--stat-color': `var(--label-${stat.accent})` } as CSSProperties}
          onClick={stat.type === 'focus' ? onFocus : onTasks}
        >
          <span className="dashboard-stat-label">{stat.label}</span>
          <strong className="dashboard-stat-value tabular-nums">{stat.value}</strong>
          <span className="dashboard-stat-detail">{stat.detail}</span>
          <StatIcon type={stat.type} rate={rate} />
        </button>
      ))}
    </div>
  );
}
