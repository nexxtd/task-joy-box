import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Lock, Check, RotateCcw, Hand, Shirt, Crown, Footprints, Sparkles, UserRound, GraduationCap, Undo2 } from 'lucide-react';
import Mascot3D, { buildCharacter, LEG_LEN, type Anchors } from './Mascot3D';
import { refreshXp } from './useXp';
import { toast } from '@/hooks/use-toast';
import {
  DEFAULT_MASCOT, MASCOT_SPECIES, MASCOT_STAGES, WEARABLES, WEARABLE_SLOTS,
  isMascotItemUnlocked, mascotLockReason, mascotStage, nextMascotStage, speciesInfo,
  type MascotConfig, type MascotSpecies, type MascotTier, type WearableItem, type WearableSlot,
} from '../../../shared/mascots';
import './mascot.css';

export interface MascotState { stored: MascotConfig; mascot: MascotConfig; tier: MascotTier; level: number }

type Tab = 'character' | WearableSlot;
const TAB_ICON: Record<Tab, React.ComponentType<{ className?: string }>> = {
  character: UserRound, hat: GraduationCap, top: Shirt, bottom: Shirt, feet: Footprints, accessory: Crown,
};
const TIER_LABEL: Record<MascotTier, string> = { free: 'Free', premium: 'Premium', pro: 'Pro' };

/** Where to point the tile camera so a single wearable fills its tile. */
function focusFor(item: WearableItem, a: Anchors): { centerY: number; zoom: number } {
  switch (item.slot) {
    case 'hat': return { centerY: a.topY - 26, zoom: 2.1 };
    case 'top': return item.id === 'cape' ? { centerY: (a.torsoY + a.bottomY) / 2 + 14, zoom: 1.25 } : { centerY: (a.torsoY + a.bottomY) / 2, zoom: 1.5 };
    case 'bottom': return { centerY: a.bottomY + 12, zoom: 1.9 };
    case 'feet': return { centerY: a.bottomY + LEG_LEN + 2, zoom: 2.4 };
    default:
      if (item.id === 'glasses') return { centerY: a.faceY - 6, zoom: 2.4 };
      if (item.id === 'bowtie' || item.id === 'medal') return { centerY: a.torsoY + 14, zoom: 2.2 };
      if (item.id === 'headphones') return { centerY: (a.topY + a.faceY) / 2, zoom: 1.5 };
      if (item.id === 'aura') return { centerY: (a.topY + a.bottomY) / 2, zoom: 0.85 };
      return { centerY: a.torsoY + 8, zoom: 1.5 };
  }
}

