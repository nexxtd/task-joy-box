import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Lock, Check, RotateCcw, Hand, Shirt, Crown, Footprints, PawPrint, GraduationCap, Undo2 } from 'lucide-react';
import { applyMascotState, useMascotState, useXpSummary, type MascotState } from './useXp';
import { MascotLive, MascotSnapshotImg } from './mascotRender';
import { pickMascotMessage } from './mascotMessages';
import { MASCOT_CHEER_EVENT, cheerLine, type CheerDetail } from './mascotCheer';
import { toast } from '@/hooks/use-toast';
import {
  DEFAULT_MASCOT, MASCOT_SPECIES, MASCOT_STAGES, WEARABLES, WEARABLE_SLOTS,
  effectiveMascot, isMascotItemUnlocked, mascotLockReason, mascotStage, nextMascotStage, speciesInfo,
  type MascotConfig, type MascotSpecies, type MascotTier, type WearableItem, type WearableSlot,
} from '../../../shared/mascots';
import './mascot.css';

export type { MascotState } from './useXp';

type Tab = 'character' | WearableSlot;
const TAB_ICON: Record<Tab, React.ComponentType<{ className?: string }>> = {
  character: PawPrint, hat: GraduationCap, top: Shirt, bottom: Shirt, feet: Footprints, accessory: Crown,
};
const TIER_LABEL: Record<MascotTier, string> = { free: 'Free', premium: 'Premium', pro: 'Pro' };
const TILE_PX = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;
const POKE_LINES = ['Hi there!', 'Hehe, that tickles.', 'Ready when you are.', "Let's get one thing done.", 'You are doing great today.', 'I believe in you!'];

/**
 * Your character on a live 3D stage (drag to turn, tap to say hi) next to the
 * wardrobe. Choosing a character or an item saves to /api/xp/mascot and is
 * published to every place the mascot appears (applyMascotState).
 */
