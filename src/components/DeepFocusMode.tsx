import React, { useCallback, useEffect, useRef, useState } from 'react';
import { X, Play, Pause, Brain, Plus, Volume2, VolumeX, CheckCircle2, Trash2, GripVertical, Paperclip, Image, Loader2, ChevronDown, ChevronUp, PanelRightOpen, ChevronsLeft, Sliders, Flame, Timer, Target, ListChecks, CalendarCheck, Sparkles } from 'lucide-react';
import { useBoardContext } from '@/context/BoardContext';
import { Subtask, Task } from '@/types/board';
import { CircleToggle, SquareToggle } from '@/components/ToggleComponents';
import { uploadTaskMediaBatch } from '@/lib/attachmentUpload';
import FreeAttachmentList from '@/components/shared/FreeAttachmentList';
import DraggableImageGrid from '@/components/shared/DraggableImageGrid';
import AutoGrowTextarea from '@/components/shared/AutoGrowTextarea';
import { readDraftSections, writeDraftSections } from '@/lib/taskSectionState';

/** Storage scope for the Deep Focus overlay's section open/closed state. */
const DEEP_FOCUS_SCOPE = 'deep-focus';
import ExpandableRowText from '@/components/shared/ExpandableRowText';
import {
  DragDropContext,
  Droppable,
  Draggable,
  DropResult,
} from '@hello-pangea/dnd';
import { useDelayedUploading } from '@/hooks/useDelayedUploading';

interface TodayStats {
  sessions: number;
  minutes: number;
  sessionsCompleted?: number;
  streakDays?: number;
  last7?: Array<{ date: string; minutes: number }>;
}

/** Shape of GET /api/xp/summary (owned by the XP feature); every field optional. */
interface XpSummary {
  petEnabled?: boolean;
  todayXp?: number;
  streak?: number;
  level?: number;
  [key: string]: unknown;
}

// Optional mascot slot: if the XP feature adds a Mascot component at one of
// these paths it renders in the progress panel; otherwise nothing shows.
const mascotLoaders = import.meta.glob<{ default: React.ComponentType<Record<string, unknown>> }>([
  '/src/components/Mascot.tsx',
  '/src/components/mascot/Mascot.tsx',
  '/src/components/mascot/index.tsx',
]);
const mascotLoader = Object.values(mascotLoaders)[0];
const Mascot = mascotLoader ? React.lazy(mascotLoader) : null;

/** Daily focus target shown as the ring in the side panel. */
const DAILY_FOCUS_GOAL_MIN = 120;
const sameLocalDay = (iso: string | undefined, ref: Date) => {
  if (!iso) return false;
  const d = new Date(iso);
  return !Number.isNaN(d.getTime()) && d.getFullYear() === ref.getFullYear() && d.getMonth() === ref.getMonth() && d.getDate() === ref.getDate();
};

type Pill = '20' | '30' | '40' | '60' | 'custom';
type SoundType = 'lofi' | 'rain' | 'whitenoise' | 'cafe' | 'nature';

interface DeepFocusModeProps {
  task?: Task;
}

const PILL_LABELS: Record<Pill, string> = {
  '20': '20 min',
  '30': '30 min',
  '40': '40 min',
  '60': '60 min',
  custom: 'Custom',
};

const SOUND_OPTIONS: { id: SoundType; label: string }[] = [
  { id: 'lofi', label: 'Lofi' },
  { id: 'rain', label: 'Rain' },
  { id: 'whitenoise', label: 'White Noise' },
  { id: 'cafe', label: 'Cafe Ambience' },
  { id: 'nature', label: 'Nature' },
];

// Each sound is built from Web Audio nodes so it needs no audio files:
// - White noise: flat, full-spectrum hiss.
// - Rain: soft brown-noise rumble, a band of "sheet" hiss and random droplets.
// - Lofi: a slow jazzy chord loop on a soft electric piano, a lazy kick/hat
//   beat and vinyl crackle.
// - Cafe: low murmur of voices that swells and fades, plus cup and spoon clinks.
// - Nature: wind that rises and falls, a trickling stream and birdsong chirps.
function createSoundEngine(ctx: AudioContext, type: SoundType): () => void {
  const nodes: AudioNode[] = [];
  const timers: number[] = [];
  const master = ctx.createGain();
  master.gain.setValueAtTime(0, ctx.currentTime);
  master.gain.linearRampToValueAtTime(1, ctx.currentTime + 1.2);
  master.connect(ctx.destination);
  nodes.push(master);

  const noiseBuffer = (kind: 'white' | 'pink' | 'brown', seconds = 4) => {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0; let b0 = 0; let b1 = 0; let b2 = 0;
    for (let i = 0; i < len; i += 1) {
      const w = Math.random() * 2 - 1;
      if (kind === 'white') d[i] = w;
      else if (kind === 'brown') { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; }
      else { b0 = 0.997 * b0 + w * 0.029591; b1 = 0.985 * b1 + w * 0.032534; b2 = 0.95 * b2 + w * 0.048056; d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.6; }
    }
    return buf;
  };
  const loopNoise = (kind: 'white' | 'pink' | 'brown', level: number, dest: AudioNode = master) => {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer(kind);
    src.loop = true;
    const g = ctx.createGain();
    g.gain.value = level;
    src.connect(g); g.connect(dest);
    src.start();
    nodes.push(src, g);
    return g;
  };
  const filter = (t: BiquadFilterType, freq: number, q = 0.7, dest: AudioNode = master) => {
    const f = ctx.createBiquadFilter();
    f.type = t; f.frequency.value = freq; f.Q.value = q;
    f.connect(dest);
    nodes.push(f);
    return f;
  };
  const lfo = (target: AudioParam, rate: number, depth: number) => {
    const o = ctx.createOscillator();
    o.frequency.value = rate;
    const g = ctx.createGain();
    g.gain.value = depth;
    o.connect(g); g.connect(target);
    o.start();
    nodes.push(o, g);
  };
  /** Runs fn now and again after a random delay, until the engine stops. */
  const every = (minMs: number, maxMs: number, fn: () => void) => {
    const tick = () => { fn(); timers.push(window.setTimeout(tick, minMs + Math.random() * (maxMs - minMs))); };
    timers.push(window.setTimeout(tick, Math.random() * maxMs));
  };
  // One-shot voices disconnect themselves so long sessions don't pile up nodes.
  const ping = (freq: number, at: number, dur: number, level: number, wave: OscillatorType = 'sine', dest: AudioNode = master, glideTo?: number) => {
    const o = ctx.createOscillator();
    o.type = wave;
    o.frequency.setValueAtTime(freq, at);
    if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, at + dur * 0.8);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(level, at + Math.min(0.02, dur / 4));
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o.connect(g); g.connect(dest);
    o.start(at); o.stop(at + dur + 0.05);
    o.onended = () => { try { o.disconnect(); g.disconnect(); } catch { /* gone */ } };
  };
  const burst = (at: number, dur: number, level: number, freq: number, q: number, dest: AudioNode = master) => {
    const src = ctx.createBufferSource();
    src.buffer = shortNoise;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(level, at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    src.connect(f); f.connect(g); g.connect(dest);
    src.start(at); src.stop(at + dur + 0.02);
    src.onended = () => { try { src.disconnect(); f.disconnect(); g.disconnect(); } catch { /* gone */ } };
  };
  const shortNoise = noiseBuffer('white', 0.5);

  if (type === 'whitenoise') {
    loopNoise('white', 0.09);
  } else if (type === 'rain') {
    loopNoise('brown', 0.22, filter('lowpass', 400));
    const sheet = loopNoise('pink', 0.3, filter('bandpass', 2600, 0.5));
    lfo(sheet.gain, 0.13, 0.08);
    loopNoise('white', 0.025, filter('highpass', 6000));
    every(20, 90, () => {
      const t = ctx.currentTime + 0.01;
      burst(t, 0.03 + Math.random() * 0.05, 0.05 + Math.random() * 0.12, 1800 + Math.random() * 4000, 3 + Math.random() * 6);
    });
  } else if (type === 'lofi') {
    const bus = filter('lowpass', 2200, 0.4);
    const wow = ctx.createGain(); wow.gain.value = 1; wow.connect(bus); nodes.push(wow);
    lfo(wow.gain, 0.4, 0.04);
    // ii-V-I-vi in C: Dm9, G13, Cmaj9, Am9 (Hz)
    const chords = [
      [146.83, 174.61, 220.0, 261.63, 329.63],
      [98.0, 174.61, 246.94, 329.63, 349.23],
      [130.81, 164.81, 196.0, 246.94, 293.66],
      [110.0, 130.81, 164.81, 196.0, 246.94],
    ];
    const beat = 60 / 74;
    let bar = 0;
    let next = ctx.currentTime + 0.2;
    const schedule = () => {
      while (next < ctx.currentTime + 1.5) {
        const chord = chords[bar % chords.length];
        chord.forEach((f, i) => {
          ping(f, next + i * 0.018, beat * 3.6, 0.05, 'sine', wow);
          ping(f * 2, next + i * 0.018, beat * 1.2, 0.012, 'triangle', wow);
        });
        ping(chord[0] / 2, next, beat * 1.8, 0.09, 'sine', wow);
        ping(chord[0] / 2, next + beat * 2.5, beat * 1.3, 0.07, 'sine', wow);
        for (let b = 0; b < 4; b += 1) {
          const t = next + b * beat;
          if (b === 0 || b === 2) ping(110, t, 0.28, 0.22, 'sine', bus, 45);
          if (b === 1 || b === 3) burst(t, 0.16, 0.12, 1800, 0.8, bus);
          burst(t + beat / 2 + 0.03, 0.05, 0.05, 8000, 1.5, bus);
          burst(t, 0.04, 0.035, 9000, 1.5, bus);
        }
        next += beat * 4;
        bar += 1;
      }
    };
    schedule();
    timers.push(window.setInterval(schedule, 400));
    loopNoise('pink', 0.012, filter('bandpass', 3000, 0.6));
    every(60, 400, () => burst(ctx.currentTime + 0.01, 0.008, 0.08 + Math.random() * 0.12, 3000 + Math.random() * 4000, 1));
  } else if (type === 'cafe') {
    const murmurBus = filter('bandpass', 520, 0.9);
    const m1 = loopNoise('brown', 0.5, murmurBus);
    const m2 = loopNoise('pink', 0.1, filter('bandpass', 900, 2.5));
    lfo(m1.gain, 0.23, 0.18);
    lfo(m2.gain, 0.37, 0.06);
    lfo(murmurBus.frequency, 0.6, 140);
    loopNoise('brown', 0.12, filter('lowpass', 180));
    every(1800, 6500, () => {
      const t = ctx.currentTime + 0.01;
      const base = 2400 + Math.random() * 1800;
      ping(base, t, 0.6, 0.03);
      ping(base * 1.51, t, 0.4, 0.012);
      if (Math.random() < 0.5) { ping(base * 1.1, t + 0.12, 0.35, 0.018); }
    });
  } else if (type === 'nature') {
    const wind = filter('lowpass', 500, 0.8);
    const w = loopNoise('brown', 0.35, wind);
    lfo(wind.frequency, 0.07, 260);
    lfo(w.gain, 0.05, 0.15);
    loopNoise('pink', 0.06, filter('bandpass', 1400, 1.2));
    every(80, 260, () => burst(ctx.currentTime + 0.01, 0.06, 0.03, 900 + Math.random() * 1600, 8));
    every(2500, 7000, () => {
      let t = ctx.currentTime + 0.05;
      const base = 2600 + Math.random() * 1800;
      const notes = 2 + Math.floor(Math.random() * 4);
      for (let i = 0; i < notes; i += 1) {
        const up = Math.random() < 0.6;
        ping(base * (0.9 + Math.random() * 0.25), t, 0.09 + Math.random() * 0.06, 0.045, 'sine', master, base * (up ? 1.35 : 0.7));
        t += 0.11 + Math.random() * 0.08;
      }
    });
  }

  return () => {
    timers.forEach(id => { window.clearTimeout(id); window.clearInterval(id); });
    try {
      master.gain.cancelScheduledValues(ctx.currentTime);
      master.gain.setValueAtTime(master.gain.value, ctx.currentTime);
      master.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.25);
    } catch { /* closed */ }
    window.setTimeout(() => {
      nodes.forEach(node => {
        try {
          if (node instanceof AudioBufferSourceNode || node instanceof OscillatorNode) node.stop();
          node.disconnect();
        } catch { /* already stopped */ }
      });
    }, 300);
  };
}

