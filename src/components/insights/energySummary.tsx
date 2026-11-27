import React from 'react';
import type { WidgetMetricHeaderProps } from '@/components/shared/WidgetMetricHeader';
import { fetchEnergyRemoteCached } from '@/lib/insightsCache';
import {
  ENERGY_SLOTS,
  ENERGY_STORAGE_KEY,
  ENERGY_UPDATED_EVENT,
  mergeEnergyWithRemote,
  readEnergyHistory,
  energyLevelColor,
  type EnergyEntry,
  type EnergyAnalysis,
  type EnergySlot,
} from '@/utils/energyStats';

/**
 * Background revalidation: merge server energy rows (other devices) into the
 * local copy and notify listeners only when something actually changed.
 * The local copy renders first, so widgets never wait on this.
 */
export async function revalidateEnergyHistory(): Promise<void> {
  try {
    const remote = await fetchEnergyRemoteCached(false);
    if (!Array.isArray(remote)) return;
    const local = readEnergyHistory();
    const merged = mergeEnergyWithRemote<EnergyEntry>(local, remote as EnergyEntry[]);
    if (JSON.stringify(merged) === JSON.stringify(local)) return;
    localStorage.setItem(ENERGY_STORAGE_KEY, JSON.stringify(merged));
    window.dispatchEvent(new Event(ENERGY_UPDATED_EVENT));
  } catch { /* offline: keep local copy */ }
}

type T = (phrase: string, vars?: Record<string, string | number>) => string;

const levelWord = (avg: number) => (avg >= 2.5 ? 'High' : avg >= 1.5 ? 'Medium' : avg > 0 ? 'Low' : '—');

/**
 * KPI strip for energy widgets (Dashboard + Insights). Built from the live
 * local energy history, so it changes the moment an entry is logged
 * (useEnergyAnalysis listens to ENERGY_UPDATED_EVENT).
 */
export function buildEnergyWidgetHeader(
  analysis: EnergyAnalysis,
  t: T,
  navigate: (path: string) => void,
  linkTo: 'insights' | 'settings' = 'insights',
): WidgetMetricHeaderProps {
  const loggedToday = (Object.keys(analysis.today) as EnergySlot[]).filter(s => analysis.today[s]).length;
  const slotAvgs = ENERGY_SLOTS.map(s => analysis.slots[s.id]).filter(s => s.logged > 0);
  const weekAvg = slotAvgs.length
    ? slotAvgs.reduce((sum, s) => sum + s.avg * s.logged, 0) / slotAvgs.reduce((n, s) => n + s.logged, 0)
    : 0;
  const delta = analysis.trendDelta;
  const peakLabel = analysis.peak ? ENERGY_SLOTS.find(s => s.id === analysis.peak)?.label ?? '' : '';
  return {
    headline: `${loggedToday}/3`,
    headlineLabel: t('energy checks today'),
    trend: {
      label: analysis.checksCount === 0
        ? t('No check-ins this week')
        : `${delta >= 0 ? '+' : ''}${delta.toFixed(1)} ${t('vs prev 7d')}`,
      direction: Math.abs(delta) < 0.05 ? 'flat' : delta > 0 ? 'up' : 'down',
      positiveIsGood: true,
    },
    breakdown: [
      { label: t('7-day avg'), value: t(levelWord(weekAvg)), tone: weekAvg >= 2.5 ? 'ok' : weekAvg >= 1.5 ? 'warn' : weekAvg > 0 ? 'bad' : 'default' },
      { label: t('Peak'), value: peakLabel ? t(peakLabel) : '—', tone: 'primary' },
      { label: t('Days logged'), value: analysis.daysLogged },
      { label: t('Checks'), value: analysis.checksCount },
    ],
    linkLabel: linkTo === 'insights' ? t('Energy insights') : t('Log energy'),
    onLinkClick: () => navigate(linkTo === 'insights' ? '/insights' : '/settings?tab=energy'),
  };
}

/** Today's three slots plus the 7-day average per slot (Dashboard energy widget body). */
export const EnergyTodayBody: React.FC<{
  analysis: EnergyAnalysis;
  enabled: boolean;
  large?: boolean;
  t: T;
  onLog: () => void;
}> = ({ analysis, enabled, large, t, onLog }) => {
  if (!enabled) {
    return (
      <div className="py-3 text-center">
        <p className="text-xs text-muted-foreground">{t('Energy tracking is turned off.')}</p>
        <button type="button" onClick={onLog} className="mt-2 text-[11px] font-bold text-primary hover:underline">{t('Turn it on in Settings')}</button>
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-3 gap-2">
        {ENERGY_SLOTS.map(slot => {
          const level = analysis.today[slot.id];
          const stat = analysis.slots[slot.id];
          return (
            <div key={slot.id} className="rounded-lg border border-border bg-muted/30 p-2 min-w-0">
              <p className="text-[10px] font-semibold text-muted-foreground truncate">{t(slot.label)}</p>
              <div className="mt-1 flex items-center gap-1.5 min-w-0">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ background: level ? energyLevelColor(level) : 'hsl(var(--muted-foreground) / 0.3)' }}
                />
                <span className="text-xs font-bold text-foreground truncate">{level ? t(level.charAt(0).toUpperCase() + level.slice(1)) : t('Not logged')}</span>
              </div>
              {large && (
                <p className="mt-1 text-[10px] text-muted-foreground truncate">
                  {stat.logged > 0 ? t('7d avg {{v}}', { v: t(levelWord(stat.avg)) }) : t('No data')}
                </p>
              )}
            </div>
          );
        })}
      </div>
      {analysis.peak && analysis.trough && analysis.peak !== analysis.trough && (
        <p className="text-[11px] text-muted-foreground leading-snug">
          {t('Best focus window: {{peak}}. Lowest: {{trough}} — schedule lighter tasks then.', {
            peak: t(ENERGY_SLOTS.find(s => s.id === analysis.peak)?.label ?? ''),
            trough: t(ENERGY_SLOTS.find(s => s.id === analysis.trough)?.label ?? ''),
          })}
        </p>
      )}
      <button type="button" onClick={onLog} className="text-[11px] font-bold text-primary hover:underline">{t('Log energy')}</button>
    </div>
  );
};
