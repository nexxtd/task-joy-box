import React, { useCallback, useEffect, useRef, useState } from 'react';
import { X, Play, Pause, Brain, Plus, Volume2, VolumeX, CheckCircle2, Trash2, GripVertical, Paperclip, Image, Loader2, ChevronDown, ChevronUp, PanelRightClose, PanelRightOpen, Flame, Timer, Target, ListChecks, CalendarCheck, Sparkles } from 'lucide-react';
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

function createSoundEngine(ctx: AudioContext, type: SoundType): () => void {
  const nodes: AudioNode[] = [];

  const makeNoise = (gainVal = 0.15) => {
    const bufferSize = ctx.sampleRate * 3;
    const buf = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < bufferSize; i += 1) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const gain = ctx.createGain();
    gain.gain.value = gainVal;
    src.connect(gain);
    nodes.push(src, gain);
    return { src, gain };
  };

  if (type === 'whitenoise') {
    const { src, gain } = makeNoise(0.12);
    gain.connect(ctx.destination);
    src.start();
  } else if (type === 'rain') {
    const { src, gain } = makeNoise(0.25);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 600;
    gain.connect(filter);
    filter.connect(ctx.destination);
    src.start();
    nodes.push(filter);

    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.05;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 80;
    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);
    lfo.start();
    nodes.push(lfo, lfoGain);
  } else if (type === 'lofi') {
    const osc1 = ctx.createOscillator();
    osc1.type = 'triangle';
    osc1.frequency.value = 110;
    const osc2 = ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.value = 165;
    osc2.detune.value = 8;
    const gain = ctx.createGain();
    gain.gain.value = 0.07;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 800;
    osc1.connect(gain);
    osc2.connect(gain);
    gain.connect(filter);
    filter.connect(ctx.destination);
    osc1.start();
    osc2.start();
    nodes.push(osc1, osc2, gain, filter);

    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.1;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 20;
    lfo.connect(lfoGain);
    lfoGain.connect(osc1.frequency);
    lfo.start();
    nodes.push(lfo, lfoGain);
  } else if (type === 'cafe') {
    const { src, gain } = makeNoise(0.15);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 800;
    bp.Q.value = 0.5;
    gain.connect(bp);
    bp.connect(ctx.destination);
    src.start();
    nodes.push(bp);

    const { src: src2, gain: gain2 } = makeNoise(0.04);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 2000;
    gain2.connect(hp);
    hp.connect(ctx.destination);
    src2.start();
    nodes.push(hp);

    const lfOsc = ctx.createOscillator();
    lfOsc.type = 'sine';
    lfOsc.frequency.value = 80;
    const lfGain = ctx.createGain();
    lfGain.gain.value = 0.03;
    lfOsc.connect(lfGain);
    lfGain.connect(ctx.destination);
    lfOsc.start();
    nodes.push(lfOsc, lfGain);
  } else if (type === 'nature') {
    const { src, gain } = makeNoise(0.18);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1200;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 200;
    gain.connect(hp);
    hp.connect(lp);
    lp.connect(ctx.destination);
    src.start();
    nodes.push(lp, hp);
  }

  return () => {
    nodes.forEach(node => {
      try {
        if (node instanceof AudioBufferSourceNode || node instanceof OscillatorNode) (node as any).stop();
        node.disconnect();
      } catch {
        // ignore cleanup failures
      }
    });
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
  const [showDetailDialog, setShowDetailDialog] = useState(false);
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

  const handleCompletedTask = useCallback(() => {
    setShowCompletionDialog(false);
    setShowDetailDialog(true);
  }, []);

  const handleFinalComplete = useCallback(async () => {
    await saveSession(true);
    if (selectedTask) {
      const doneCol = board.columns.find(c => c.title.toLowerCase().trim() === 'done' || c.title.toLowerCase().trim() === 'completed');
      updateTask(selectedTask.id, {
        completed: true,
        completedAt: new Date().toISOString(),
        status: 'completed',
        ...(doneCol ? { columnId: doneCol.id } : {}),
      });
    }
    setShowDetailDialog(false);
    setShowCompletionDialog(false);
    document.dispatchEvent(new CustomEvent('closeDeepFocus'));
  }, [saveSession, selectedTask, board.columns, updateTask]);

  const handleBackToCompletion = useCallback(() => {
    setShowDetailDialog(false);
    setShowCompletionDialog(true);
  }, []);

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
        className={`absolute inset-0 transition-colors duration-700 ${isRunning ? 'bg-slate-950/60' : 'bg-slate-950/35'} backdrop-blur-md`}
        onClick={() => { if (!isRunning) close(); }}
      />

      {showCompletionDialog && (
        <div className="absolute inset-0 flex items-center justify-center z-20">
          <div className="border rounded-2xl p-8 shadow-2xl w-[90vw] sm:max-w-sm mx-4 text-center bg-card border-border">
            <CheckCircle2 className="w-8 h-8 text-primary mx-auto mb-4" />
            <h3 className="text-lg font-bold text-foreground">Session Complete!</h3>
            <p className="text-sm text-muted-foreground mb-6">
              Great work! Did you complete <span className="font-medium text-foreground">{selectedTask?.title || 'the task'}</span>?
            </p>
            <div className="flex gap-3">
              <button
                onClick={handleAnotherSession}
                className="flex-1 py-2.5 px-4 text-sm font-medium border rounded-xl text-muted-foreground border-border hover:bg-muted transition-all"
              >
                Start Another
              </button>
              <button
                onClick={handleCompletedTask}
                className="flex-1 py-2.5 px-4 text-sm font-medium bg-primary text-primary-foreground rounded-xl hover:opacity-90 transition-all"
              >
                Yes, Done!
              </button>
            </div>
          </div>
        </div>
      )}

      {showDetailDialog && selectedTask && (
        <div className="absolute inset-0 flex items-center justify-center z-20">
          <div className="border rounded-2xl p-8 shadow-2xl w-[90vw] sm:max-w-md mx-4 bg-card border-border max-h-[80vh] overflow-y-auto">
            <div className="flex items-center gap-3 mb-4 min-w-0">
              <CheckCircle2 className="w-6 h-6 text-primary flex-shrink-0" />
              <div className="min-w-0">
                <h3 className="text-base font-bold text-foreground truncate">Review & Complete</h3>
                <p className="text-xs text-muted-foreground truncate">{selectedTask.title}</p>
              </div>
            </div>

            <div className="rounded-xl bg-muted/30 p-3 mb-4 flex items-center justify-between">
              <span className="text-sm text-muted-foreground">Session Duration</span>
              <span className="text-sm font-semibold text-foreground">{Math.round(totalSecs / 60)} min</span>
            </div>

            <div className="rounded-2xl border border-border bg-muted/20 mb-6">
              <div className="w-full flex items-center justify-between px-4 py-3">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-semibold text-foreground">Sub-tasks</h3>
                  {effectiveSubtasks.length > 0 && (
                    <span className="text-xs text-muted-foreground">({subtaskDoneCount}/{effectiveSubtasks.length})</span>
                  )}
                </div>
              </div>
              <div className="border-t border-border/60 px-4 py-3 space-y-1.5">
                {allSubtasksDone && (
                  <div className="text-xs text-primary bg-primary/10 px-2.5 py-1 rounded-md inline-block">
                    All sub-tasks are done ✓
                  </div>
                )}
                {effectiveSubtasks.length === 0 && <p className="text-xs text-muted-foreground">No sub-tasks.</p>}
                {effectiveSubtasks.map((subtask) => (
                  <div key={subtask.id} className="detail-item-row px-2 py-1.5 flex items-center gap-2.5 text-sm group min-w-0">
                    <CircleToggle
                      completed={subtask.completed}
                      onClick={() => updateSubtask(subtask.id, { completed: !subtask.completed })}
                      size="md"
                    />
                    <ExpandableRowText
                      text={subtask.text}
                      textClassName={`${subtask.completed ? 'line-through text-muted-foreground' : 'text-foreground'}`}
                    />
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-border bg-muted/20 mb-6">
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
                  {allChecklistsDone && (
                    <div className="text-xs text-primary bg-primary/10 px-2.5 py-1 rounded-md inline-block">
                      All checklists are done ✓
                    </div>
                  )}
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
                                          <div className="flex-1 flex items-center gap-2 min-w-0">
                                            <span className="text-sm text-muted-foreground shrink-0">({list.items.length})</span>
                                            {editingDraftChecklistId === list.id ? (
                                              <input
                                                autoFocus
                                                className="text-xs text-foreground bg-muted/40 border border-primary/30 rounded px-1.5 py-0.5 min-w-0"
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
                                          </div>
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
                                                        <div ref={provided.innerRef} {...provided.draggableProps} className="detail-item-row px-2 py-1.5 flex items-center gap-2.5 text-sm group min-w-0">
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
                                    <div ref={provided.innerRef} {...provided.draggableProps} className="detail-item-row px-2 py-1.5 flex items-center gap-2.5 text-sm group min-w-0">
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

            <div className="flex gap-3 mt-6">
              <button
                onClick={handleBackToCompletion}
                className="flex-1 py-2.5 px-4 text-sm font-medium border rounded-xl text-muted-foreground border-border hover:bg-muted transition-all"
              >
                Back
              </button>
              <button
                onClick={handleFinalComplete}
                className="flex-1 py-2.5 px-4 text-sm font-medium bg-primary text-primary-foreground rounded-xl hover:opacity-90 transition-all"
              >
                Complete
              </button>
            </div>
          </div>
        </div>
      )}

      <div
        className="relative z-10 w-[96vw] sm:w-full sm:max-w-6xl h-[92vh] flex overflow-hidden rounded-3xl shadow-2xl bg-card/95 supports-[backdrop-filter]:bg-card/90 backdrop-blur-xl border border-border/60 animate-in fade-in-0 zoom-in-95 duration-300"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex-1 min-w-0 flex flex-col">
        <div className="relative flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 border-b border-border/60">
          <div className="flex items-center gap-3 min-w-0">
            <div className={`relative w-10 h-10 rounded-2xl bg-gradient-to-br from-primary/25 to-primary/5 flex items-center justify-center flex-shrink-0 ring-1 ring-primary/20 ${isRunning ? 'shadow-[0_0_24px_-4px_hsl(var(--primary)/0.6)]' : ''} transition-shadow duration-500`}>
              <Brain className="w-5 h-5 text-primary" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <h2 className="text-sm font-bold text-foreground truncate">Deep Focus</h2>
                <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide flex-shrink-0 ${isRunning ? 'bg-primary/15 text-primary' : timeLeft < totalSecs && timeLeft > 0 ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400' : 'bg-muted text-muted-foreground'}`}>
                  <span className={`w-1.5 h-1.5 rounded-full ${isRunning ? 'bg-primary animate-pulse' : timeLeft < totalSecs && timeLeft > 0 ? 'bg-amber-500' : 'bg-muted-foreground/60'}`} />
                  {isRunning ? 'In session' : timeLeft < totalSecs && timeLeft > 0 ? 'Paused' : 'Ready'}
                </span>
              </div>
              <p className="text-xs text-muted-foreground truncate">
                {selectedTask ? selectedTask.title : 'Select a task to focus on'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1 flex-shrink-0">
            <button
              type="button"
              onClick={() => setProgressCollapsed(prev => !prev)}
              title={progressCollapsed ? "Show today's progress" : "Hide today's progress"}
              aria-label={progressCollapsed ? "Show today's progress" : "Hide today's progress"}
              aria-expanded={!progressCollapsed}
              className="inline-flex p-2 text-muted-foreground hover:text-foreground hover:bg-muted rounded-full transition-all"
            >
              {progressCollapsed ? <PanelRightOpen className="w-4 h-4" /> : <PanelRightClose className="w-4 h-4" />}
            </button>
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
              <div className={`relative w-60 h-60 sm:w-72 sm:h-72 lg:w-80 lg:h-80 max-w-[78vw] max-h-[78vw] mb-8 rounded-full transition-shadow duration-1000 ${isRunning ? 'shadow-[0_0_90px_-30px_hsl(var(--primary)/0.4)]' : ''}`}>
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
                <div className="text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground mb-1">{isRunning ? 'Focusing' : timeLeft < totalSecs && timeLeft > 0 ? 'Paused' : 'Ready'}</div>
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
                                    <div ref={provided.innerRef} {...provided.draggableProps} className="detail-item-row px-2 py-1.5 flex items-center gap-2.5 text-sm group min-w-0">
                                      <div {...provided.dragHandleProps} className="cursor-grab active:cursor-grabbing p-0.5 text-muted-foreground/30 hover:text-muted-foreground transition-colors flex-shrink-0">
                                        <GripVertical className="w-4 h-4" />
                                      </div>
                                      <CircleToggle
                                        completed={subtask.completed}
                                        onClick={() => updateSubtask(subtask.id, { completed: !subtask.completed })}
                                        size="md"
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
                                                          <div ref={provided.innerRef} {...provided.draggableProps} className="detail-item-row px-2 py-1.5 flex items-center gap-2.5 text-sm group min-w-0">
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
                                      <div ref={provided.innerRef} {...provided.draggableProps} className="detail-item-row px-2 py-1.5 flex items-center gap-2.5 text-sm group min-w-0">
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

          {/* Phone: compact summary (the side panel is desktop-only). */}
          <div className={`md:hidden grid-cols-3 gap-2 ${progressCollapsed ? 'hidden' : 'grid'}`}>
            {[
              { label: 'Focus min', value: focusMinutesToday },
              { label: 'Sessions', value: todayStats.sessionsCompleted ?? todayStats.sessions },
              typeof xpSummary?.todayXp === 'number'
                ? { label: 'XP today', value: xpSummary.todayXp }
                : { label: 'Done today', value: tasksDoneToday.length },
            ].map(stat => (
              <div key={stat.label} className="rounded-xl border border-border/70 bg-muted/20 px-3 py-2 min-w-0">
                <div className="text-lg font-bold text-foreground tabular-nums truncate">{stat.value}</div>
                <div className="text-[10px] uppercase tracking-wide text-muted-foreground truncate">{stat.label}</div>
              </div>
            ))}
          </div>
        </div>
        </div>
        </div>

        {/* Side view: today's progress. Collapsible; state persists with the other Deep Focus sections. */}
        <aside
          aria-label="Today's progress"
          className={`hidden md:flex flex-col flex-shrink-0 border-l border-border/70 bg-muted/20 overflow-hidden transition-[width] duration-300 ease-out ${progressCollapsed ? 'w-0 border-l-0' : 'w-80'}`}
        >
          <div className="w-80 h-full flex flex-col min-h-0">
            <div className="flex items-center justify-between gap-2 px-5 py-4 border-b border-border/70">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-foreground truncate">Today's Progress</h3>
                <p className="text-[11px] text-muted-foreground truncate">{new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}</p>
              </div>
              <button
                type="button"
                onClick={() => setProgressCollapsed(true)}
                aria-label="Hide today's progress"
                className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors flex-shrink-0"
              >
                <PanelRightClose className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-5">
              {/* Mascot slot (renders only if the XP feature ships a Mascot component) */}
              {Mascot && (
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
                      <span className="text-[10px] font-semibold uppercase tracking-wide truncate">{stat.label}</span>
                    </div>
                    <div className="text-xl font-bold text-foreground tabular-nums mt-0.5 truncate">{stat.value}</div>
                  </div>
                ))}
              </div>

              {/* Last 7 days */}
              {Array.isArray(todayStats.last7) && todayStats.last7.length > 0 && (
                <div className="rounded-xl border border-border/70 bg-card p-3">
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mb-2 truncate">Focus minutes · last 7 days</div>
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
                      <span className="text-[10px] font-semibold uppercase tracking-wide truncate">Current task</span>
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
                <div className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground truncate">Completed today</div>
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
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground truncate">Still due today</div>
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
