import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Loader2, Search, UserCheck, UserPlus, X } from 'lucide-react';
import { Task } from '@/types/board';
import { useAuth } from '@/context/AuthContext';
import { fetchProjectMembersCached, invalidateProjectsCache, readCachedProjects } from '@/lib/projectsCache';
import { Skeleton } from '@/components/ui/skeleton';
import { getTaskAssignees } from './AssignedBadge';

export interface ProjectMemberOption {
  id: number;
  name: string;
  email?: string;
  role?: string;
}

export interface AssigneeModalProps {
  open: boolean;
  onClose: () => void;
  item: Pick<Task, 'id' | 'title' | 'projectId' | 'projectName' | 'assignedToUserId' | 'assignedToUserName' | 'assignedToUserIds' | 'assignedToUsers'>;
  projectId?: number | null;
  onUpdateAssignees: (updates: Partial<Task>) => void;
}

/**
 * Tag-editor-style popup for managing project member assignments on a task or note.
 * Enforces that only members belonging to the item's project can be assigned,
 * and allows inviting a teammate directly into the project like creating a new tag.
 */
const AssigneeModal: React.FC<AssigneeModalProps> = ({
  open,
  onClose,
  item,
  projectId: overrideProjectId,
  onUpdateAssignees,
}) => {
  const { user } = useAuth();
  const resolvedProjectId = overrideProjectId !== undefined ? overrideProjectId : item.projectId;
  const [members, setMembers] = useState<ProjectMemberOption[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [query, setQuery] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviting, setInviting] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'error' | 'info'; text: string } | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setFeedback(null);
    setQuery('');
    if (resolvedProjectId == null) {
      setMembers([]);
      return;
    }
    let cancelled = false;
    const cachedProj = readCachedProjects(user?.id).find(p => Number(p.id) === Number(resolvedProjectId));
    const initialMembers = Array.isArray(cachedProj?.members) ? cachedProj.members : [];
    if (initialMembers.length > 0) {
      setMembers(initialMembers);
    }
    setLoadingMembers(initialMembers.length === 0);
    fetchProjectMembersCached(resolvedProjectId, user?.id, initialMembers.length === 0)
      .then(list => {
        if (!cancelled) setMembers(list);
      })
      .finally(() => {
        if (!cancelled) setLoadingMembers(false);
      });
    return () => { cancelled = true; };
  }, [open, resolvedProjectId, user?.id]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const currentAssignees = useMemo(() => getTaskAssignees(item), [item]);
  const assignedIds = useMemo(() => new Set(currentAssignees.map(a => a.id)), [currentAssignees]);

  const filteredMembers = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return members;
    return members.filter(m =>
      m.name.toLowerCase().includes(q) || (m.email && m.email.toLowerCase().includes(q)),
    );
  }, [members, query]);

  if (!open) return null;

  const commitAssignees = (nextList: Array<{ id: number; name: string }>) => {
    const validIds = new Set(members.map(m => m.id));
    const cleaned = members.length > 0 ? nextList.filter(u => validIds.has(u.id)) : nextList;
    const primary = cleaned[0] ?? null;
    onUpdateAssignees({
      assignedToUsers: cleaned,
      assignedToUserIds: cleaned.map(u => u.id),
      assignedToUserId: primary ? primary.id : null,
      assignedToUserName: primary ? primary.name : null,
    });
  };

  const toggleMember = (member: ProjectMemberOption) => {
    if (resolvedProjectId == null) return;
    const isAssigned = assignedIds.has(member.id);
    const nextList = isAssigned
      ? currentAssignees.filter(a => a.id !== member.id)
      : [...currentAssignees, { id: member.id, name: member.name }];
    commitAssignees(nextList);
  };

  const handleInviteMember = async (e: React.FormEvent) => {
    e.preventDefault();
    const email = inviteEmail.trim();
    if (!email || resolvedProjectId == null || inviting) return;
    setInviting(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/projects/${resolvedProjectId}/invite`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({ kind: 'error', text: data.message || data.error || 'Could not invite member.' });
        return;
      }
      setInviteEmail('');
      invalidateProjectsCache(user?.id);
      const refreshed = await fetchProjectMembersCached(resolvedProjectId, user?.id, true);
      setMembers(refreshed);
      const matched = refreshed.find(m => m.email?.toLowerCase() === email.toLowerCase());
      if (matched && !assignedIds.has(matched.id)) {
        commitAssignees([...currentAssignees, { id: matched.id, name: matched.name }]);
      }
      setFeedback({ kind: 'info', text: data.message || 'Invitation sent to project member.' });
    } catch {
      setFeedback({ kind: 'error', text: 'Failed to invite member.' });
    } finally {
      setInviting(false);
    }
  };

  const content = (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center p-4"
      onClick={e => { e.stopPropagation(); onClose(); }}
    >
      <div className="fixed inset-0 bg-black/50 backdrop-blur-sm" />
      <div
        ref={panelRef}
        role="dialog"
        aria-label="Assigned to"
        className="relative z-10 w-full max-w-sm rounded-2xl border border-border bg-card shadow-2xl overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 px-4 py-3.5 border-b border-border">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-foreground flex items-center gap-1.5">
              <UserCheck className="w-4 h-4 text-primary shrink-0" />
              <span>Assigned to</span>
            </h3>
            <p className="text-[11px] text-muted-foreground truncate mt-0.5">{item.title || 'Item'}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close assignee popup"
            className="p-1.5 rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          {resolvedProjectId == null ? (
            <div className="rounded-xl border border-dashed border-border bg-muted/30 p-4 text-center space-y-1">
              <p className="text-xs font-medium text-foreground">Project required</p>
              <p className="text-[11px] text-muted-foreground">
                Only project members can be assigned. Assign this item to a project first.
              </p>
            </div>
          ) : (
            <>
              {members.length > 4 && (
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={query}
                    onChange={e => setQuery(e.target.value)}
                    placeholder="Filter project members..."
                    className="w-full rounded-xl border border-border bg-muted/40 pl-8 pr-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-primary/20"
                  />
                </div>
              )}

              <div className="max-h-56 overflow-y-auto space-y-1">
                {loadingMembers && members.length === 0 ? (
                  <div className="space-y-1.5 py-1" aria-label="Loading project members">
                    {[1, 2, 3].map(n => (
                      <div key={n} className="flex items-center gap-2 px-3 py-2 rounded-xl border border-transparent bg-muted/20">
                        <Skeleton className="w-6 h-6 rounded-full shrink-0" />
                        <div className="flex-1 space-y-1">
                          <Skeleton className="h-3 w-24" />
                          <Skeleton className="h-2.5 w-32" />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : filteredMembers.length === 0 ? (
                  <p className="text-xs text-muted-foreground text-center py-4">
                    {members.length === 0 ? 'No members in this project yet.' : 'No matching project members.'}
                  </p>
                ) : (
                  filteredMembers.map(member => {
                    const selected = assignedIds.has(member.id);
                    const isSelf = user?.id != null && Number(user.id) === Number(member.id);
                    return (
                      <button
                        key={member.id}
                        type="button"
                        onClick={() => toggleMember(member)}
                        className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-left transition-colors ${
                          selected
                            ? 'bg-primary/10 border-primary/40 text-foreground'
                            : 'bg-muted/20 border-transparent hover:bg-muted/50 text-foreground'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <span className="w-6 h-6 rounded-full bg-foreground/90 text-background text-[10px] font-bold flex items-center justify-center shrink-0">
                            {member.name.slice(0, 1).toUpperCase()}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-medium truncate">
                              {member.name}{isSelf ? ' (You)' : ''}
                            </p>
                            {member.email && (
                              <p className="text-[10px] text-muted-foreground truncate">{member.email}</p>
                            )}
                          </div>
                        </div>
                        <span className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 ${
                          selected ? 'bg-primary text-primary-foreground' : 'border border-border'
                        }`}>
                          {selected && <Check className="w-3 h-3" />}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>

              {currentAssignees.length > 0 && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => commitAssignees([])}
                    className="text-[11px] font-semibold text-muted-foreground hover:text-destructive transition-colors"
                  >
                    Clear assigned
                  </button>
                </div>
              )}

              <form onSubmit={handleInviteMember} className="pt-2 border-t border-border space-y-1.5">
                <label className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground block">
                  Add project member
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="email"
                    value={inviteEmail}
                    onChange={e => { setInviteEmail(e.target.value); setFeedback(null); }}
                    placeholder="Member email..."
                    className="flex-1 min-w-0 rounded-xl border border-border bg-muted/40 px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-primary/20"
                  />
                  <button
                    type="submit"
                    disabled={!inviteEmail.trim() || inviting}
                    className="inline-flex items-center gap-1 rounded-xl bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50 shrink-0"
                  >
                    {inviting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UserPlus className="w-3.5 h-3.5" />}
                    <span>Add</span>
                  </button>
                </div>
                {feedback && (
                  <p className={`text-[11px] ${feedback.kind === 'error' ? 'text-destructive' : 'text-emerald-600 dark:text-emerald-400'}`}>
                    {feedback.text}
                  </p>
                )}
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
};

export default AssigneeModal;
