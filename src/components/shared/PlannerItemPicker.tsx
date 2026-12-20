import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CheckSquare, StickyNote, Search, Link2 } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

export interface PickableItem { type: 'task' | 'note'; id: string; title: string; column?: string; done?: boolean }

/**
 * "Attach a task/note" button with a searchable list of the user's tasks and
 * notes. Picking one calls onPick (the chat shows it as a reference chip).
 */
export const PlannerItemPicker: React.FC<{
  tasks: PickableItem[];
  notes: PickableItem[];
  onPick: (item: PickableItem) => void;
  disabled?: boolean;
  className?: string;
}> = ({ tasks, notes, onPick, disabled, className = '' }) => {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'task' | 'note'>('task');
  const [q, setQ] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (open) { setQ(''); window.setTimeout(() => inputRef.current?.focus(), 0); } }, [open]);

  const list = useMemo(() => {
    const src = tab === 'task' ? tasks : notes;
    const needle = q.trim().toLowerCase();
    return src
      .filter(i => i.title && (!needle || i.title.toLowerCase().includes(needle)))
      .sort((a, b) => Number(!!a.done) - Number(!!b.done))
      .slice(0, 60);
  }, [tab, tasks, notes, q]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          className={'inline-flex items-center gap-1.5 px-2.5 py-2.5 rounded-lg border border-border/60 bg-muted text-muted-foreground hover:text-foreground hover:bg-muted/80 transition-colors shrink-0 text-xs font-medium disabled:opacity-40 ' + className}
          title="Attach a task or note"
          aria-label="Attach a task or note"
        >
          <Link2 className="w-4 h-4" />
          <span className="hidden sm:inline">Task/note</span>
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        side="top"
        collisionPadding={12}
        className="flex w-80 max-w-[calc(100vw-1.5rem)] max-h-[var(--radix-popover-content-available-height)] flex-col rounded-xl p-0 overflow-hidden"
      >
        <div className="flex border-b border-border">
          {(['task', 'note'] as const).map(t => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={'flex-1 min-h-11 py-2 text-xs font-semibold inline-flex items-center justify-center gap-1.5 border-b-2 -mb-px transition-colors ' + (tab === t ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground')}
            >
              {t === 'task' ? <CheckSquare className="w-3.5 h-3.5" /> : <StickyNote className="w-3.5 h-3.5" />}
              {t === 'task' ? `Tasks (${tasks.length})` : `Notes (${notes.length})`}
            </button>
          ))}
        </div>
        <div className="p-2 border-b border-border">
          <div className="flex items-center gap-2 rounded-md bg-muted/50 px-2.5 py-1.5">
            <Search className="w-3.5 h-3.5 text-muted-foreground" />
            <input
              ref={inputRef}
              value={q}
              onChange={e => setQ(e.target.value)}
              placeholder={tab === 'task' ? 'Search tasks' : 'Search notes'}
              className="flex-1 min-w-0 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
              aria-label={tab === 'task' ? 'Search tasks' : 'Search notes'}
            />
          </div>
        </div>
        <div className="max-h-72 min-h-0 overflow-y-auto overscroll-contain divide-y divide-border/60">
          {list.length === 0 ? (
            <p className="px-3 py-6 text-center text-xs text-muted-foreground">{q ? 'Nothing matches that search.' : tab === 'task' ? 'No tasks yet.' : 'No notes yet.'}</p>
          ) : list.map(item => (
            <button
              key={item.type + ':' + item.id}
              type="button"
              onClick={() => { onPick(item); setOpen(false); }}
              className="w-full min-h-11 text-left flex items-center gap-2 px-3 py-2 hover:bg-muted/60 transition-colors"
            >
              {item.type === 'task' ? <CheckSquare className="w-3.5 h-3.5 text-primary flex-shrink-0" /> : <StickyNote className="w-3.5 h-3.5 text-amber-500 flex-shrink-0" />}
              <span className={'flex-1 min-w-0 truncate text-sm ' + (item.done ? 'text-muted-foreground line-through' : 'text-foreground')}>{item.title}</span>
              {item.column && <span className="text-[10px] text-muted-foreground flex-shrink-0 max-w-[80px] truncate">{item.column}</span>}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
};

export default PlannerItemPicker;