function playCompletionBeep(ctx: AudioContext) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.value = 880;
  gain.gain.setValueAtTime(0.3, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 1.2);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start();
  osc.stop(ctx.currentTime + 1.2);
}

const DeepFocusMode: React.FC<DeepFocusModeProps> = ({ task: propTask }) => {
  const { board, updateTask, appendTaskImages, appendTaskAttachments, addChecklist, addChecklistItem: addChecklistItemToBoard, toggleChecklistItem, deleteChecklistItem } = useBoardContext();

  const [selectedTask, setSelectedTask] = useState<Task | null>(propTask || null);
  const [activePill, setActivePill] = useState<Pill>('30');
  const [customMinutes, setCustomMinutes] = useState(0);
  const [customInput, setCustomInput] = useState('');
  const [showCustomPopup, setShowCustomPopup] = useState(false);

  const [timeLeft, setTimeLeft] = useState(30 * 60);
  const [totalSecs, setTotalSecs] = useState(30 * 60);
  const [isRunning, setIsRunning] = useState(false);

  const [soundEnabled, setSoundEnabled] = useState(false);
  const [selectedSound, setSelectedSound] = useState<SoundType>('rain');
  const [showSoundPicker, setShowSoundPicker] = useState(false);

  const [showCompletionDialog, setShowCompletionDialog] = useState(false);
  const [todayStats, setTodayStats] = useState<TodayStats>({ sessions: 0, minutes: 0 });
  const [xpSummary, setXpSummary] = useState<XpSummary | null>(null);
  // XP lives in another feature's endpoint; a missing route (404) or error just hides the XP tile.
  const fetchXpSummary = useCallback(async () => {
    try {
      const res = await fetch(`/api/xp/summary?tz=${new Date().getTimezoneOffset()}`, { credentials: 'include' });
      if (!res.ok) return;
      const data = await res.json().catch(() => null);
      if (data && typeof data === 'object') setXpSummary(data as XpSummary);
    } catch { /* optional */ }
  }, []);

  const [newChecklistText, setNewChecklistText] = useState('');
  const [newChecklistTitle, setNewChecklistTitle] = useState('');
  const [perChecklistInput, setPerChecklistInput] = useState<Record<string, string>>({});
  const [collapsedDraftChecklists, setCollapsedDraftChecklists] = useState<Set<string>>(new Set());
  const [editingDraftChecklistId, setEditingDraftChecklistId] = useState<string | null>(null);
  const [editingDraftChecklistTitle, setEditingDraftChecklistTitle] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  // Remember which sections were left open/closed so re-entering Deep Focus
  // (or coming back to this page) doesn't reset them.
  const [checklistsCollapsed, setChecklistsCollapsed] = useState(() => readDraftSections(DEEP_FOCUS_SCOPE).checklists ?? false);
  const [subtasksCollapsed, setSubtasksCollapsed] = useState(() => readDraftSections(DEEP_FOCUS_SCOPE).subtasks ?? false);
  const [newSubtaskText, setNewSubtaskText] = useState('');
  const [editingSubtaskId, setEditingSubtaskId] = useState<string | null>(null);
  const [editingSubtaskText, setEditingSubtaskText] = useState('');
  const [attachmentsCollapsed, setAttachmentsCollapsed] = useState(() => readDraftSections(DEEP_FOCUS_SCOPE).attachments ?? false);
  const [imagesCollapsed, setImagesCollapsed] = useState(() => readDraftSections(DEEP_FOCUS_SCOPE).images ?? false);
  const [progressCollapsed, setProgressCollapsed] = useState(() => readDraftSections(DEEP_FOCUS_SCOPE).progress ?? false);

  useEffect(() => {
    writeDraftSections(
      {
        subtasks: subtasksCollapsed,
        checklists: checklistsCollapsed,
        attachments: attachmentsCollapsed,
        images: imagesCollapsed,
        progress: progressCollapsed,
      },
      DEEP_FOCUS_SCOPE,
    );
  }, [subtasksCollapsed, checklistsCollapsed, attachmentsCollapsed, imagesCollapsed, progressCollapsed]);
  const { uploading: uploadingImages, showUploading: showUploadingImages, setUploading: setUploadingImages } = useDelayedUploading();
  const { uploading: uploadingFiles, showUploading: showUploadingFiles, setUploading: setUploadingFiles } = useDelayedUploading();
  const [editingChecklistItemId, setEditingChecklistItemId] = useState<string | null>(null);
  const [editingChecklistItemText, setEditingChecklistItemText] = useState('');

  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const soundCleanupRef = useRef<(() => void) | null>(null);
  const customPopupRef = useRef<HTMLDivElement>(null);
  const startedAtRef = useRef<number | null>(null);
  const totalSecsRef = useRef(totalSecs);
  const activePillRef = useRef(activePill);
  const customMinutesRef = useRef(customMinutes);
  const soundEnabledRef = useRef(soundEnabled);
  const selectedSoundRef = useRef(selectedSound);
  const handleTimerCompleteRef = useRef<() => void>(() => {});
  const startSoundRef = useRef<(sound?: SoundType) => void>(() => {});
  const stopSoundRef = useRef<() => void>(() => {});

  const getDurationSecs = useCallback((pill: Pill, mins: number) => {
    if (pill === 'custom') return (mins || 30) * 60;
    return parseInt(pill, 10) * 60;
  }, []);

  useEffect(() => {
    setSelectedTask(propTask || null);
  }, [propTask]);

  useEffect(() => {
    if (!selectedTask) return;
    const latest = board.tasks.find(t => t.id === selectedTask.id);
    if (latest) setSelectedTask(latest);
  }, [board.tasks, selectedTask?.id]);

  useEffect(() => {
    const fetchTodayStats = async () => {
      try {
        const res = await fetch(`/api/deep-focus/sessions/today?tz=${new Date().getTimezoneOffset()}`, { credentials: 'include' });
        if (res.ok) {
          const data = await res.json();
          setTodayStats(data);
        }
      } catch {
        // ignore
      }
    };
    fetchTodayStats();
    void fetchXpSummary();
  }, [fetchXpSummary]);

  const getAudioCtx = () => {
    if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
      audioCtxRef.current = new AudioContext();
    }
    return audioCtxRef.current;
  };

  const stopSound = useCallback(() => {
    if (soundCleanupRef.current) {
      soundCleanupRef.current();
      soundCleanupRef.current = null;
    }
  }, []);

  const startSound = useCallback((sound: SoundType = selectedSound) => {
    stopSound();
    const ctx = getAudioCtx();
    if (ctx.state === 'suspended') ctx.resume();
    soundCleanupRef.current = createSoundEngine(ctx, sound);
  }, [selectedSound, stopSound]);

  const tick = useCallback(() => {
    if (!startedAtRef.current) return;
    const elapsed = Math.floor((Date.now() - startedAtRef.current) / 1000);
    const remaining = Math.max(0, totalSecsRef.current - elapsed);
    setTimeLeft(remaining);
    if (remaining <= 0) {
      setIsRunning(false);
      if (intervalRef.current) clearInterval(intervalRef.current);
      handleTimerCompleteRef.current();
    }
  }, []);

  useEffect(() => { totalSecsRef.current = totalSecs; }, [totalSecs]);
  useEffect(() => { activePillRef.current = activePill; }, [activePill]);
  useEffect(() => { customMinutesRef.current = customMinutes; }, [customMinutes]);
  useEffect(() => { soundEnabledRef.current = soundEnabled; }, [soundEnabled]);
  useEffect(() => { selectedSoundRef.current = selectedSound; }, [selectedSound]);

  useEffect(() => {
    if (!isRunning) {
      if (intervalRef.current) clearInterval(intervalRef.current);
      startedAtRef.current = null;
      return;
    }

    tick();

    intervalRef.current = setInterval(tick, 200);

    const handleVisibility = () => { tick(); };
    document.addEventListener('visibilitychange', handleVisibility);
    const handleFocus = () => { tick(); };
    window.addEventListener('focus', handleFocus);

    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleFocus);
    };
  }, [isRunning]);

  const handleStartSession = useCallback(() => {
    const secs = getDurationSecs(activePill, customMinutes);
    startedAtRef.current = Date.now();
    totalSecsRef.current = secs;
    setTimeLeft(secs);
    setTotalSecs(secs);
    setIsRunning(true);
    if (soundEnabled) startSound();
  }, [activePill, customMinutes, getDurationSecs, soundEnabled, startSound]);

  const handlePause = useCallback(() => {
    setIsRunning(false);
    stopSound();
  }, [stopSound]);

  const handleResume = useCallback(() => {
    const elapsed = totalSecs - timeLeft;
    startedAtRef.current = Date.now() - elapsed * 1000;
    setIsRunning(true);
    if (soundEnabled) startSound();
  }, [soundEnabled, startSound, totalSecs, timeLeft]);

  const saveSession = useCallback(async (completed: boolean) => {
    // Ending early keeps the minutes actually focused (per-minute XP, no bonus).
    const fullSession = timeLeft <= 0;
    const minutes = Math.round((fullSession ? totalSecs : Math.max(0, totalSecs - timeLeft)) / 60);
    const taskName = selectedTask?.title || 'Focus Session';
    const taskId = selectedTask?.id?.toString() || null;
    try {
      const saveRes = await fetch('/api/deep-focus/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ taskId, taskName, durationMinutes: minutes, completed, fullSession }),
      });
      // XP: let the mascot say "Nice. +N XP." (sessions under the minimum earn nothing).
      const saved = await saveRes.json().catch(() => null);
      window.dispatchEvent(new CustomEvent('xp:awarded', { detail: { amount: Number(saved?.xpAwarded) || 0, source: 'focus' } }));
      const res = await fetch(`/api/deep-focus/sessions/today?tz=${new Date().getTimezoneOffset()}`, { credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        setTodayStats(data);
      }
      void fetchXpSummary();
    } catch {
      // ignore
    }
  }, [selectedTask, totalSecs, timeLeft, fetchXpSummary]);

  const handleTimerComplete = useCallback(() => {
    setIsRunning(false);
    stopSound();
    const ctx = getAudioCtx();
    if (ctx.state === 'suspended') {
      ctx.resume().then(() => playCompletionBeep(ctx));
    } else {
      playCompletionBeep(ctx);
    }
    setShowCompletionDialog(true);
  }, [stopSound]);

  useEffect(() => { handleTimerCompleteRef.current = handleTimerComplete; }, [handleTimerComplete]);
  useEffect(() => { startSoundRef.current = startSound; }, [startSound]);
  useEffect(() => { stopSoundRef.current = stopSound; }, [stopSound]);

  // "Done" only ends the focus session: it records the session (and its XP)
  // and closes Deep Focus. Sub-tasks, checklists and the task stay as they are.
  const handleFinishSession = useCallback(async () => {
    setShowCompletionDialog(false);
    await saveSession(true);
    document.dispatchEvent(new CustomEvent('closeDeepFocus'));
  }, [saveSession]);

  const handleAnotherSession = useCallback(async () => {
    await saveSession(false);
    setShowCompletionDialog(false);
    const secs = getDurationSecs(activePill ?? '30', customMinutes);
    setTimeLeft(secs);
    setTotalSecs(secs);
    totalSecsRef.current = secs;
    startedAtRef.current = null;
    setIsRunning(false);
  }, [activePill, customMinutes, getDurationSecs, saveSession]);

  const selectPill = useCallback((pill: Pill) => {
    if (pill === 'custom') {
      setShowCustomPopup(true);
      return;
    }
    setActivePill(pill);
    setCustomMinutes(0);
    setShowCustomPopup(false);
    if (!isRunning) {
      const secs = parseInt(pill, 10) * 60;
      setTimeLeft(secs);
      setTotalSecs(secs);
    }
  }, [isRunning]);

  const saveCustomDuration = useCallback(() => {
    const mins = parseInt(customInput, 10) || 0;
    if (mins < 1) return;
    setCustomMinutes(mins);
    setActivePill('custom');
    setShowCustomPopup(false);
    if (!isRunning) {
      setTimeLeft(mins * 60);
      setTotalSecs(mins * 60);
    }
  }, [customInput, isRunning]);

  const toggleSound = useCallback(() => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    if (next) {
      setShowSoundPicker(true);
      if (isRunning) startSound();
    } else {
      setShowSoundPicker(false);
      stopSound();
    }
  }, [isRunning, soundEnabled, startSound, stopSound]);

  const selectSound = useCallback((sound: SoundType) => {
    setSelectedSound(sound);
    if (soundEnabled && isRunning) {
      startSound(sound);
    }
  }, [isRunning, soundEnabled, startSound]);

  const taskChecklists = selectedTask?.checklists ?? [];
  const legacySubtasksChecklist = taskChecklists.find(cl => cl.title.toLowerCase().trim() === 'subtasks');
  const focusChecklists = taskChecklists.filter(cl => cl.id !== legacySubtasksChecklist?.id);
  const focusChecklistItems = focusChecklists.flatMap(cl => cl.items.map(item => ({ ...item, checklistId: cl.id })));

  const effectiveSubtasks: Subtask[] = (selectedTask?.subtasks && selectedTask.subtasks.length > 0)
    ? selectedTask.subtasks
    : (legacySubtasksChecklist?.items || []).map(item => ({ ...item, durationMinutes: 0 }));
  const subtaskDoneCount = effectiveSubtasks.filter(st => st.completed).length;
  const subtaskPct = effectiveSubtasks.length > 0 ? Math.round((subtaskDoneCount / effectiveSubtasks.length) * 100) : 0;
  const allSubtasksDone = effectiveSubtasks.length > 0 && subtaskDoneCount === effectiveSubtasks.length;

  const persistSubtasks = useCallback((nextSubtasks: Subtask[]) => {
    if (!selectedTask) return;
    const nextChecklists = legacySubtasksChecklist
      ? selectedTask.checklists.filter(list => list.id !== legacySubtasksChecklist.id)
      : selectedTask.checklists;
    updateTask(selectedTask.id, { subtasks: nextSubtasks, checklists: nextChecklists });
  }, [legacySubtasksChecklist, selectedTask, updateTask]);

  const updateSubtask = useCallback((subtaskId: string, updates: Partial<Subtask>) => {
    persistSubtasks(effectiveSubtasks.map(st => st.id === subtaskId ? { ...st, ...updates } : st));
  }, [effectiveSubtasks, persistSubtasks]);

  const addSubtask = useCallback(() => {
    if (!selectedTask || !newSubtaskText.trim()) return;
    persistSubtasks([
      ...effectiveSubtasks,
      { id: crypto.randomUUID(), text: newSubtaskText.trim(), completed: false, durationMinutes: 0 },
    ]);
    setNewSubtaskText('');
  }, [effectiveSubtasks, newSubtaskText, persistSubtasks, selectedTask]);

  const removeSubtask = useCallback((subtaskId: string) => {
    persistSubtasks(effectiveSubtasks.filter(st => st.id !== subtaskId));
  }, [effectiveSubtasks, persistSubtasks]);

  const saveSubtaskEdit = useCallback((subtaskId: string) => {
    const next = editingSubtaskText.trim();
    if (next) updateSubtask(subtaskId, { text: next });
    setEditingSubtaskId(null);
    setEditingSubtaskText('');
  }, [editingSubtaskText, updateSubtask]);

  const saveChecklistItemEdit = useCallback((checklistId: string, itemId: string) => {
    if (!selectedTask || !editingChecklistItemText.trim()) return;
    updateTask(selectedTask.id, {
      checklists: selectedTask.checklists.map(cl =>
        cl.id === checklistId
          ? { ...cl, items: cl.items.map(it => it.id === itemId ? { ...it, text: editingChecklistItemText.trim() } : it) }
          : cl
      ),
    });
    setEditingChecklistItemId(null);
  }, [editingChecklistItemText, selectedTask, updateTask]);

  const handleAddChecklistItem = useCallback(() => {
    if (!selectedTask || !newChecklistText.trim()) return;
    const text = newChecklistText.trim();
    const targetChecklist = focusChecklists[0];

    if (targetChecklist) {
      addChecklistItemToBoard(selectedTask.id, targetChecklist.id, text);
    } else {
      updateTask(selectedTask.id, {
        checklists: [
          ...taskChecklists,
          {
            id: crypto.randomUUID(),
            title: 'Checklist',
            items: [{ id: crypto.randomUUID(), text, completed: false }],
          },
        ],
      });
    }

    setNewChecklistText('');
  }, [addChecklistItemToBoard, focusChecklists, newChecklistText, selectedTask, taskChecklists, updateTask]);

  const addChecklistItemToList = useCallback((listId: string) => {
    if (!selectedTask) return;
    const text = (perChecklistInput[listId] ?? '').trim();
    if (!text) return;
    addChecklistItemToBoard(selectedTask.id, listId, text);
    setPerChecklistInput(prev => ({ ...prev, [listId]: '' }));
  }, [addChecklistItemToBoard, perChecklistInput, selectedTask]);

  const addNamedChecklist = useCallback(() => {
    if (!selectedTask || !newChecklistTitle.trim()) return;
    addChecklist(selectedTask.id, newChecklistTitle.trim());
    setNewChecklistTitle('');
  }, [addChecklist, newChecklistTitle, selectedTask]);

  const addNamedChecklistItem = useCallback((listId: string) => {
    if (!selectedTask) return;
    const text = (perChecklistInput[listId] ?? '').trim();
    if (!text) return;
    addChecklistItemToBoard(selectedTask.id, listId, text);
    setPerChecklistInput(prev => ({ ...prev, [listId]: '' }));
  }, [addChecklistItemToBoard, perChecklistInput, selectedTask]);

  const handleFileUpload = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    const input = e.currentTarget;
    input.value = '';
    if (!selectedTask || files.length === 0) return;
    setUploadingFiles(true);
    try {
      const newAtts = await uploadTaskMediaBatch(selectedTask.id, files, { kind: 'file' });
      if (newAtts.length) appendTaskAttachments(selectedTask.id, newAtts);
    } finally {
      setUploadingFiles(false);
    }
  }, [selectedTask, appendTaskAttachments]);

  const handleImageUpload = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    const input = e.currentTarget;
    input.value = '';
    if (!selectedTask || files.length === 0) return;
    setUploadingImages(true);
    try {
      const newImgs = await uploadTaskMediaBatch(selectedTask.id, files, { kind: 'image', skipServerForHeic: true });
      if (newImgs.length) appendTaskImages(selectedTask.id, newImgs);
    } finally {
      setUploadingImages(false);
    }
  }, [selectedTask, appendTaskImages]);

  const deleteAttachment = useCallback(async (id: string) => {
    if (!selectedTask) return;
    updateTask(selectedTask.id, {
      attachments: (selectedTask.attachments || []).filter(a => a.id !== id),
    });
    if (/^\d+$/.test(String(id))) {
      try { await fetch(`/api/attachments/${id}`, { method: 'DELETE', credentials: 'include' }); } catch {}
    }
  }, [selectedTask, updateTask]);

  const deleteImage = useCallback(async (id: string) => {
    if (!selectedTask) return;
    updateTask(selectedTask.id, {
      images: (selectedTask.images || []).filter(i => i.id !== id),
    });
    if (/^\d+$/.test(String(id))) {
      try { await fetch(`/api/attachments/${id}`, { method: 'DELETE', credentials: 'include' }); } catch {}
    }
  }, [selectedTask, updateTask]);

  const handleDeepFocusReorder = useCallback((result: DropResult) => {
    if (!result.destination || !selectedTask) return;
    if (result.source.droppableId === 'deepfocus-subtasks') {
      const items = Array.from(effectiveSubtasks);
      const [removed] = items.splice(result.source.index, 1);
      items.splice(result.destination.index, 0, removed);
      persistSubtasks(items);
    } else if (result.source.droppableId === 'deepfocus-attachments') {
      const items = Array.from(selectedTask.attachments ?? []);
      const [removed] = items.splice(result.source.index, 1);
      items.splice(result.destination.index, 0, removed);
      updateTask(selectedTask.id, { attachments: items });
    } else if (result.source.droppableId === 'deepfocus-images') {
      const items = Array.from(selectedTask.images ?? []);
      const [removed] = items.splice(result.source.index, 1);
      items.splice(result.destination.index, 0, removed);
      updateTask(selectedTask.id, { images: items });
    } else if (result.source.droppableId === 'deepfocus-checklist-lists') {
      const items = Array.from(selectedTask.checklists ?? []);
      const [removed] = items.splice(result.source.index, 1);
      items.splice(result.destination.index, 0, removed);
      updateTask(selectedTask.id, { checklists: items });
    } else if (result.source.droppableId === 'deepfocus-checklist') {
      const items = Array.from(focusChecklistItems);
      const [removed] = items.splice(result.source.index, 1);
      items.splice(result.destination.index, 0, removed);
      const grouped: Record<string, { id: string; text: string; completed: boolean }[]> = {};
      items.forEach(item => {
        if (!grouped[item.checklistId]) grouped[item.checklistId] = [];
        grouped[item.checklistId].push({ id: item.id, text: item.text, completed: item.completed });
      });
      updateTask(selectedTask.id, {
        checklists: (selectedTask.checklists ?? []).map(cl =>
          grouped[cl.id] ? { ...cl, items: grouped[cl.id] } : cl
        ),
      });
    } else if (result.source.droppableId.startsWith('deepfocus-checklist-') && result.destination.droppableId.startsWith('deepfocus-checklist-')) {
      const srcListId = result.source.droppableId.replace('deepfocus-checklist-', '');
      const dstListId = result.destination.droppableId.replace('deepfocus-checklist-', '');
      const srcChecklist = (selectedTask.checklists ?? []).find(cl => cl.id === srcListId);
      const dstChecklist = (selectedTask.checklists ?? []).find(cl => cl.id === dstListId);
      if (!srcChecklist || !dstChecklist) return;
      const srcItems = Array.from(srcChecklist.items);
      const [removed] = srcItems.splice(result.source.index, 1);
      if (srcListId === dstListId) {
        srcItems.splice(result.destination.index, 0, removed);
        updateTask(selectedTask.id, {
          checklists: (selectedTask.checklists ?? []).map(cl =>
            cl.id === srcListId ? { ...cl, items: srcItems } : cl
          ),
        });
      } else {
        const dstItems = Array.from(dstChecklist.items);
        dstItems.splice(result.destination.index, 0, removed);
        updateTask(selectedTask.id, {
          checklists: (selectedTask.checklists ?? []).map(cl => {
            if (cl.id === srcListId) return { ...cl, items: srcItems };
            if (cl.id === dstListId) return { ...cl, items: dstItems };
            return cl;
          }),
        });
      }
    }
  }, [selectedTask, updateTask, effectiveSubtasks, focusChecklistItems, persistSubtasks]);

  const allChecklistsDone = focusChecklistItems.length > 0 && focusChecklistItems.every(i => i.completed);
  const progress = totalSecs > 0 ? ((totalSecs - timeLeft) / totalSecs) * 100 : 0;
  const r = 88;
  const circ = 2 * Math.PI * r;
  const pillLabel = activePill === 'custom' && customMinutes > 0 ? `${customMinutes} min` : PILL_LABELS[activePill];

  const close = useCallback(() => {
    stopSound();
    document.dispatchEvent(new CustomEvent('closeDeepFocus'));
  }, [stopSound]);

  // ---- Today's progress (side panel) ----
  const todayRef = new Date();
  const doneColumnIds = board.columns.filter(c => /done|completed|finish/i.test(c.title)).map(c => c.id);
  const isDone = (t: Task) => Boolean(t.completed || t.status === 'completed' || doneColumnIds.includes(t.columnId));
  const tasksDoneToday = board.tasks.filter(t => isDone(t) && sameLocalDay(t.completedAt, todayRef));
  const todayKeyLocal = `${todayRef.getFullYear()}-${String(todayRef.getMonth() + 1).padStart(2, '0')}-${String(todayRef.getDate()).padStart(2, '0')}`;
  const dueTodayOpen = board.tasks.filter(t => !isDone(t) && typeof t.dueDate === 'string' && t.dueDate.slice(0, 10) <= todayKeyLocal && t.dueDate !== '');
  const liveSessionMinutes = totalSecs > 0 && timeLeft > 0 && timeLeft < totalSecs ? Math.floor((totalSecs - timeLeft) / 60) : 0;
  const focusMinutesToday = (Number(todayStats.minutes) || 0) + liveSessionMinutes;
  const goalPct = Math.min(100, Math.round((focusMinutesToday / DAILY_FOCUS_GOAL_MIN) * 100));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4">
      <div
        className={`absolute inset-0 transition-colors duration-700 ${isRunning ? 'bg-slate-950/70' : 'bg-slate-950/50'}`}
        onClick={() => { if (!isRunning) close(); }}
      />

      {showCompletionDialog && (
        <div className="absolute inset-0 flex items-center justify-center z-20">
          <div className="border rounded-2xl p-8 shadow-2xl w-[90vw] sm:max-w-sm mx-4 text-center bg-card border-border">
            <CheckCircle2 className="w-8 h-8 text-primary mx-auto mb-4" />
            <h3 className="text-lg font-bold text-foreground">Session Complete!</h3>
            <p className="text-sm text-muted-foreground mb-6">
              Great work{selectedTask ? <> on <span className="font-medium text-foreground">{selectedTask.title}</span></> : ''}. Start a new session or finish for now.
            </p>
            <div className="flex gap-3">
              <button
                onClick={handleAnotherSession}
                className="flex-1 py-2.5 px-4 text-sm font-medium border rounded-xl text-muted-foreground border-border hover:bg-muted transition-all"
              >
                New Session
              </button>
              <button
                onClick={handleFinishSession}
                className="flex-1 py-2.5 px-4 text-sm font-medium bg-primary text-primary-foreground rounded-xl hover:opacity-90 transition-all"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      <div
        className="relative z-10 w-[96vw] sm:w-full max-w-6xl h-[92vh] flex items-stretch justify-center gap-4 animate-in fade-in-0 zoom-in-95 duration-300"
        onClick={e => e.stopPropagation()}
      >
        {/* Main focus card. Same layout as the task editor: this card is flex-1 in a
            max-w-6xl row and the side view is a 400px card beside it, so both columns
            are exactly as wide as on the Tasks page. */}
        <div className="h-full min-w-0 flex-1 flex flex-col overflow-hidden rounded-2xl border border-border/60 bg-card shadow-2xl">
        <div className="relative flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 border-b border-border/60">
          <div className="flex items-center gap-3 min-w-0">
            <div className="relative w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center flex-shrink-0">
              <Brain className="w-5 h-5 text-primary" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-foreground truncate">Deep Focus</h2>
              <p className="text-xs text-muted-foreground truncate">
                {selectedTask ? selectedTask.title : 'Select a task to focus on'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1 flex-shrink-0">
            {/* Same control as the task editor: only shown while the side view is hidden. */}
            {progressCollapsed && (
              <button
                type="button"
                onClick={() => setProgressCollapsed(false)}
                title="Expand side panel"
                aria-label="Show side view"
                aria-expanded={false}
                className="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-border bg-muted/40 hover:bg-muted text-xs font-semibold text-foreground transition-colors"
              >
                <PanelRightOpen className="w-3.5 h-3.5 text-primary" />
                <span className="hidden sm:inline">Side view</span>
              </button>
            )}
            <button
              onClick={close}
              aria-label="Close Deep Focus"
              className="p-2 text-muted-foreground hover:text-foreground hover:bg-muted rounded-full transition-all"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="p-4 sm:p-8 space-y-8 pb-24 max-w-3xl mx-auto w-full">
          <div className="flex flex-col items-center">
              <div className="relative w-60 h-60 sm:w-72 sm:h-72 lg:w-80 lg:h-80 max-w-[78vw] max-h-[78vw] mb-8 rounded-full">
              <div className="absolute inset-3 rounded-full bg-gradient-to-b from-muted/40 to-transparent" aria-hidden="true" />
              <svg className="relative w-full h-full -rotate-90" viewBox="0 0 190 190">
                <defs>
                  <linearGradient id="deep-focus-ring" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="hsl(var(--primary))" />
                    <stop offset="100%" stopColor="hsl(var(--primary) / 0.45)" />
                  </linearGradient>
                </defs>
                <circle
                  cx="95"
                  cy="95"
                  r={r}
                  stroke="currentColor"
                  strokeWidth="4"
                  fill="none"
                  className="text-muted/40"
                />
                <circle
                  cx="95"
                  cy="95"
                  r={r}
                  stroke="url(#deep-focus-ring)"
                  strokeWidth="5"
                  fill="none"
                  strokeDasharray={circ}
                  strokeDashoffset={circ * (1 - progress / 100)}
                  strokeLinecap="round"
                  className="transition-all duration-1000 ease-linear"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <div className="text-xs font-medium text-muted-foreground mb-1">{isRunning ? 'Focusing' : timeLeft < totalSecs && timeLeft > 0 ? 'Paused' : 'Ready'}</div>
                <div className="text-6xl sm:text-7xl font-light tracking-tight tabular-nums text-foreground">{Math.floor(timeLeft / 60).toString().padStart(2, '0')}:{(timeLeft % 60).toString().padStart(2, '0')}</div>
                <div className="text-xs mt-1 text-muted-foreground">{pillLabel}</div>
              </div>
            </div>

            <div className="relative inline-flex gap-1 flex-wrap justify-center mb-3 p-1 rounded-full bg-muted/50 border border-border/60">
              {(['20', '30', '40', '60'] as const).map(p => (
                <button
                  key={p}
                  onClick={() => selectPill(p)}
                  disabled={isRunning}
                  className={`px-4 py-1.5 rounded-full text-xs font-medium transition-all disabled:opacity-50 ${
                    activePill === p
                      ? 'bg-primary text-primary-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground hover:bg-background/70'
                  }`}
                >
                  {p} min
                </button>
              ))}
              <div className="relative">
                <button
                  onClick={() => selectPill('custom')}
                  disabled={isRunning}
                  className={`px-4 py-1.5 rounded-full text-xs font-medium transition-all disabled:opacity-50 ${
                    activePill === 'custom'
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:text-foreground hover:bg-background/70'
                  }`}
                >
                  {activePill === 'custom' && customMinutes > 0 ? `${customMinutes} min` : 'Custom'}
                </button>

                {showCustomPopup && (
                  <div
                    ref={customPopupRef}
                    className="absolute top-full mt-2 right-0 bg-card border border-border rounded-xl shadow-xl p-4 z-20 w-48"
                  >
                    <p className="text-xs font-semibold mb-2 text-foreground">Custom duration</p>
                    <div className="flex items-center gap-2 mb-3">
                      <input
                        type="number"
                        min="1"
                        max="240"
                        value={customInput}
                        onChange={e => setCustomInput(e.target.value)}
                        onKeyDown={e => e.key === 'Enter' && saveCustomDuration()}
                        placeholder="e.g. 92"
                        className="w-full px-2.5 py-1.5 bg-muted border border-border text-foreground rounded-lg text-sm outline-none focus:ring-2 focus:ring-primary/30"
                        autoFocus
                      />
                      <span className="text-xs text-muted-foreground flex-shrink-0">min</span>
                    </div>
                    <button
                      onClick={saveCustomDuration}
                      className="w-full py-1.5 bg-primary text-primary-foreground text-xs font-medium rounded-lg hover:opacity-90 transition-all"
                    >
                      Save
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          <hr className="border-t border-border/60" />

          {selectedTask && (
            <div className="space-y-7">
              <div className="space-y-3">
                <button
                  onClick={toggleSound}
                  className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all border ${
                    soundEnabled
                      ? 'bg-primary/10 border-primary/30 text-primary'
                      : 'bg-muted/50 border-border text-muted-foreground hover:bg-muted'
                  }`}
                >
                  {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                  {soundEnabled ? 'Sound On' : 'Sound Off'}
                </button>

                {soundEnabled && showSoundPicker && (
                  <div className="flex gap-2 flex-wrap">
                    {SOUND_OPTIONS.map(opt => (
                      <button
                        key={opt.id}
                        onClick={() => selectSound(opt.id)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all border ${
                          selectedSound === opt.id
                            ? 'bg-primary text-primary-foreground border-primary'
                            : 'bg-muted/50 border-border text-muted-foreground hover:bg-muted'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="mb-8">
                {!isRunning ? (
                  <button
                    onClick={timeLeft < totalSecs && totalSecs > 0 && timeLeft > 0 ? handleResume : handleStartSession}
                    className="w-full py-3 bg-primary text-primary-foreground rounded-xl font-semibold text-sm hover:opacity-90 flex items-center justify-center gap-2 transition-all"
                  >
                    <Play className="w-4 h-4" />
                    {timeLeft < totalSecs && timeLeft > 0 ? 'Resume Session' : 'Start Session'}
                  </button>
                ) : (
                  <button
                    onClick={handlePause}
                    className="w-full py-3 bg-muted text-muted-foreground rounded-xl font-semibold text-sm hover:bg-muted/80 flex items-center justify-center gap-2 transition-all"
                  >
                    <Pause className="w-4 h-4" />
                    Pause
                  </button>
                )}
              </div>

              <hr className="border-t border-border/60" />

              <div className="rounded-2xl border border-border bg-muted/20">
                <button
                  onClick={() => setSubtasksCollapsed(prev => !prev)}
                  className="w-full flex items-center justify-between px-4 py-3"
                >
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-semibold text-foreground">Sub-tasks</h3>
                    {effectiveSubtasks.length > 0 && (
                      <span className="text-xs text-muted-foreground">({subtaskDoneCount}/{effectiveSubtasks.length})</span>
                    )}
                  </div>
                  {subtasksCollapsed ? <ChevronDown className="w-4 h-4 text-muted-foreground" /> : <ChevronUp className="w-4 h-4 text-muted-foreground" />}
                </button>
                {!subtasksCollapsed && (
                  <div className="border-t border-border/60 px-4 py-3 space-y-3">
                    {effectiveSubtasks.length > 0 && (
                      <div className="w-full h-1.5 bg-muted rounded-full overflow-hidden">
                        <div className="h-full bg-primary rounded-full transition-all duration-300" style={{ width: `${subtaskPct}%` }} />
                      </div>
                    )}
                    {allSubtasksDone && (
                      <div className="text-xs text-primary bg-primary/10 px-2.5 py-1 rounded-md inline-block">
                        All sub-tasks are done ✓
                      </div>
                    )}
                    {effectiveSubtasks.length === 0 && <p className="text-xs text-muted-foreground">No sub-tasks yet. Add one below.</p>}
                    {effectiveSubtasks.length > 0 && (
                      <DragDropContext onDragEnd={handleDeepFocusReorder}>
                        <Droppable droppableId="deepfocus-subtasks">
                          {(provided) => (
                            <div ref={provided.innerRef} {...provided.droppableProps} className="space-y-1.5">
                              {effectiveSubtasks.map((subtask, index) => (
                                <Draggable key={subtask.id} draggableId={subtask.id} index={index}>
                                  {(provided) => (
                                    <div ref={provided.innerRef} {...provided.draggableProps} className="detail-item-row pl-2 pr-2.5 py-1.5 flex items-start gap-2.5 text-sm group min-w-0">
                                      <div {...provided.dragHandleProps} className="cursor-grab active:cursor-grabbing p-0.5 text-muted-foreground/30 hover:text-muted-foreground transition-colors flex-shrink-0">
                                        <GripVertical className="w-4 h-4" />
                                      </div>
                                      <CircleToggle
                                        completed={subtask.completed}
                                        onClick={() => updateSubtask(subtask.id, { completed: !subtask.completed })}
                                        size="sm"
                                        className="self-start"
                                      />
                                      {editingSubtaskId === subtask.id ? (
                                        <AutoGrowTextarea
                                          autoFocus
                                          className="flex-1 text-sm bg-muted/40 border border-primary/30 rounded px-1.5 py-0.5 min-w-0"
                                          value={editingSubtaskText}
                                          onChange={e => setEditingSubtaskText(e.target.value)}
                                          onBlur={() => saveSubtaskEdit(subtask.id)}
                                          onKeyDown={e => {
                                            if (e.key === 'Enter' && !e.shiftKey) {
                                              e.preventDefault();
                                              saveSubtaskEdit(subtask.id);
                                            }
                                          }}
                                        />
                                      ) : (
                                        <ExpandableRowText
                                          text={subtask.text}
                                          onClick={(e) => { e.stopPropagation(); setEditingSubtaskId(subtask.id); setEditingSubtaskText(subtask.text); }}
                                          textClassName={`cursor-text ${subtask.completed ? 'line-through text-muted-foreground' : 'text-foreground'}`}
                                        />
                                      )}
                                      <button
                                        onClick={() => removeSubtask(subtask.id)}
                                        className="p-1 text-muted-foreground hover:text-destructive opacity-0 group-hover:opacity-100 transition-all shrink-0"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  )}
                                </Draggable>
                              ))}
                              {provided.placeholder}
                            </div>
                          )}
                        </Droppable>
                      </DragDropContext>
                    )}
                    <div className="flex gap-2">
                      <AutoGrowTextarea
                        value={newSubtaskText}
                        onChange={e => setNewSubtaskText(e.target.value)}
                        onKeyDown={e => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            addSubtask();
                          }
                        }}
                        placeholder="Add sub-task"
                        className="flex-1 bg-muted/40 border border-border rounded-lg px-3 py-1.5 text-xs"
                      />
                      <button onClick={addSubtask} className="px-3 py-1.5 text-xs bg-primary text-primary-foreground rounded-lg shrink-0">Add</button>
                    </div>
                  </div>
                )}
              </div>

              <div className="rounded-2xl border border-border bg-muted/20">
                <button
                  onClick={() => setChecklistsCollapsed(prev => !prev)}
                  className="w-full flex items-center justify-between px-4 py-3"
                >
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-semibold text-foreground">Checklist</h3>
                    {focusChecklistItems.length > 0 && (
                      <span className="text-xs text-muted-foreground">({focusChecklistItems.length})</span>
                    )}
                  </div>
                  {checklistsCollapsed ? <ChevronDown className="w-4 h-4 text-muted-foreground" /> : <ChevronUp className="w-4 h-4 text-muted-foreground" />}
                </button>
                {!checklistsCollapsed && (
                  <div className="border-t border-border/60 px-4 py-3 space-y-3">
                    {focusChecklists.length === 0 && focusChecklistItems.length === 0 && <p className="text-xs text-muted-foreground">No checklist yet. Add an item to create one.</p>}
                    {(focusChecklists.length > 0 || focusChecklistItems.length > 0) && (
                      <DragDropContext onDragEnd={handleDeepFocusReorder}>
                        {focusChecklists.length > 0 && (
                          <Droppable droppableId="deepfocus-checklist-lists">
                            {(provided) => (
                              <div ref={provided.innerRef} {...provided.droppableProps} className="space-y-2">
                                {focusChecklists.map((list, index) => {
                                  const isCollapsed = collapsedDraftChecklists.has(list.id);
                                  return (
                                    <Draggable key={list.id} draggableId={list.id} index={index}>
                                      {(provided) => (
                                      <div ref={provided.innerRef} {...provided.draggableProps} className="rounded-xl border border-border bg-muted/20 overflow-hidden">
                                        <div className="flex items-center gap-2.5 px-3 py-2 hover:bg-muted/30 transition-all min-w-0 group/header">
                                          <div {...provided.dragHandleProps} className="cursor-grab active:cursor-grabbing p-0.5 text-muted-foreground/30 hover:text-muted-foreground transition-colors flex-shrink-0">
                                            <GripVertical className="w-4 h-4" />
                                          </div>
                                          <button
                                            onClick={() => setCollapsedDraftChecklists(prev => { const next = new Set(prev); isCollapsed ? next.delete(list.id) : next.add(list.id); return next; })}
                                            className="flex-1 flex items-center gap-2 text-left min-w-0"
                                          >
                                            {editingDraftChecklistId === list.id ? (
                                              <input
                                                autoFocus
                                                className="text-sm text-foreground bg-muted/40 border border-primary/30 rounded px-1.5 py-0.5 min-w-0"
                                                value={editingDraftChecklistTitle}
                                                onChange={e => setEditingDraftChecklistTitle(e.target.value)}
                                                onBlur={() => {
                                                  if (editingDraftChecklistTitle.trim()) {
                                                    updateTask(selectedTask.id, {
                                                      checklists: selectedTask.checklists.map(cl => cl.id === list.id ? { ...cl, title: editingDraftChecklistTitle.trim() } : cl),
                                                    });
                                                  }
                                                  setEditingDraftChecklistId(null);
                                                }}
                                                onKeyDown={e => {
                                                  if (e.key === 'Enter') {
                                                    if (editingDraftChecklistTitle.trim()) {
                                                      updateTask(selectedTask.id, {
                                                        checklists: selectedTask.checklists.map(cl => cl.id === list.id ? { ...cl, title: editingDraftChecklistTitle.trim() } : cl),
                                                      });
                                                    }
                                                    setEditingDraftChecklistId(null);
                                                  }
                                                }}
                                              />
                                            ) : (
                                              <span onClick={(e) => { e.stopPropagation(); setEditingDraftChecklistId(list.id); setEditingDraftChecklistTitle(list.title); }} className="flex-1 text-sm font-semibold text-foreground cursor-text truncate">
                                                {list.title}
                                              </span>
                                            )}
                                            <span className="text-sm text-muted-foreground shrink-0">({list.items.length})</span>
                                          </button>
                                          <div className="flex items-center gap-1 shrink-0">
                                            <button
                                                onClick={() => updateTask(selectedTask.id, { checklists: selectedTask.checklists.filter(cl => cl.id !== list.id) })}
                                                className="p-1 text-muted-foreground hover:text-destructive opacity-0 group-hover/header:opacity-100 transition-all shrink-0"
                                              >
                                                <Trash2 className="w-3.5 h-3.5" />
                                              </button>
                                              <button onClick={() => setCollapsedDraftChecklists(prev => { const next = new Set(prev); isCollapsed ? next.delete(list.id) : next.add(list.id); return next; })} className="p-1 text-muted-foreground hover:text-foreground shrink-0">
                                                {isCollapsed ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
                                              </button>
                                            </div>
                                          </div>
                                          {!isCollapsed && (
                                            <div className="border-t border-border/60 px-3 py-2 space-y-1.5">
                                              <Droppable droppableId={`deepfocus-checklist-${list.id}`}>
                                                {(provided) => (
                                                  <div ref={provided.innerRef} {...provided.droppableProps} className="space-y-1.5">
                                                    {list.items.length === 0 && <p className="text-xs text-muted-foreground px-3 pb-1">No items yet</p>}
                                                    {list.items.map((item, idx) => (
                                                      <Draggable key={item.id} draggableId={item.id} index={idx}>
                                                        {(provided) => (
                                                          <div ref={provided.innerRef} {...provided.draggableProps} className="detail-item-row pl-2 pr-2.5 py-1.5 flex items-start gap-2.5 text-sm group min-w-0">
                                                            <div {...provided.dragHandleProps} className="cursor-grab active:cursor-grabbing p-0.5 text-muted-foreground/30 hover:text-muted-foreground transition-colors flex-shrink-0">
                                                              <GripVertical className="w-4 h-4" />
                                                            </div>
                                                            <SquareToggle
                                                              completed={item.completed}
                                                              onClick={() => toggleChecklistItem(selectedTask.id, list.id, item.id)}
                                                              size="md"
                                                            />
                                                            {editingChecklistItemId === item.id ? (
                                                              <AutoGrowTextarea maxHeight={240}
                                                                autoFocus
                                                                className="flex-1 text-sm bg-muted/40 border border-primary/30 rounded px-1.5 py-0.5 min-w-0"
                                                                value={editingChecklistItemText}
                                                                onChange={e => setEditingChecklistItemText(e.target.value)}
                                                                onBlur={() => saveChecklistItemEdit(list.id, item.id)}
                                                                onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); saveChecklistItemEdit(list.id, item.id); } }}
                                                              />
                                                            ) : (
                                                              <ExpandableRowText
                                                                text={item.text}
                                                                onClick={(e) => { e.stopPropagation(); setEditingChecklistItemId(item.id); setEditingChecklistItemText(item.text); }}
                                                                textClassName={`cursor-text ${item.completed ? 'line-through text-muted-foreground' : 'text-foreground'}`}
                                                              />
                                                            )}
                                                            <button
                                                              onClick={() => deleteChecklistItem(selectedTask.id, list.id, item.id)}
                                                              className="p-1 text-muted-foreground hover:text-destructive opacity-0 group-hover:opacity-100 transition-all shrink-0"
                                                            >
                                                              <Trash2 className="w-3.5 h-3.5" />
                                                            </button>
                                                          </div>
                                                        )}
                                                      </Draggable>
                                                    ))}
                                                    {provided.placeholder}
                                                  </div>
                                                )}
                                              </Droppable>
                                              <div className="flex gap-2 pt-1">
                                                <AutoGrowTextarea
                                                  value={perChecklistInput[list.id] ?? ''}
                                                  onChange={e => setPerChecklistInput(prev => ({ ...prev, [list.id]: e.target.value }))}
                                                  onKeyDown={e => {
                                                    if (e.key === 'Enter' && !e.shiftKey) {
                                                      e.preventDefault();
                                                      addNamedChecklistItem(list.id);
                                                    }
                                                  }}
                                                  placeholder="Add item"
                                                  className="flex-1 bg-muted/40 border border-border rounded-lg px-3 py-1.5 text-xs"
                                                />
                                                <button onClick={() => addNamedChecklistItem(list.id)} className="px-3 py-1.5 text-xs bg-primary text-primary-foreground rounded-lg shrink-0">Add</button>
                                              </div>
                                            </div>
                                          )}
                                        </div>
                                      )}
                                    </Draggable>
                                  );
                                })}
                                {provided.placeholder}
                              </div>
                            )}
                          </Droppable>
                        )}
                        {focusChecklists.length === 0 && focusChecklistItems.length > 0 && (
                          <Droppable droppableId="deepfocus-checklist">
                            {(provided) => (
                              <div ref={provided.innerRef} {...provided.droppableProps} className="space-y-1.5">
                                {focusChecklistItems.map((item, index) => (
                                  <Draggable key={item.id} draggableId={item.id} index={index}>
                                    {(provided) => (
                                      <div ref={provided.innerRef} {...provided.draggableProps} className="detail-item-row pl-2 pr-2.5 py-1.5 flex items-start gap-2.5 text-sm group min-w-0">
                                        <div {...provided.dragHandleProps} className="cursor-grab active:cursor-grabbing p-0.5 text-muted-foreground/30 hover:text-muted-foreground transition-colors flex-shrink-0">
                                          <GripVertical className="w-4 h-4" />
                                        </div>
                                        <SquareToggle
                                          completed={item.completed}
                                          onClick={() => toggleChecklistItem(selectedTask.id, item.checklistId, item.id)}
                                          size="md"
                                        />
                                        {editingChecklistItemId === item.id ? (
                                          <AutoGrowTextarea
                                            autoFocus
                                            className="flex-1 text-sm bg-muted/40 border border-primary/30 rounded px-1.5 py-0.5 min-w-0"
                                            value={editingChecklistItemText}
                                            onChange={e => setEditingChecklistItemText(e.target.value)}
                                            onBlur={() => saveChecklistItemEdit(item.checklistId, item.id)}
                                            onKeyDown={e => {
                                              if (e.key === 'Enter' && !e.shiftKey) {
                                                e.preventDefault();
                                                saveChecklistItemEdit(item.checklistId, item.id);
                                              }
                                            }}
                                          />
                                        ) : (
                                          <ExpandableRowText
                                            text={item.text}
                                            onClick={(e) => { e.stopPropagation(); setEditingChecklistItemId(item.id); setEditingChecklistItemText(item.text); }}
                                            textClassName={`cursor-text ${item.completed ? 'line-through text-muted-foreground' : 'text-foreground'}`}
                                          />
                                        )}
                                        <button
                                          onClick={() => deleteChecklistItem(selectedTask.id, item.checklistId, item.id)}
                                          className="p-1 text-muted-foreground hover:text-destructive opacity-0 group-hover:opacity-100 transition-all shrink-0"
                                        >
                                          <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                      </div>
                                    )}
                                  </Draggable>
                                ))}
                                {provided.placeholder}
                              </div>
                            )}
                          </Droppable>
                        )}
                      </DragDropContext>
                    )}
                    <div className="flex gap-2">
                      <AutoGrowTextarea
                        value={newChecklistTitle}
                        onChange={e => setNewChecklistTitle(e.target.value)}
                        onKeyDown={e => {
                          if (e.key === 'Enter' && !e.shiftKey && newChecklistTitle.trim()) {
                            e.preventDefault();
                            addNamedChecklist();
                          }
                        }}
                        placeholder="New checklist name"
                        className="flex-1 bg-muted/40 border border-border rounded-lg px-3 py-2 text-sm"
                      />
                      <button onClick={addNamedChecklist} disabled={!newChecklistTitle.trim()} className="px-4 py-2 text-xs font-semibold bg-primary text-primary-foreground rounded-lg shrink-0">Add checklist</button>
                    </div>
                  </div>
                )}
              </div>

              <div className="rounded-2xl border border-border bg-muted/20">
                <button
                  onClick={() => setAttachmentsCollapsed(prev => !prev)}
                  className="w-full flex items-center justify-between px-4 py-3"
                >
                  <div className="flex items-center gap-2">
                    <Paperclip className="w-4 h-4 text-muted-foreground" />
                    <h3 className="text-sm font-semibold text-foreground">Attachments</h3>
                    {(selectedTask.attachments?.length ?? 0) > 0 && (
                      <span className="text-xs text-muted-foreground">({(selectedTask.attachments ?? []).length})</span>
                    )}
                  </div>
                  {attachmentsCollapsed ? <ChevronDown className="w-4 h-4 text-muted-foreground" /> : <ChevronUp className="w-4 h-4 text-muted-foreground" />}
                </button>
                {!attachmentsCollapsed && (
                  <div className="border-t border-border/60 px-4 py-3 space-y-3">
                    <label className="relative flex flex-col items-center justify-center w-full min-h-[100px] border-2 border-dashed border-border rounded-xl bg-muted/20 hover:bg-muted/40 hover:border-primary/50 transition-all cursor-pointer overflow-hidden">
                      <div className="flex flex-col items-center justify-center py-4 pointer-events-none">
                        <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center mb-2">
                          {showUploadingFiles || uploadingFiles ? <Loader2 className="w-5 h-5 text-primary animate-spin" /> : <Paperclip className="w-5 h-5 text-primary" />}
                        </div>
                        <p className="text-sm font-medium text-foreground">{showUploadingFiles || uploadingFiles ? 'Uploading files...' : 'Click to upload or drag and drop'}</p>
                        <p className="text-xs text-muted-foreground mt-1">PDF, Images, Documents (max 10MB)</p>
                      </div>
                      <input ref={fileInputRef} type="file" multiple onChange={handleFileUpload} className="absolute inset-0 w-full h-full opacity-0 cursor-pointer" />
                    </label>
                    {showUploadingFiles && (
                      <div className="bg-background/60 backdrop-blur-[1px] flex items-center justify-center rounded-xl py-4">
                        <div className="flex items-center gap-2">
                          <div className="w-4 h-4 border-2 border-primary border-t-transparent rounded-full animate-spin" />
                          <span className="text-sm font-medium">Uploading...</span>
                        </div>
                      </div>
                    )}
                    {(selectedTask.attachments?.length ?? 0) > 0 ? (
                      <FreeAttachmentList
                        attachments={selectedTask.attachments || []}
                        onReorder={(newItems) => updateTask(selectedTask.id, { attachments: newItems })}
                        onDelete={(id) => deleteAttachment(id)}
                        taskId={selectedTask.id}
                        taskTitle={selectedTask.title}
                      />
                    ) : null}
                  </div>
                )}
              </div>

              <div className="rounded-2xl border border-border bg-muted/20">
                <button
                  onClick={() => setImagesCollapsed(prev => !prev)}
                  className="w-full flex items-center justify-between px-4 py-3"
                >
                  <div className="flex items-center gap-2">
                    <Image className="w-4 h-4 text-muted-foreground" />
                    <h3 className="text-sm font-semibold text-foreground">Images</h3>
                    {(selectedTask.images?.length ?? 0) > 0 && (
                      <span className="text-xs text-muted-foreground">({(selectedTask.images ?? []).length})</span>
                    )}
                  </div>
                  {imagesCollapsed ? <ChevronDown className="w-4 h-4 text-muted-foreground" /> : <ChevronUp className="w-4 h-4 text-muted-foreground" />}
                </button>
                {!imagesCollapsed && (
                  <div className="border-t border-border/60 px-4 py-3 space-y-3">
                    <label className="relative flex flex-col items-center justify-center w-full min-h-[100px] border-2 border-dashed border-border rounded-xl bg-muted/20 hover:bg-muted/40 hover:border-primary/50 transition-all cursor-pointer overflow-hidden">
                      <div className="flex flex-col items-center justify-center py-4 pointer-events-none">
                        <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center mb-2">
                          {showUploadingImages || uploadingImages ? <Loader2 className="w-5 h-5 text-primary animate-spin" /> : <Image className="w-5 h-5 text-primary" />}
                        </div>
                        <p className="text-sm font-medium text-foreground">{showUploadingImages || uploadingImages ? 'Uploading images...' : 'Click to upload'}</p>
                        <p className="text-xs text-muted-foreground mt-1">PNG, JPG, GIF (max 10MB)</p>
                      </div>
                      <input ref={imageInputRef} type="file" multiple onChange={handleImageUpload} accept="image/*,.heic,.heif" className="absolute inset-0 w-full h-full opacity-0 cursor-pointer" />
                    </label>
                    {showUploadingImages && (
                      <div className="bg-background/60 backdrop-blur-[1px] flex items-center justify-center rounded-xl py-4">
                        <div className="flex items-center gap-2">
                          <div className="w-4 h-4 border-2 border-primary border-t-transparent rounded-full animate-spin" />
                          <span className="text-sm font-medium">Uploading...</span>
                        </div>
                      </div>
                    )}
{(selectedTask.images?.length ?? 0) > 0 ? (
                      <DraggableImageGrid
                        images={selectedTask.images || []}
                        onReorder={(newItems) => updateTask(selectedTask.id, { images: newItems })}
                        onRemove={(id) => deleteImage(id)}
                      />
                    ) : null}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Phones and narrow windows: compact summary (the side view needs a wide screen). */}
          <div className={`lg:hidden grid-cols-3 gap-2 ${progressCollapsed ? 'hidden' : 'grid'}`}>
            {[
              { label: 'Focus min', value: focusMinutesToday },
              { label: 'Sessions', value: todayStats.sessionsCompleted ?? todayStats.sessions },
              typeof xpSummary?.todayXp === 'number'
                ? { label: 'XP today', value: xpSummary.todayXp }
                : { label: 'Done today', value: tasksDoneToday.length },
            ].map(stat => (
              <div key={stat.label} className="rounded-xl border border-border/70 bg-muted/20 px-3 py-2 min-w-0">
                <div className="text-lg font-bold text-foreground tabular-nums truncate">{stat.value}</div>
                <div className="text-xs text-muted-foreground truncate">{stat.label}</div>
              </div>
            ))}
          </div>
        </div>
        </div>
        </div>

        {/* Side view: same card, width and header as the task editor's side view
            (TaskSideViewPanel). Hidden, the focus card takes the full width. */}
        <aside
          aria-label="Side view"
          className={`${progressCollapsed ? 'hidden' : 'hidden lg:flex'} lg:w-[400px] flex-shrink-0 h-full flex-col min-h-0 rounded-2xl border border-border bg-card shadow-2xl overflow-hidden animate-side-panel-in`}
        >
          <div className="w-full h-full flex flex-col min-h-0">
            <div className="px-4 py-3 border-b border-border flex items-center justify-between gap-2 bg-muted/40 rounded-t-2xl flex-shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <Sliders className="w-4 h-4 text-primary flex-shrink-0" />
                <span className="text-xs font-black uppercase tracking-wider text-foreground truncate">Side View</span>
              </div>
              <button
                type="button"
                onClick={() => setProgressCollapsed(true)}
                title="Hide side view"
                aria-label="Hide side view"
                aria-expanded={true}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-muted-foreground hover:text-foreground hover:bg-muted transition-colors flex-shrink-0"
              >
                <ChevronsLeft className="w-4 h-4" />
                <span className="hidden sm:inline">Hide</span>
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-foreground">Today's progress</h3>
                <p className="text-xs text-muted-foreground">{new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}</p>
              </div>
              {/* Mascot slot (renders only if the XP feature ships a Mascot component) */}
              {Mascot && xpSummary?.petEnabled !== false && (
                <React.Suspense fallback={null}>
                  <div className="flex justify-center" data-testid="deep-focus-mascot-slot">
                    <Mascot context="deep-focus" running={isRunning} level={xpSummary?.level} timeLeft={timeLeft} totalSecs={totalSecs} />
                  </div>
                </React.Suspense>
              )}
              {typeof xpSummary?.level === 'number' && (
                <div className="text-[11px] text-muted-foreground text-center">Level <span className="font-semibold text-foreground tabular-nums">{xpSummary.level}</span></div>
              )}
              {/* Daily goal ring */}
              <div className="flex items-center gap-4 rounded-2xl border border-border/70 bg-card p-4">
                <div className="relative w-16 h-16 flex-shrink-0">
                  <svg className="w-16 h-16 -rotate-90" viewBox="0 0 64 64">
                    <circle cx="32" cy="32" r="27" stroke="currentColor" strokeWidth="6" fill="none" className="text-muted/40" />
                    <circle
                      cx="32" cy="32" r="27" stroke="currentColor" strokeWidth="6" fill="none" strokeLinecap="round"
                      strokeDasharray={2 * Math.PI * 27}
                      strokeDashoffset={2 * Math.PI * 27 * (1 - goalPct / 100)}
                      className="text-primary transition-all duration-700"
                    />
                  </svg>
                  <div className="absolute inset-0 flex items-center justify-center text-xs font-bold text-foreground tabular-nums">{goalPct}%</div>
                </div>
                <div className="min-w-0">
                  <div className="text-2xl font-black tracking-tight text-foreground tabular-nums truncate">{focusMinutesToday}<span className="text-xs font-medium text-muted-foreground ml-1">min</span></div>
                  <div className="text-[11px] text-muted-foreground truncate">of {DAILY_FOCUS_GOAL_MIN} min daily focus goal</div>
                  {liveSessionMinutes > 0 && (
                    <div className="text-[10px] text-primary font-medium truncate">incl. {liveSessionMinutes} min this session</div>
                  )}
                </div>
              </div>

              {/* Stat tiles */}
              <div className="grid grid-cols-2 gap-2.5">
                {[
                  { icon: Timer, label: 'Sessions done', value: todayStats.sessionsCompleted ?? todayStats.sessions },
                  { icon: Flame, label: 'Day streak', value: typeof xpSummary?.streak === 'number' ? xpSummary.streak : (todayStats.streakDays ?? 0) },
                  { icon: CalendarCheck, label: 'Tasks done', value: tasksDoneToday.length },
                  ...(typeof xpSummary?.todayXp === 'number'
                    ? [{ icon: Sparkles, label: 'XP today', value: xpSummary.todayXp }]
                    : [{ icon: Target, label: 'Due today', value: dueTodayOpen.length }]),
                ].map(stat => (
                  <div key={stat.label} className="rounded-xl border border-border/70 bg-card px-3 py-2.5 min-w-0">
                    <div className="flex items-center gap-1.5 text-muted-foreground min-w-0">
                      <stat.icon className="w-3.5 h-3.5 flex-shrink-0" />
                      <span className="text-xs font-medium truncate">{stat.label}</span>
                    </div>
                    <div className="text-xl font-bold text-foreground tabular-nums mt-0.5 truncate">{stat.value}</div>
                  </div>
                ))}
              </div>

              {/* Last 7 days */}
              {Array.isArray(todayStats.last7) && todayStats.last7.length > 0 && (
                <div className="rounded-xl border border-border/70 bg-card p-3">
                  <div className="text-xs font-medium text-muted-foreground mb-2 truncate">Focus minutes · last 7 days</div>
                  <div className="flex items-end gap-1.5 h-16">
                    {todayStats.last7.map((d, i) => {
                      const max = Math.max(1, ...todayStats.last7!.map(x => x.minutes));
                      const isToday = i === todayStats.last7!.length - 1;
                      return (
                        <div key={d.date} className="flex-1 flex flex-col items-center gap-1 min-w-0" title={`${d.date}: ${d.minutes} min`}>
                          <div className="w-full flex-1 flex items-end">
                            <div
                              className={`w-full rounded-md transition-all duration-500 ${isToday ? 'bg-primary' : 'bg-primary/35'}`}
                              style={{ height: `${Math.max(6, (d.minutes / max) * 100)}%` }}
                            />
                          </div>
                          <span className="text-[9px] text-muted-foreground">{new Date(`${d.date}T00:00:00`).toLocaleDateString(undefined, { weekday: 'narrow' })}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Current task */}
              {selectedTask && (
                <div className="rounded-xl border border-border/70 bg-card p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <div className="flex items-center gap-1.5 text-muted-foreground min-w-0">
                      <ListChecks className="w-3.5 h-3.5 flex-shrink-0" />
                      <span className="text-xs font-medium truncate">Current task</span>
                    </div>
                    {effectiveSubtasks.length > 0 && (
                      <span className="text-[10px] font-semibold text-muted-foreground tabular-nums flex-shrink-0">{subtaskDoneCount}/{effectiveSubtasks.length}</span>
                    )}
                  </div>
                  <p className="text-sm font-medium text-foreground truncate" title={selectedTask.title}>{selectedTask.title}</p>
                  {effectiveSubtasks.length > 0 ? (
                    <>
                      <div className="w-full h-1.5 bg-muted rounded-full overflow-hidden">
                        <div className="h-full bg-primary rounded-full transition-all duration-300" style={{ width: `${subtaskPct}%` }} />
                      </div>
                      <div className="space-y-1">
                        {effectiveSubtasks.map(subtask => (
                          <div key={subtask.id} className="flex items-center gap-2 min-w-0 rounded-md px-1 py-0.5 hover:bg-muted/40 transition-colors">
                            <CircleToggle
                              completed={subtask.completed}
                              onClick={() => updateSubtask(subtask.id, { completed: !subtask.completed })}
                              size="sm"
                            />
                            <span className={`text-xs truncate min-w-0 ${subtask.completed ? 'line-through text-muted-foreground' : 'text-foreground'}`} title={subtask.text}>{subtask.text}</span>
                          </div>
                        ))}
                      </div>
                    </>
                  ) : (
                    <p className="text-[11px] text-muted-foreground">No sub-tasks on this task.</p>
                  )}
                  {focusChecklistItems.length > 0 && (
                    <div className="text-[11px] text-muted-foreground truncate">
                      Checklist: <span className="font-semibold text-foreground tabular-nums">{focusChecklistItems.filter(i => i.completed).length}/{focusChecklistItems.length}</span> done
                    </div>
                  )}
                </div>
              )}

              {/* Completed today */}
              <div className="space-y-1.5">
                <div className="text-xs font-medium text-muted-foreground truncate">Completed today</div>
                {tasksDoneToday.length === 0 ? (
                  <p className="text-[11px] text-muted-foreground">Nothing finished yet — this session can be the first.</p>
                ) : (
                  tasksDoneToday.slice(0, 8).map(t => (
                    <div key={t.id} className="flex items-center gap-2 min-w-0">
                      <CheckCircle2 className="w-3.5 h-3.5 text-primary flex-shrink-0" />
                      <span className="text-xs text-muted-foreground line-through truncate min-w-0" title={t.title}>{t.title}</span>
                    </div>
                  ))
                )}
              </div>

              {/* Up next */}
              {dueTodayOpen.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-muted-foreground truncate">Still due today</div>
                  {dueTodayOpen.slice(0, 6).map(t => (
                    <button
                      key={t.id}
                      type="button"
                      disabled={isRunning}
                      onClick={() => setSelectedTask(t)}
                      title={isRunning ? 'Pause to switch tasks' : `Focus on ${t.title}`}
                      className={`w-full flex items-center gap-2 min-w-0 rounded-lg px-2 py-1.5 text-left transition-colors disabled:opacity-60 ${selectedTask?.id === t.id ? 'bg-primary/10 text-primary' : 'hover:bg-muted/60 text-foreground'}`}
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-primary/60 flex-shrink-0" />
                      <span className="text-xs truncate min-w-0">{t.title}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
};

export default DeepFocusMode;
