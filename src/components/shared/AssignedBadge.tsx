import React, { useState } from 'react';
import { UserCheck, UserPlus, Users } from 'lucide-react';
import { Task, AssignedMemberRef } from '@/types/board';
import { useAuth } from '@/context/AuthContext';
import AssigneeModal from './AssigneeModal';

export function getTaskAssignees(task: Partial<Task>): AssignedMemberRef[] {
  const byId = new Map<number, AssignedMemberRef>();
  if (Array.isArray(task.assignedToUsers)) {
    for (const u of task.assignedToUsers) {
      if (u && typeof u.id === 'number' && u.name) {
        byId.set(u.id, { id: u.id, name: u.name });
      }
    }
  }
  if (Array.isArray(task.assignedToUserIds)) {
    for (const uid of task.assignedToUserIds) {
      if (typeof uid === 'number' && !byId.has(uid)) {
        const name = uid === task.assignedToUserId && task.assignedToUserName
          ? task.assignedToUserName
          : `User #${uid}`;
        byId.set(uid, { id: uid, name });
      }
    }
  }
  if (typeof task.assignedToUserId === 'number' && !byId.has(task.assignedToUserId)) {
    byId.set(task.assignedToUserId, {
      id: task.assignedToUserId,
      name: task.assignedToUserName || `User #${task.assignedToUserId}`,
    });
  }
  return Array.from(byId.values());
}

/**
 * Computes assignment patch removing `memberId` from a task or note, or null if
 * the item was not assigned to that member. Used when someone leaves or is removed.
 */
export function stripMemberFromTask(
  item: Pick<Task, 'assignedToUserId' | 'assignedToUserName' | 'assignedToUserIds' | 'assignedToUsers'>,
  memberId: number,
): Partial<Task> | null {
  const current = getTaskAssignees(item);
  const hadLegacyId = item.assignedToUserId === memberId;
  const hadInIds = Array.isArray(item.assignedToUserIds) && item.assignedToUserIds.includes(memberId);
  const hadInUsers = current.some(u => u.id === memberId);
  if (!hadLegacyId && !hadInIds && !hadInUsers) return null;

  const nextUsers = current.filter(u => u.id !== memberId);
  const nextIds = Array.isArray(item.assignedToUserIds)
    ? item.assignedToUserIds.filter(id => id !== memberId)
    : nextUsers.map(u => u.id);
  const primary = nextUsers[0] ?? null;
  return {
    assignedToUsers: nextUsers,
    assignedToUserIds: nextIds,
    assignedToUserId: primary ? primary.id : null,
    assignedToUserName: primary ? primary.name : null,
  };
}

interface AssignedBadgeProps {
  task: Partial<Task>;
  currentUserId?: number | null;
  compact?: boolean;
  /** When supplied on project items, clicking opens the tag-style project member popup. */
  onUpdateTask?: (updates: Partial<Task>) => void;
  /** Explicit projectId override (used when task/note row lives inside a known project context). */
  projectId?: number | null;
  canEdit?: boolean;
  /** Render compact assign trigger even on non-project items (shows project-required hint). */
  showEmptyWithoutProject?: boolean;
}

/**
 * Displays the interactive assignee pill/trigger next to row expand chevrons across
 * Task & Note views. Only project members can be assigned.
 */
export const AssignedBadge: React.FC<AssignedBadgeProps> = ({
  task,
  currentUserId,
  compact = true,
  onUpdateTask,
  projectId,
  canEdit = true,
  showEmptyWithoutProject = false,
}) => {
  const { user } = useAuth();
  const [modalOpen, setModalOpen] = useState(false);
  const effectiveUserId = currentUserId !== undefined ? currentUserId : user?.id;
  const resolvedProjectId = projectId !== undefined ? projectId : task.projectId;
  const assignees = getTaskAssignees(task);
  const isInteractive = Boolean(onUpdateTask && canEdit);

  if (assignees.length === 0) {
    if (!isInteractive || (resolvedProjectId == null && !showEmptyWithoutProject)) {
      return null;
    }
    return (
      <>
        <button
          type="button"
          onClick={e => {
            e.stopPropagation();
            setModalOpen(true);
          }}
          title={resolvedProjectId != null ? 'Assign member' : 'Assign to a project first to assign members'}
          aria-label="Assign member"
          className="inline-flex items-center gap-1 rounded-full border border-dashed border-border/70 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground hover:text-foreground hover:border-border hover:bg-muted/60 flex-shrink-0 transition-colors"
        >
          <UserPlus className="w-3 h-3" />
          <span className="hidden sm:inline">Assign</span>
        </button>
        <AssigneeModal
          open={modalOpen}
          onClose={() => setModalOpen(false)}
          item={{
            id: String(task.id ?? ''),
            title: String(task.title ?? ''),
            projectId: resolvedProjectId,
            projectName: task.projectName,
            assignedToUserId: task.assignedToUserId,
            assignedToUserName: task.assignedToUserName,
            assignedToUserIds: task.assignedToUserIds,
            assignedToUsers: task.assignedToUsers,
          }}
          projectId={resolvedProjectId}
          onUpdateAssignees={updates => onUpdateTask?.(updates)}
        />
      </>
    );
  }

  const isMine = effectiveUserId != null && assignees.some(a => a.id === effectiveUserId);
  const labelText = assignees
    .map(a => (effectiveUserId != null && a.id === effectiveUserId ? `${a.name} (You)` : a.name))
    .join(', ');

  const initials = assignees.slice(0, 2).map(a => a.name.trim().slice(0, 1).toUpperCase()).join('');
  const badgeCls = `inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-bold flex-shrink-0 transition-all ${
    isMine
      ? 'bg-primary/15 border-primary/40 text-primary shadow-xs ring-1 ring-primary/20'
      : 'bg-indigo-500/10 border-indigo-500/30 text-indigo-600 dark:text-indigo-400'
  } ${isInteractive ? 'cursor-pointer hover:brightness-95' : ''}`;

  const inner = (
    <>
      {isMine ? <UserCheck className="w-3 h-3" /> : <Users className="w-3 h-3" />}
      {!compact || assignees.length === 1 ? (
        <span className="max-w-[64px] truncate">
          {isMine && assignees.length === 1
            ? 'You'
            : assignees.length === 1
              ? assignees[0].name.split(' ')[0]
              : `${initials} +${assignees.length - 1}`}
        </span>
      ) : (
        <span>{assignees.length}</span>
      )}
    </>
  );

  if (!isInteractive) {
    return (
      <span
        title={`Assigned to: ${labelText}`}
        aria-label={`Assigned to ${labelText}`}
        onClick={e => e.stopPropagation()}
        className={badgeCls}
      >
        {inner}
      </span>
    );
  }

  return (
    <>
      <button
        type="button"
        title={`Assigned to: ${labelText} (click to edit)`}
        aria-label={`Assigned to ${labelText}`}
        onClick={e => {
          e.stopPropagation();
          setModalOpen(true);
        }}
        className={badgeCls}
      >
        {inner}
      </button>
      <AssigneeModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        item={{
          id: String(task.id ?? ''),
          title: String(task.title ?? ''),
          projectId: resolvedProjectId,
          projectName: task.projectName,
          assignedToUserId: task.assignedToUserId,
          assignedToUserName: task.assignedToUserName,
          assignedToUserIds: task.assignedToUserIds,
          assignedToUsers: task.assignedToUsers,
        }}
        projectId={resolvedProjectId}
        onUpdateAssignees={updates => onUpdateTask?.(updates)}
      />
    </>
  );
};
