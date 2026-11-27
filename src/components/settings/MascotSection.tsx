import React, { useEffect, useRef, useState } from 'react';
import { Lock, Check } from 'lucide-react';
import Mascot from '@/components/mascot/MascotFigure';
import { LevelBar } from '@/components/mascot/XpWidgets';
import { refreshXp, useXpSummary } from '@/components/mascot/useXp';
import { CustomColorPicker } from '@/components/shared/CustomColorPicker';
import { toast } from '@/hooks/use-toast';
import {
  DEFAULT_MASCOT, MASCOT_COLORS, MASCOT_LOOKS, MASCOT_MOODS, MASCOT_SPECIES,
  isMascotItemUnlocked, mascotLockReason,
  type MascotCatalogItem, type MascotConfig, type MascotTier,
} from '../../../shared/mascots';

interface MascotState { stored: MascotConfig; mascot: MascotConfig; tier: MascotTier; level: number }

const TIER_LABEL: Record<MascotTier, string> = { free: 'Free', premium: 'Premium', pro: 'Pro' };

/** Settings > Mascot: name, species, colour, accessory and mood. */
export const MascotSection: React.FC = () => {
  const [state, setState] = useState<MascotState | null>(null);
  const [draftName, setDraftName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const { summary } = useXpSummary();
  const nameTimer = useRef<number | undefined>();

  useEffect(() => {
    let alive = true;
    fetch('/api/xp/mascot', { credentials: 'include' })
      .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then((d: MascotState) => { if (alive) { setState(d); setDraftName(d.stored.name); } })
      .catch(() => { if (alive) setError("Couldn't load your mascot."); });
    return () => { alive = false; window.clearTimeout(nameTimer.current); };
  }, []);

  const save = async (patch: Partial<MascotConfig>) => {
    if (!state) return;
    const prev = state;
    const optimistic = { ...state.stored, ...patch };
    setState({ ...state, stored: optimistic, mascot: { ...state.mascot, ...patch } });
    setSaving(true);
    try {
      const res = await fetch('/api/xp/mascot', {
        method: 'PUT', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mascot: optimistic }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || 'Save failed');
      setState(data);
      toast({ title: 'Saved', duration: 1500 });
      void refreshXp();
    } catch (e) {
      setState(prev);
      setDraftName(prev.stored.name);
      toast({ title: "Couldn't save your mascot", description: e instanceof Error ? e.message : 'Please try again.', variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  const commitName = (value: string) => {
    const name = value.trim().slice(0, 24) || DEFAULT_MASCOT.name;
    if (state && name !== state.stored.name) void save({ name });
  };

  if (error) return <div className="p-4 bg-card border border-border rounded-xl text-sm text-muted-foreground">{error}</div>;
  if (!state) return <div className="p-4 bg-card border border-border rounded-xl text-sm text-muted-foreground">Loading…</div>;

  const { tier, level } = state;
  const preview = { ...state.stored, name: draftName || DEFAULT_MASCOT.name };

  const Picker = <T extends string>({ title, items, value, onPick, render }: {
    title: string; items: MascotCatalogItem<T>[]; value: T; onPick: (id: T) => void; render: (item: MascotCatalogItem<T>) => React.ReactNode;
  }) => (
    <div>
      <h3 className="text-sm font-semibold text-foreground mb-2">{title}</h3>
      <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-5 gap-2">
        {items.map(item => {
          const locked = !isMascotItemUnlocked(item, tier, level);
          const reason = mascotLockReason(item, tier, level);
          const selected = value === item.id;
          return (
            <button
              key={item.id}
              type="button"
              disabled={saving}
              onClick={() => {
                if (locked) { toast({ title: item.label + ' is locked', description: reason ? 'Unlocks at ' + reason + '.' : undefined }); return; }
                if (!selected) onPick(item.id);
              }}
              aria-pressed={selected}
              aria-label={item.label + (locked ? ' (locked: ' + reason + ')' : '')}
              className={'relative flex flex-col items-center gap-1 rounded-xl border p-2 text-xs transition-colors min-w-0 ' +
                (selected ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/60') + (locked ? ' opacity-60' : '')}
            >
              {render(item)}
              <span className="truncate max-w-full font-medium text-foreground">{item.label}</span>
              {locked && <span className="inline-flex items-center gap-0.5 text-[10px] text-muted-foreground truncate max-w-full"><Lock className="w-3 h-3 flex-shrink-0" />{reason}</span>}
              {selected && <Check className="absolute top-1 right-1 w-3.5 h-3.5 text-primary" />}
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="space-y-5">
      <div className="p-4 bg-card border border-border rounded-xl flex items-center gap-4 flex-wrap">
        <Mascot config={preview} size={112} />
        <div className="flex-1 min-w-[200px] space-y-3">
          <div>
            <label htmlFor="mascot-name" className="text-sm font-semibold text-foreground">Name</label>
            <input
              id="mascot-name"
              type="text"
              value={draftName}
              maxLength={24}
              onChange={e => {
                setDraftName(e.target.value);
                window.clearTimeout(nameTimer.current);
                const v = e.target.value;
                nameTimer.current = window.setTimeout(() => commitName(v), 800);
              }}
              onBlur={e => { window.clearTimeout(nameTimer.current); commitName(e.target.value); }}
              className="mt-1 w-full max-w-xs rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
          {summary && <LevelBar s={summary} />}
          <p className="text-xs text-muted-foreground">
            Plan: {TIER_LABEL[tier]}. {tier === 'free' ? 'Customise your fox; levelling unlocks accessories. Premium unlocks more mascots as you level up, Pro unlocks everything.'
              : tier === 'premium' ? 'New mascots and looks unlock as you level up. Pro unlocks everything.'
              : 'Every mascot and look is unlocked.'}
          </p>
        </div>
      </div>

      <div className="p-4 bg-card border border-border rounded-xl space-y-5">
        {Picker({ title: 'Mascot', items: MASCOT_SPECIES, value: state.stored.species, onPick: species => { void save({ species }); },
          render: item => <Mascot config={{ ...state.stored, species: item.id, look: 'none' }} size={48} /> })}
        <div>
          <h3 className="text-sm font-semibold text-foreground mb-2">Colour</h3>
          <div className="flex items-center gap-2 flex-wrap">
            {MASCOT_COLORS.map(c => (
              <button key={c} type="button" disabled={saving} onClick={() => c !== state.stored.color && save({ color: c })}
                aria-label={'Colour ' + c} aria-pressed={state.stored.color === c}
                className={'w-7 h-7 rounded-full border-2 transition-transform hover:scale-110 ' + (state.stored.color === c ? 'border-foreground' : 'border-transparent')}
                style={{ backgroundColor: c }} />
            ))}
            <CustomColorPicker value={state.stored.color} onChange={() => {}} onChangeComplete={hex => { if (/^#[0-9a-f]{6}$/i.test(hex) && hex.toLowerCase() !== state.stored.color) void save({ color: hex.toLowerCase() }); }} presets={MASCOT_COLORS} />
          </div>
        </div>
        {Picker({ title: 'Look', items: MASCOT_LOOKS, value: state.stored.look, onPick: look => { void save({ look }); },
          render: item => <Mascot config={{ ...state.stored, look: item.id }} size={48} /> })}
        {Picker({ title: 'Mood', items: MASCOT_MOODS, value: state.stored.mood, onPick: mood => { void save({ mood }); },
          render: item => <Mascot config={{ ...state.stored, mood: item.id }} size={48} /> })}
        {(state.mascot.species !== state.stored.species || state.mascot.look !== state.stored.look || state.mascot.mood !== state.stored.mood) && (
          <p className="text-xs text-muted-foreground">Some of your choices are locked on your current plan, so the original look is shown. They come back when you upgrade again.</p>
        )}
      </div>
    </div>
  );
};

export default MascotSection;
