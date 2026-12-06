// Server-enforced settings, shown as one card per group. Every change saves
// immediately and the server cache is cleared, so it applies within seconds.
import React, { memo, useMemo, useState } from 'react';
import { toast } from '@/hooks/use-toast';
import { PillSwitch } from '@/components/settings/SettingsUI';
import { CustomSelect } from '@/components/shared/CustomPickers';
import { SETTINGS_KEYS } from '../../../shared/settingsKeys';
import { useAdminData } from './useAdminData';
import { ALL_SETTINGS_GROUPS, isSettingRowHidden, type SystemSetting, type SystemSettingGroup } from './adminSettingsConfig';
import { AdminCard, AdminPageHeader, adminCls } from './AdminUI';

const SettingRow = memo(function SettingRow({ row, value, saving, onSave }: { row: SystemSetting; value: string; saving: boolean; onSave: (row: SystemSetting, v: string) => void }) {
  const current = row.key === SETTINGS_KEYS.xpLevelThresholds && value.startsWith('[')
    ? value.slice(1, -1).split(',').map(s => s.trim()).join(', ')
    : value;
  return (
    <div className={`flex gap-3 border-b border-border/60 py-4 first:pt-0 last:border-0 last:pb-0 ${row.type === 'boolean' ? 'flex-row items-center justify-between' : 'flex-col sm:flex-row sm:items-center sm:justify-between'}`}>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-foreground">{row.label}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">{row.description}</p>
      </div>
      <div className="flex flex-shrink-0 items-center gap-2">
        {row.type === 'boolean' ? (
          <PillSwitch checked={current === 'true'} disabled={saving} onChange={() => onSave(row, current === 'true' ? 'false' : 'true')} label={row.label} />
        ) : row.type === 'select' ? (
          <CustomSelect ariaLabel={row.label} value={current} onChange={v => onSave(row, v)} disabled={saving} className="h-9 w-full sm:w-56" options={row.options || []} />
        ) : (
          <div className={`flex items-center gap-2 ${row.type === 'text' || row.type === 'password' ? 'w-full sm:w-80' : 'w-full sm:w-56'}`}>
            <div className="relative flex-1">
              {row.type === 'currency' && <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">$</span>}
              <input
                key={`${row.key}-${current}`}
                type={row.type === 'currency' || row.type === 'number' ? 'number' : row.type === 'password' ? 'password' : 'text'}
                step="any"
                min="0"
                defaultValue={current}
                placeholder={row.type === 'password' ? 'Enter secret…' : row.defaultValue}
                onBlur={e => { const v = e.target.value.trim(); if ((v || row.allowEmpty) && v !== current) onSave(row, v); }}
                onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                className={`${adminCls.input} ${row.type === 'currency' ? 'pl-7' : ''}`}
              />
            </div>
            {row.suffix && <span className="whitespace-nowrap text-xs text-muted-foreground">{row.suffix}</span>}
          </div>
        )}
      </div>
    </div>
  );
});

const GroupCard: React.FC<{ group: SystemSettingGroup; settings: Record<string, string>; savingKey: string | null; onSave: (row: SystemSetting, v: string) => void }> = ({ group, settings, savingKey, onSave }) => {
  const rows = group.rows.filter(r => !isSettingRowHidden(r.key, settings));
  if (rows.length === 0) return null;
  return (
    <AdminCard title={group.label} description={group.description}>
      {rows.map(row => (
        <SettingRow key={row.key} row={row} value={String(settings[row.key] ?? row.defaultValue ?? '')} saving={savingKey === row.key} onSave={onSave} />
      ))}
      {group.id === 'pricing' && (
        <p className="mt-4 rounded-lg bg-muted/40 p-3 text-xs text-muted-foreground">
          Prices are read by the pricing page through a 30-second cache. Saving here clears that cache, so a refresh of the pricing page shows the new price.
        </p>
      )}
    </AdminCard>
  );
};

/** Without a title it renders only the group cards, for embedding under another section. */
const AdminSettingsSection: React.FC<{ title?: string; description?: string; groupIds: string[] }> = ({ title, description, groupIds }) => {
  const { settings, setSettings, loading } = useAdminData();
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const groups = useMemo(() => groupIds.map(id => ALL_SETTINGS_GROUPS.find(g => g.id === id)).filter(Boolean) as SystemSettingGroup[], [groupIds]);

  const save = React.useCallback(async (row: SystemSetting, value: string) => {
    setSavingKey(row.key);
    // Optimistic: flip the control immediately, roll back if the server refuses.
    let previous: string | undefined;
    setSettings(prev => { previous = prev[row.key]; return { ...prev, [row.key]: value }; });
    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
        body: JSON.stringify({ key: row.key, value }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Server answered ${res.status}`);
      const stored = typeof data?.value === 'string' ? data.value : value;
      setSettings(prev => ({ ...prev, [row.key]: stored }));
      toast({ title: `${row.label} saved`, description: 'Applies within a few seconds.' });
    } catch (e: any) {
      setSettings(prev => { const next = { ...prev }; if (previous === undefined) delete next[row.key]; else next[row.key] = previous; return next; });
      toast({ title: `Couldn't save ${row.label}`, description: e.message || 'Server error', variant: 'destructive' });
    } finally {
      setSavingKey(null);
    }
  }, [setSettings]);

  return (
    <div className="space-y-6">
      {title && <AdminPageHeader title={title} description={description || ''} />}
      {loading && Object.keys(settings).length === 0 ? (
        <AdminCard><p className="text-sm text-muted-foreground">Loading current values…</p></AdminCard>
      ) : groups.map(g => <GroupCard key={g.id} group={g} settings={settings} savingKey={savingKey} onSave={save} />)}
    </div>
  );
};

export default AdminSettingsSection;