export const MascotWardrobe: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { state, error } = useMascotState();
  const { summary } = useXpSummary();
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState<Tab>('character');
  const [tryOn, setTryOn] = useState<{ slot: Tab; id: string } | null>(null);
  const tryTimer = useRef<number>();
  const [viewKey, setViewKey] = useState(0);
  const [action, setAction] = useState(0);
  const [poke, setPoke] = useState<string | null>(null);

  // The big stage joins in whenever the mascot cheers anywhere in the app
  // (finished task, note, focus session...): it jumps and says the line.
  const summaryRef = useRef(summary);
  summaryRef.current = summary;
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<CheerDetail>).detail;
      if (!d?.kind) return;
      setAction(Date.now());
      setPoke(cheerLine(d, summaryRef.current).text);
    };
    window.addEventListener(MASCOT_CHEER_EVENT, on);
    return () => window.removeEventListener(MASCOT_CHEER_EVENT, on);
  }, []);

  // Hover previews wait a beat so sweeping the mouse across the grid doesn't rebuild the 3D model per tile.
  const hover = useCallback((next: { slot: Tab; id: string } | null) => {
    window.clearTimeout(tryTimer.current);
    if (!next) { setTryOn(null); return; }
    tryTimer.current = window.setTimeout(() => setTryOn(next), 120);
  }, []);
  useEffect(() => () => window.clearTimeout(tryTimer.current), []);

  const save = async (patch: Partial<MascotConfig>) => {
    if (!state) return;
    const prev = state;
    const stored = { ...state.stored, ...patch };
    // Optimistic: every mascot on screen switches immediately.
    applyMascotState({ ...state, stored, mascot: effectiveMascot(stored, state.tier, state.level) });
    setSaving(true);
    try {
      const res = await fetch('/api/xp/mascot', {
        method: 'PUT', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mascot: stored }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || 'Save failed');
      applyMascotState(data as MascotState);
      setAction(Date.now());
      if (patch.species) {
        const sp = speciesInfo((data as MascotState).mascot.species);
        setPoke("Hi, I'm " + sp.name + '! I will be with you everywhere: dashboard, Deep Focus and every cheer.');
      }
    } catch (e) {
      applyMascotState(prev);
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

  const stageH = compact ? 300 : 380;
  if (!state || !preview) {
    return (
      <div className="rounded-xl border border-border/60 bg-card p-5 text-sm text-muted-foreground flex items-center justify-center" style={{ minHeight: stageH + 120 }}>
        {error ? "Couldn't load your mascot. It will retry shortly." : 'Loading your mascot…'}
      </div>
    );
  }

  const { tier, level } = state;
  const species = speciesInfo(preview.species);
  const stage = mascotStage(level);
  const next = nextMascotStage(level);
  const tabs: Array<{ id: Tab; label: string }> = [{ id: 'character', label: 'Character' }, ...WEARABLE_SLOTS];
  const itemsFor = (t: Tab) => (t === 'character' ? MASCOT_SPECIES : WEARABLES.filter(w => w.slot === t));
  const unlockedCount = (t: Tab) => itemsFor(t).filter(i => isMascotItemUnlocked(i, tier, level)).length;
  const equippedCount = (['hat', 'top', 'bottom', 'feet', 'accessory'] as const).filter(k => state.stored[k]).length;
  const nextUnlock = WEARABLES.filter(w => !isMascotItemUnlocked(w, tier, level) && w.level > level && (w.tier === 'free' || tier !== 'free'))
    .sort((a, b) => a.level - b.level)[0];
  const lockedChoice = (Object.keys(state.stored) as Array<keyof MascotConfig>).some(k => state.stored[k] !== state.mascot[k]);
  // A saved character the current plan doesn't unlock (e.g. a Pro animal on Free) is not what's shown.
  const lockedSpecies = state.stored.species !== state.mascot.species ? speciesInfo(state.stored.species) : null;
  const say = poke || pickMascotMessage(summary).text;

  const pick = (t: Tab, id: string) => {
    if (saving) return;
    if (t === 'character') {
      if (state.mascot.species !== id || state.stored.species !== id) void save({ species: id as MascotSpecies });
      return;
    }
    void save({ [t]: state.stored[t] === id ? null : id } as Partial<MascotConfig>);
  };

  const hi = () => { setAction(Date.now()); setPoke(POKE_LINES[Math.floor(Math.random() * POKE_LINES.length)]); };

  return (
    <div className={'grid gap-4 ' + (compact ? '2xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]' : 'lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)]')}>
      {/* Stage */}
      <section className="rounded-xl border border-border/60 bg-card overflow-hidden flex flex-col min-w-0" aria-label="Your mascot">
        <div className="flex items-start justify-between gap-3 p-5 pb-0">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-foreground truncate">{species.label}</h2>
            <p className="text-sm text-muted-foreground truncate">{species.blurb}</p>
          </div>
          <span className="flex-shrink-0 rounded-md border border-border/60 px-2 py-0.5 text-xs font-medium text-muted-foreground">{stage.label} · Lv {level}</span>
        </div>
        <div className="px-5 pt-3">
          {/* Fixed height so a longer line never pushes the stage down. */}
          <div className="mascot-bubble h-[52px] flex items-center" key={say}><span className="line-clamp-2">{say}</span></div>
          {lockedSpecies && (
            <p className="mt-2 text-xs text-muted-foreground">
              {lockedSpecies.label} is saved, but your account currently reads as the {TIER_LABEL[tier]} plan, so {species.name} is shown. It switches back automatically once your plan includes it.{' '}
              <Link to="/settings?tab=billing" className="font-medium text-primary hover:underline">Check billing</Link>
            </p>
          )}
        </div>
        <div className="relative bg-muted/30 mt-3" style={{ height: stageH }}>
          <MascotLive key={viewKey} config={preview} level={level} interactive idle action={action} size={stageH} onPoke={hi} />
          <div className="absolute bottom-2 left-1/2 -translate-x-1/2 text-xs text-muted-foreground bg-background/90 rounded-md px-2 py-0.5 pointer-events-none whitespace-nowrap">Drag to turn · tap to say hi</div>
          <div className="absolute top-2 right-3 flex flex-col gap-1.5">
            <button type="button" onClick={() => setViewKey(v => v + 1)} className="h-8 w-8 rounded-md bg-background border border-border/60 flex items-center justify-center hover:bg-muted" title="Reset view" aria-label="Reset view"><RotateCcw className="w-4 h-4" /></button>
            <button type="button" onClick={hi} className="h-8 w-8 rounded-md bg-background border border-border/60 flex items-center justify-center hover:bg-muted" title="Say hi" aria-label="Make your mascot wave"><Hand className="w-4 h-4" /></button>
          </div>
          <span className={'absolute top-2 left-3 text-xs font-medium rounded-md bg-background border border-border/60 px-2 py-0.5 text-muted-foreground transition-opacity ' + (tryOn ? 'opacity-100' : 'opacity-0')} aria-hidden={!tryOn}>Preview</span>
        </div>
        {/* Evolution track */}
        <div className="border-t border-border/60 p-5">
          <div className="flex items-baseline justify-between gap-2 mb-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-foreground">Evolution</p>
              <p className="text-xs text-muted-foreground">Your character grows as you level up.</p>
            </div>
            <p className="text-xs text-muted-foreground truncate">{next ? 'Next: ' + next.label + ' at level ' + next.fromLevel : 'Fully grown'}</p>
          </div>
          <ol className="grid grid-cols-4 gap-2">
            {MASCOT_STAGES.map(st => {
              const reached = level >= st.fromLevel;
              const current = st.stage === stage.stage;
              const sz = compact ? 52 : 60;
              return (
                <li key={st.stage} className={'flex flex-col items-center rounded-lg border p-2 min-w-0 ' + (current ? 'border-primary bg-primary/5' : 'border-border/60') + (reached ? '' : ' m3d-tile-locked')}>
                  <MascotSnapshotImg size={sz} px={sz * TILE_PX} config={{ ...DEFAULT_MASCOT, species: state.mascot.species }} stage={st.stage} mood="happy" fit="fixed" angle={-0.3} alt={st.label} />
                  <span className="text-xs font-medium text-foreground truncate max-w-full">{st.label}</span>
                  <span className="text-[11px] text-muted-foreground inline-flex items-center gap-0.5">{!reached && <Lock className="w-2.5 h-2.5" />}Lv {st.fromLevel}</span>
                </li>
              );
            })}
          </ol>
        </div>
      </section>

      {/* Wardrobe */}
      <section className="rounded-xl border border-border/60 bg-card flex flex-col min-w-0" aria-label="Character and wardrobe">
        <div className="p-5 pb-3 flex items-start justify-between gap-3 flex-wrap">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-foreground">Character and wardrobe</h2>
            <p className="text-sm text-muted-foreground">Pick who keeps you company and dress them up. Changes show everywhere the mascot appears.</p>
          </div>
          <button type="button" disabled={saving || equippedCount === 0} onClick={() => void save({ hat: null, top: null, bottom: null, feet: null, accessory: null })}
            className={'inline-flex items-center gap-1.5 rounded-md border border-border/60 px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted disabled:opacity-40 ' + (equippedCount === 0 ? 'invisible' : '')}>
            <Undo2 className="w-3.5 h-3.5" />Take everything off
          </button>
        </div>
        <div role="tablist" aria-label="Wardrobe sections" className="flex gap-1 overflow-x-auto px-5 pb-3">
          {tabs.map(t => {
            const Icon = TAB_ICON[t.id];
            const active = tab === t.id;
            return (
              <button key={t.id} type="button" role="tab" aria-selected={active} onClick={() => { setTab(t.id); hover(null); }}
                className={'flex-shrink-0 inline-flex items-center gap-1.5 rounded-md border px-3 h-9 text-sm font-medium transition-colors ' +
                  (active ? 'border-primary bg-primary text-primary-foreground' : 'border-border/60 text-muted-foreground hover:text-foreground hover:bg-muted')}>
                <Icon className="w-3.5 h-3.5" />{t.label}
                <span className="tabular-nums text-xs opacity-75">{unlockedCount(t.id)}/{itemsFor(t.id).length}</span>
              </button>
            );
          })}
        </div>
        <div role="tabpanel" className="px-5 pb-5 grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-2.5 content-start" onMouseLeave={() => hover(null)}>
          {itemsFor(tab).map(item => {
            const locked = !isMascotItemUnlocked(item, tier, level);
            const reason = mascotLockReason(item, tier, level);
            // Selected = what the mascot actually shows, so the tick always matches the stage.
            const selected = tab === 'character' ? state.mascot.species === item.id : state.mascot[tab as WearableSlot] === item.id;
            const w = tab === 'character' ? null : (item as WearableItem);
            const sp = tab === 'character' ? speciesInfo(item.id) : null;
            return (
              <button
                key={item.id}
                type="button"
                disabled={saving}
                onMouseEnter={() => hover({ slot: tab, id: item.id })}
                onFocus={() => hover({ slot: tab, id: item.id })}
                onBlur={() => hover(null)}
                onClick={() => {
                  if (locked) { toast({ title: item.label + ' is locked', description: reason ? 'Unlocks with ' + reason + '.' : undefined }); return; }
                  pick(tab, item.id);
                }}
                aria-pressed={selected}
                aria-label={item.label + (locked ? ' (locked: ' + reason + ')' : selected ? (tab === 'character' ? ' (selected)' : ' (worn, click to take off)') : '')}
                className={'relative flex flex-col items-center rounded-lg border p-2 text-xs min-w-0 transition-colors ' +
                  (selected ? 'border-primary bg-primary/5' : 'border-border/60 hover:border-primary/50 hover:bg-muted/40') + (locked ? ' m3d-tile-locked' : '')}
              >
                <div className="relative w-full flex justify-center">
                  {w ? (
                    <MascotSnapshotImg size={84} px={84 * TILE_PX} config={{ ...DEFAULT_MASCOT, species: state.mascot.species, [w.slot]: w.id }} stage={3} mood="happy" fit="auto" only angle={-0.5} alt="" />
                  ) : (
                    <MascotSnapshotImg size={84} px={84 * TILE_PX} config={{ ...DEFAULT_MASCOT, species: item.id as MascotSpecies }} stage={3} mood="happy" fit="auto" angle={-0.3} alt="" />
                  )}
                  {locked && (
                    <span className="absolute inset-0 flex items-center justify-center">
                      <span className="inline-flex items-center gap-1 rounded-md bg-background border border-border/60 px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                        <Lock className="w-3 h-3" />{reason && !reason.startsWith('Level') ? TIER_LABEL[item.tier] : 'Lv ' + item.level}
                      </span>
                    </span>
                  )}
                </div>
                <span className="mt-1 truncate max-w-full text-sm font-medium text-foreground">{sp ? sp.name : item.label}</span>
                <span className="text-[11px] text-muted-foreground truncate max-w-full">{locked ? reason : selected ? (sp ? 'Your companion' : 'Worn') : sp ? sp.animal : 'Level ' + item.level}</span>
                {/* Always rendered so selecting never shifts the tile's content. */}
                <span className={'absolute top-1.5 right-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-primary text-primary-foreground ' + (selected ? '' : 'invisible')}><Check className="w-3 h-3" /></span>
                {sp && sp.tier !== 'free' && !selected && <span className="absolute top-1.5 left-1.5 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">{TIER_LABEL[sp.tier]}</span>}
              </button>
            );
          })}
        </div>
        <div className="mt-auto border-t border-border/60 px-5 py-3 text-xs text-muted-foreground">
          {tab === 'character' ? (
            <>Your plan: <span className="font-medium text-foreground">{TIER_LABEL[tier]}</span>. {tier === 'free'
              ? <>Maple the Red Panda is your companion on Free. <Link to="/pricing" className="text-primary font-medium hover:underline">Premium</Link> unlocks the otter, owl, axolotl, corgi and cat as you level up; Pro unlocks every character, including the dragon.</>
              : tier === 'premium' ? 'New characters unlock as you level up. Pro also unlocks the capybara, octopus, beaver, fox and dragon.' : 'Every character is unlocked.'}</>
          ) : (
            <>Wardrobe items unlock as you level up{nextUnlock ? ' (next: ' + nextUnlock.label + ' at level ' + nextUnlock.level + ')' : ''}. Hover to preview, click to wear, click again to take off.</>
          )}
          {lockedChoice && <p className="mt-1">Some saved choices are locked on your current plan, so they're hidden for now. They come back when you upgrade again.</p>}
        </div>
      </section>
    </div>
  );
};

export default MascotWardrobe;
