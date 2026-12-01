import React from 'react';
import { CheckCircle2, Circle } from 'lucide-react';
import { requestXpRefresh } from './useXp';
import { cheer } from './mascotCheer';

interface Props {
  note: { id: string; finished?: boolean; completed?: boolean; status?: string } & Record<string, unknown>;
  onUpdate: (patch: Record<string, unknown>) => void;
  className?: string;
}

/**
 * "Mark as finished" for a note. Sets note.finished (the note stays where it
 * is; it isn't moved to Completed or auto-deleted). The server awards note XP
 * once per note when the saved snapshot flips to finished, and takes it back
 * when it is un-finished.
 */
export const NoteFinishButton: React.FC<Props> = ({ note, onUpdate, className = '' }) => {
  const finished = note.finished === true || note.completed === true || note.status === 'completed';
  const toggle = () => {
    if (finished) {
      onUpdate({ finished: false, finishedAt: undefined, ...(note.completed || note.status === 'completed' ? { completed: false, completedAt: undefined, status: 'to_do' } : {}) });
    } else {
      onUpdate({ finished: true, finishedAt: new Date().toISOString() });
      // The mascot celebrates right away; the XP joins its bubble once the save lands.
      cheer('note', { title: typeof note.title === 'string' ? note.title : undefined });
    }
    requestXpRefresh(2500);
  };
  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={finished}
      title={finished ? 'Mark as not finished' : 'Mark as finished'}
      className={'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors ' +
        (finished ? 'border-green-500/40 bg-green-500/10 text-green-700 dark:text-green-400 hover:bg-green-500/15' : 'border-border bg-muted/40 hover:bg-muted text-foreground') + ' ' + className}
    >
      {finished ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Circle className="w-3.5 h-3.5 text-primary" />}
      <span className="hidden sm:inline">{finished ? 'Finished' : 'Mark as finished'}</span>
    </button>
  );
};

export default NoteFinishButton;