function useBoxWidth<T extends HTMLElement>(): [React.RefObject<T>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setW(el.clientWidth);
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

/** The mascot stage (drag to rotate) + tabbed wardrobe. Persists to /api/xp/mascot. */
export const MascotWardrobe: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const [state, setState] = useState<MascotState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState<Tab>('hat');
  const [tryOn, setTryOn] = useState<{ slot: Tab; id: string } | null>(null);
  const [spin, setSpin] = useState(0);
  const [cheer, setCheer] = useState(0);
  const [stageRef, stageW] = useBoxWidth<HTMLDivElement>();

  useEffect(() => {
    let alive = true;
    fetch('/api/xp/mascot', { credentials: 'include' })
      .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then((d: MascotState) => { if (alive) setState(d); })
      .catch(() => { if (alive) setError("Couldn't load your mascot."); });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!cheer) return;
    const t = window.setTimeout(() => setCheer(0), 2000);
    return () => window.clearTimeout(t);
  }, [cheer]);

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
      setCheer(Date.now());
      void refreshXp();
    } catch (e) {
      setState(prev);
      toast({ title: "Couldn't save your mascot", description: e instanceof Error ? e.message : 'Please try again.', variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  const preview: MascotConfig | null = useMemo(() => {
    if (!state) return null;
    const base = { ...state.mascot };
    if (tryOn) {
      if (tryOn.slot === 'character') base.species = tryOn.id as MascotSpecies;
      else base[tryOn.slot] = tryOn.id;
    }
    return base;
  }, [state, tryOn]);

  if (error) return <div className="p-4 bg-card border border-border rounded-2xl text-sm text-muted-foreground">{error}</div>;
  if (!state || !preview) return <div className="p-6 bg-card border border-border rounded-2xl text-sm text-muted-foreground min-h-[320px] flex items-center justify-center">Loading your mascot…</div>;

  const { tier, level } = state;
  const species = speciesInfo(preview.species);
  const stage = mascotStage(level);
  const next = nextMascotStage(level);
  const anchors = buildCharacter(state.mascot.species, stage.stage).a;
  const stageSize = Math.max(200, Math.min(compact ? 300 : 380, (stageW || 320) - 24));
  const tabs: Array<{ id: Tab; label: string }> = [{ id: 'character', label: 'Characters' }, ...WEARABLE_SLOTS];
  const itemsFor = (t: Tab) => (t === 'character' ? MASCOT_SPECIES : WEARABLES.filter(w => w.slot === t));
  const unlockedCount = (t: Tab) => itemsFor(t).filter(i => isMascotItemUnlocked(i, tier, level)).length;
  const equippedCount = (['hat', 'top', 'bottom', 'feet', 'accessory'] as const).filter(k => state.stored[k]).length;
  const nextUnlock = WEARABLES.filter(w => !isMascotItemUnlocked(w, tier, level) && w.level > level && (w.tier === 'free' || tier !== 'free'))
    .sort((a, b) => a.level - b.level)[0];
  const lockedChoice = (Object.keys(state.stored) as Array<keyof MascotConfig>).some(k => state.stored[k] !== state.mascot[k]);

  const pick = (t: Tab, id: string) => {
    if (saving) return;
    if (t === 'character') {
      if (state.stored.species !== id) void save({ species: id as MascotSpecies });
      return;
    }
    void save({ [t]: state.stored[t] === id ? null : id } as Partial<MascotConfig>);
  };

  return (
    <div className={'grid gap-4 ' + (compact ? 'xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]' : 'lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)]')}>
      {/* Stage */}
      <section className="m3d-stage rounded-2xl border border-border overflow-hidden flex flex-col min-w-0" aria-label="Your mascot">
        <div className="flex items-start justify-between gap-3 p-4 pb-0">
          <div className="min-w-0">
            <h2 className="text-lg font-black text-foreground truncate">{species.name}</h2>
            <p className="text-xs text-muted-foreground truncate">{species.label.replace(species.name + ' the ', 'The ')} · {species.blurb}</p>
          </div>
          <span className="flex-shrink-0 inline-flex items-center gap-1 rounded-full bg-primary/10 text-primary px-2.5 py-1 text-[11px] font-bold">
            <Sparkles className="w-3 h-3" />{stage.label}
          </span>
        </div>
        <div ref={stageRef} className="relative flex-1 flex items-center justify-center py-2 min-h-[240px]">
          <Mascot3D key={spin} config={preview} level={level} size={stageSize} mood={cheer ? 'cheer' : 'happy'} interactive angle={-22} />
          <div className="absolute bottom-2 left-1/2 -translate-x-1/2 text-[11px] text-muted-foreground bg-background/70 backdrop-blur rounded-full px-2.5 py-1 pointer-events-none">Drag to turn</div>
          <div className="absolute top-2 right-3 flex flex-col gap-1.5">
            <button type="button" onClick={() => setSpin(v => v + 1)} className="h-8 w-8 rounded-lg bg-background/80 border border-border flex items-center justify-center hover:bg-muted" title="Reset view" aria-label="Reset view"><RotateCcw className="w-4 h-4" /></button>
            <button type="button" onClick={() => setCheer(Date.now())} className="h-8 w-8 rounded-lg bg-background/80 border border-border flex items-center justify-center hover:bg-muted" title="Say hi" aria-label="Make your mascot wave"><Hand className="w-4 h-4" /></button>
          </div>
          {tryOn && <div className="absolute top-2 left-3 text-[11px] font-semibold rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 px-2.5 py-1">Preview</div>}
        </div>
        {/* Evolution track */}
        <div className="border-t border-border bg-background/60 p-3">
          <div className="flex items-center justify-between gap-2 mb-2">
            <p className="text-xs font-semibold text-foreground">Evolution</p>
            <p className="text-[11px] text-muted-foreground truncate">{next ? 'Grows into ' + next.label + ' at level ' + next.fromLevel : 'Fully grown'}</p>
          </div>
          <ol className="grid grid-cols-4 gap-1.5">
            {MASCOT_STAGES.map(st => {
              const reached = level >= st.fromLevel;
              const current = st.stage === stage.stage;
              return (
                <li key={st.stage} className={'flex flex-col items-center rounded-xl border p-1.5 min-w-0 ' + (current ? 'border-primary bg-primary/5' : 'border-border') + (reached ? '' : ' opacity-55')}>
                  <Mascot3D config={{ ...DEFAULT_MASCOT, species: state.mascot.species }} level={st.fromLevel} size={compact ? 52 : 60} animate={false} floor={false} grow />
                  <span className="text-[10px] font-bold text-foreground truncate max-w-full">{st.label}</span>
                  <span className="text-[10px] text-muted-foreground inline-flex items-center gap-0.5">{!reached && <Lock className="w-2.5 h-2.5" />}Lv {st.fromLevel}</span>
                </li>
              );
            })}
          </ol>
        </div>
      </section>

      {/* Wardrobe */}
      <section className="rounded-2xl border border-border bg-card flex flex-col min-w-0" aria-label="Wardrobe">
        <div className="p-4 pb-2 flex items-start justify-between gap-3 flex-wrap">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-foreground">Wardrobe</h2>
            <p className="text-xs text-muted-foreground">Level {level} · {equippedCount} item{equippedCount === 1 ? '' : 's'} worn{nextUnlock ? ' · next: ' + nextUnlock.label + ' at level ' + nextUnlock.level : ''}</p>
          </div>
          {equippedCount > 0 && (
            <button type="button" disabled={saving} onClick={() => void save({ hat: null, top: null, bottom: null, feet: null, accessory: null })}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground hover:bg-muted disabled:opacity-50">
              <Undo2 className="w-3.5 h-3.5" />Take everything off
            </button>
          )}
        </div>
        <div role="tablist" aria-label="Wardrobe sections" className="flex gap-1 overflow-x-auto px-4 pb-2 overscroll-contain">
          {tabs.map(t => {
            const Icon = TAB_ICON[t.id];
            const active = tab === t.id;
            return (
              <button key={t.id} type="button" role="tab" aria-selected={active} onClick={() => { setTab(t.id); setTryOn(null); }}
                className={'flex-shrink-0 inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition-colors min-h-[36px] ' +
                  (active ? 'bg-primary text-primary-foreground' : 'bg-muted/60 text-muted-foreground hover:text-foreground')}>
                <Icon className="w-3.5 h-3.5" />{t.label}
                <span className={'tabular-nums text-[10px] ' + (active ? 'opacity-80' : 'opacity-70')}>{unlockedCount(t.id)}/{itemsFor(t.id).length}</span>
              </button>
            );
          })}
        </div>
        <div role="tabpanel" className="p-4 pt-2 grid grid-cols-2 sm:grid-cols-3 gap-2.5 content-start" onMouseLeave={() => setTryOn(null)}>
          {itemsFor(tab).map(item => {
            const locked = !isMascotItemUnlocked(item, tier, level);
            const reason = mascotLockReason(item, tier, level);
            const selected = tab === 'character' ? state.stored.species === item.id : state.stored[tab as WearableSlot] === item.id;
            const w = tab === 'character' ? null : (item as WearableItem);
            const focus = w ? focusFor(w, anchors) : null;
            return (
              <button
                key={item.id}
                type="button"
                disabled={saving}
                onMouseEnter={() => setTryOn({ slot: tab, id: item.id })}
                onFocus={() => setTryOn({ slot: tab, id: item.id })}
                onBlur={() => setTryOn(null)}
                onClick={() => {
                  if (locked) { toast({ title: item.label + ' is locked', description: reason ? 'Unlocks at ' + reason + '.' : undefined }); return; }
                  pick(tab, item.id);
                }}
                aria-pressed={selected}
                aria-label={item.label + (locked ? ' (locked: ' + reason + ')' : selected ? (tab === 'character' ? ' (selected)' : ' (worn, click to take off)') : '')}
                className={'m3d-tile group relative flex flex-col items-center rounded-2xl border p-2 text-xs transition-all min-w-0 ' +
                  (selected ? 'border-primary ring-2 ring-primary/30 bg-primary/5' : 'border-border hover:border-primary/40 hover:-translate-y-0.5') +
                  (locked ? ' m3d-tile-locked' : '')}
              >
                <div className="relative w-full flex justify-center">
                  {w ? (
                    <Mascot3D config={{ ...state.mascot }} only={w} level={level} size={92} animate={false} grow={false} angle={-28} centerY={focus!.centerY} zoom={focus!.zoom} floor={false} />
                  ) : (
                    <Mascot3D config={{ ...DEFAULT_MASCOT, species: item.id as MascotSpecies }} level={level} size={92} animate={false} grow={false} angle={-24} floor={false} />
                  )}
                  {locked && (
                    <span className="absolute inset-0 flex items-center justify-center">
                      <span className="flex h-8 w-8 items-center justify-center rounded-full bg-background/90 border border-border shadow-sm"><Lock className="w-4 h-4 text-muted-foreground" /></span>
                    </span>
                  )}
                </div>
                <span className="mt-1 truncate max-w-full font-semibold text-foreground">{tab === 'character' ? (item as { name?: string }).name || item.label : item.label}</span>
                {locked
                  ? <span className="text-[10px] text-muted-foreground truncate max-w-full">{reason}</span>
                  : <span className="text-[10px] text-muted-foreground truncate max-w-full">{selected ? (tab === 'character' ? 'Your companion' : 'Worn') : tab === 'character' ? speciesInfo(item.id).label.split(' the ')[1] : 'Level ' + item.level}</span>}
                {selected && <span className="absolute top-1.5 right-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-primary text-primary-foreground"><Check className="w-3 h-3" /></span>}
              </button>
            );
          })}
        </div>
        <div className="mt-auto border-t border-border p-3 text-[11px] text-muted-foreground">
          {tab === 'character' ? (
            <>Plan: <span className="font-semibold text-foreground">{TIER_LABEL[tier]}</span>. {tier === 'free'
              ? <>Tomo is your companion on Free. <Link to="/pricing" className="text-primary font-semibold hover:underline">Premium</Link> unlocks more characters as you level up; Pro unlocks all of them.</>
              : tier === 'premium' ? 'New characters unlock as you level up. Pro unlocks every character.' : 'Every character is unlocked.'}</>
          ) : (
            <>Every item unlocks at an XP level. Hover to try something on, click to wear it, click again to take it off.</>
          )}
          {lockedChoice && <p className="mt-1">Some saved choices are locked on your current plan, so they're hidden for now. They come back when you upgrade again.</p>}
        </div>
      </section>
    </div>
  );
};

export default MascotWardrobe;
