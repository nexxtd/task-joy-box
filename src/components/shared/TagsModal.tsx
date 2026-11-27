import React, { useState, useRef, useEffect, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { X, Trash2, Loader2 } from 'lucide-react';
import { LabelColor, LABEL_COLORS } from '@/types/board';
import { useAuth } from '@/context/AuthContext';
import { PLAN_LIMITS, normalizePlanTier, getLimitButtonProps } from '@/lib/planLimits';

export interface TagOption {
  id: string;
  name: string;
  color: LabelColor;
}

export interface TagsModalProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  tags: TagOption[];
  selectedIds?: string[];
  onToggle?: (tagId: string) => void;
  onCreate?: (name: string, color: LabelColor) => void | Promise<void>;
  onDelete?: (tagId: string) => void;
  onRename?: (tagId: string, newName: string) => void;
  onColorChange?: (tagId: string, color: LabelColor) => void | Promise<void>;
  emptyText?: string;
  showCreate?: boolean;
}

const TAG_COLOR_OPTIONS: LabelColor[] = ['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink'];
const randomTagColor = (): LabelColor =>
  TAG_COLOR_OPTIONS[Math.floor(Math.random() * TAG_COLOR_OPTIONS.length)] || 'blue';
const normalizeTagName = (value: string) => value.trim().replace(/\s+/g, ' ');

const TagsModal: React.FC<TagsModalProps> = ({
  open,
  onClose,
  title = 'Tags',
  tags,
  selectedIds = [],
  onToggle,
  onCreate,
  onDelete,
  onRename,
  onColorChange,
  emptyText = 'No tags yet. Create one below.',
  showCreate = true,
}) => {
  const [newName, setNewName] = useState('');
  const [newColor, setNewColor] = useState<LabelColor>(randomTagColor());
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renamingValue, setRenamingValue] = useState('');
  const [colorPickerId, setColorPickerId] = useState<string | null>(null);
  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);
  const [pickerRect, setPickerRect] = useState<DOMRect | null>(null);
  const pickerRef = useRef<HTMLDivElement | null>(null);
  const [creatingCount, setCreatingCount] = useState(0);
  const [createError, setCreateError] = useState('');
  // Tags created in this session are listed immediately (before the request
  // resolves) so creating a tag never feels like it is waiting on the network.
  const [optimisticTags, setOptimisticTags] = useState<TagOption[]>([]);
  const accentColor = typeof window !== 'undefined' ? localStorage.getItem('accentColor') || '#000000' : '#000000';
  const modalRef = useRef<HTMLDivElement | null>(null);

  const { user } = useAuth();
  const navigate = useNavigate();
  const tier = normalizePlanTier(user?.subscriptionTier);
  const maxTags = PLAN_LIMITS.tags[tier];
  // Optimistic tags already present in `tags` must not be counted twice.
  // Only server-backed (shared) tags count toward the plan limit; legacy
  // per-item labels that aren't in the user's tag library don't use a slot.
  const usesSharedIds = tags.some(t => String(t.id).startsWith('shared-tag-'));
  const countedTags = usesSharedIds ? tags.filter(t => String(t.id).startsWith('shared-tag-')) : tags;
  const totalTagsCount = countedTags.length + optimisticTags.filter(
    t => !tags.some(tag => normalizeTagName(tag.name).toLowerCase() === normalizeTagName(t.name).toLowerCase()),
  ).length;
  const isTagLimitReached = totalTagsCount >= maxTags;

  const closeColorPicker = () => {
    setColorPickerId(null);
    setAnchorEl(null);
    setPickerRect(null);
  };

  useLayoutEffect(() => {
    if (!anchorEl) { setPickerRect(null); return; }
    const update = () => setPickerRect(anchorEl.getBoundingClientRect());
    update();
    window.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
    };
  }, [anchorEl]);

  useEffect(() => {
    if (!colorPickerId) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (pickerRef.current && pickerRef.current.contains(target)) return;
      if ((target as HTMLElement).closest?.('[data-color-trigger]')) return;
      closeColorPicker();
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [colorPickerId]);

  // Keep modal viewport-centered (portal) and auto-close when user moves the board / scrolls the page
  useEffect(() => {
    if (!open) return;
    const isInsideModal = (target: EventTarget | null) => {
      if (!target || !modalRef.current) return false;
      return modalRef.current.contains(target as Node);
    };
    const onScroll = (e: Event) => {
      // Ignore scrolls inside the modal content (tags list overflow)
      if (isInsideModal(e.target)) return;
      // Focusing the create/rename input (esp. with a mobile keyboard) scrolls
      // the page; that must not close the modal mid-typing.
      const active = document.activeElement;
      if (active && isInsideModal(active) && /^(INPUT|TEXTAREA)$/.test(active.tagName)) return;
      onClose();
    };
    const onWheel = (e: WheelEvent) => {
      if (isInsideModal(e.target)) return;
      // Any wheel outside modal (board zoom or page scroll) should dismiss it
      onClose();
    };
    const onPointerMove = (e: PointerEvent) => {
      if (isInsideModal(e.target)) return;
      // Pointer moving with button pressed = dragging / panning the board
      if (e.buttons === 1) onClose();
    };
    const onPointerDownOutside = (e: PointerEvent) => {
      // Panning on board starts with pointerdown on the canvas; dismiss immediately
      if (isInsideModal(e.target)) return;
      // If the down target is inside a transformed board canvas, treat as board move
      const el = e.target as HTMLElement | null;
      if (el?.closest?.('[data-no-pan="true"]')) return;
      // Delay check: if next move is a pan, the pointermove handler will close.
      // But also close on pointerdown outside if it's a scroll container
    };
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('wheel', onWheel, { passive: true } as any);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerdown', onPointerDownOutside, true);
    return () => {
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('wheel', onWheel as any);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerdown', onPointerDownOutside, true);
    };
  }, [open, onClose]);

  useEffect(() => {
    if (!open) {
      setOptimisticTags([]);
      setCreateError('');
    }
  }, [open]);

  if (!open) return null;

  const handleCreate = () => {
    const name = normalizeTagName(newName);
    const color = newColor;
    if (!name || !onCreate) return;
    setCreatingCount(c => c + 1);
    setCreateError('');
    // Clear the input straight away so the field is ready for the next tag.
    setNewName('');
    setNewColor(randomTagColor());
    const optimistic: TagOption = { id: `optimistic-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, name, color };
    const dropOptimistic = (err?: unknown) => {
      setOptimisticTags(prev => prev.filter(t => t.id !== optimistic.id));
      const reason = err instanceof Error && err.message && !/^Failed to/i.test(err.message) ? err.message : '';
      setCreateError(reason || 'That tag could not be created — please try again.');
    };
    const done = () => setCreatingCount(c => Math.max(0, c - 1));
    setOptimisticTags(prev => [...prev.filter(t => normalizeTagName(t.name).toLowerCase() !== name.toLowerCase()), optimistic]);
    // Safety net: never leave a placeholder behind if the caller's list never
    // catches up (e.g. the request failed but the error was swallowed).
    setTimeout(() => {
      setOptimisticTags(prev => prev.filter(t => t.id !== optimistic.id));
    }, 8000);
    try {
      Promise.resolve(onCreate(name, color))
        .catch(dropOptimistic)
        .finally(done);
    } catch (err) {
      dropOptimistic(err);
      done();
    }
  };

  // Show freshly created tags right away; they are dropped from this local list
  // as soon as the caller's list catches up (matched by name).
  const optimisticIds = new Set(
    optimisticTags
      .filter(t => !tags.some(tag => normalizeTagName(tag.name).toLowerCase() === normalizeTagName(t.name).toLowerCase()))
      .map(t => t.id),
  );
  const visibleTags: TagOption[] = [
    ...optimisticTags.filter(t => optimisticIds.has(t.id)),
    ...tags,
  ];

  const handleDelete = (tagId: string) => {
    if (!onDelete) return;
    onDelete(tagId);
    setPendingDelete(null);
  };

  const modalNode = (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4" onClick={onClose}>
      <div className="absolute inset-0 bg-background/80 backdrop-blur-sm" />
      <div
        ref={modalRef}
        className="relative flex max-h-[85vh] w-full max-w-lg flex-col rounded-2xl border border-border bg-card p-5 shadow-2xl"
        onClick={e => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-base font-semibold text-foreground">{title}</h3>
          <button onClick={onClose} className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted">
            <X className="h-4 w-4" />
          </button>
        </div>

        {pendingDelete && onDelete && (
          <div className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-2.5">
            <p className="text-xs font-medium text-foreground">Delete this tag everywhere? This cannot be undone.</p>
            <div className="flex shrink-0 items-center gap-2">
              <button
                onClick={() => setPendingDelete(null)}
                className="rounded-lg border border-border px-2.5 py-1 text-xs text-muted-foreground hover:text-foreground"
              >
                Cancel
              </button>
              <button
                onClick={() => handleDelete(pendingDelete)}
                className="rounded-lg bg-destructive px-2.5 py-1 text-xs font-semibold text-destructive-foreground"
              >
                Delete
              </button>
            </div>
          </div>
        )}

        <div className="mb-4 max-h-80 sm:max-h-[50vh] space-y-2 overflow-y-auto overscroll-contain pr-1">
          {visibleTags.length === 0 && (
            <p className="py-3 text-center text-xs text-muted-foreground">{emptyText}</p>
          )}
          {visibleTags.map(tag => {
            if (optimisticIds.has(tag.id)) {
              // Still saving — show it, but don't offer actions yet.
              return (
                <div
                  key={tag.id}
                  data-tag-row
                  className="flex items-center gap-2 rounded-xl border border-dashed border-primary/40 bg-primary/5 px-3 py-2"
                >
                  <span className={`h-4 w-4 flex-shrink-0 rounded-full border border-black/10 ${LABEL_COLORS[tag.color]}`} />
                  <span className="truncate text-sm text-foreground">{tag.name}</span>
                  {creatingCount > 0 && (
                    <span className="ml-auto flex items-center gap-1.5 text-[10px] font-medium text-muted-foreground">
                      <Loader2 className="h-3 w-3 animate-spin" /> Saving
                    </span>
                  )}
                </div>
              );
            }
            const active = selectedIds.includes(tag.id);
            const isRenaming = renamingId === tag.id;
            return (
              <div
                key={tag.id}
                data-tag-row
                className={`relative flex items-center gap-2 rounded-xl border px-3 py-2 ${
                  active ? 'border-primary/30 bg-primary/5' : 'border-border/60'
                }`}
              >
                {isRenaming ? (
                  <input
                    autoFocus
                    value={renamingValue}
                    onChange={e => setRenamingValue(e.target.value)}
                    onClick={e => e.stopPropagation()}
                    onBlur={() => {
                      const name = normalizeTagName(renamingValue);
                      if (name && onRename) onRename(tag.id, name);
                      setRenamingId(null);
                    }}
                    onKeyDown={e => {
                      e.stopPropagation();
                      if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                      else if (e.key === 'Escape') setRenamingId(null);
                    }}
                    className="flex-1 rounded-lg border border-primary bg-muted/40 px-2 py-1 text-sm outline-none"
                  />
                ) : (
                  <>
                    <button
                      data-color-trigger
                      onClick={e => {
                        e.stopPropagation();
                        if (!onColorChange) return;
                        if (colorPickerId === tag.id) {
                          closeColorPicker();
                        } else {
                          setColorPickerId(tag.id);
                          const row = (e.currentTarget.closest('[data-tag-row]') as HTMLElement) || e.currentTarget;
                          setAnchorEl(row);
                        }
                      }}
                      title="Change tag color"
                      className={`h-4 w-4 flex-shrink-0 rounded-full border border-black/10 transition-transform hover:scale-110 ${LABEL_COLORS[tag.color]}`}
                    />
                  </>
                )}
                {isRenaming ? null : (
                  <button
                    onClick={() => onToggle && onToggle(tag.id)}
                    disabled={!onToggle}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                  >
                    <span
                      onClick={onRename
                        ? e => {
                            e.stopPropagation();
                            setRenamingId(tag.id);
                            setRenamingValue(tag.name);
                          }
                        : undefined}
                      title={onRename ? 'Rename tag' : tag.name}
                      className="truncate text-sm text-foreground"
                    >
                      {tag.name}
                    </span>
                    {active && <span className="ml-auto text-[10px] font-semibold text-primary">Selected</span>}
                  </button>
                )}
                {onDelete && !isRenaming && (
                  <button
                    onClick={() => setPendingDelete(tag.id)}
                    className="rounded-md p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                    title="Delete tag"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {colorPickerId && onColorChange && pickerRect && (() => {
          const activeTag = tags.find(t => t.id === colorPickerId);
          if (!activeTag) return null;
          return createPortal(
            <div
              ref={pickerRef}
              className="fixed z-[100]"
              style={{ top: pickerRect.bottom + 6, left: pickerRect.left }}
              onClick={e => e.stopPropagation()}
            >
              <div className="flex items-center gap-1.5 rounded-xl border border-border bg-card p-2 shadow-xl">
                {TAG_COLOR_OPTIONS.map(color => (
                  <button
                    key={color}
                    title={color}
                    onClick={() => {
                      onColorChange(activeTag.id, color);
                      closeColorPicker();
                    }}
                    className={`h-4 w-4 rounded-full border transition-all ${LABEL_COLORS[color]} ${
                      activeTag.color === color ? 'scale-110 border-foreground/60' : 'border-transparent hover:scale-105'
                    }`}
                  />
                ))}
              </div>
            </div>,
            document.body
          );
        })()}

        {showCreate && onCreate && (
          <div className="border-t border-border pt-4">
            {createError && (
              <p className="mb-2 rounded-lg bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive">{createError}</p>
            )}
            <div className="mb-2 flex gap-2">
              <input
                value={newName}
                onChange={e => setNewName(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') handleCreate(); }}
                placeholder="Create tag"
                className="min-w-0 flex-1 rounded-xl border border-border bg-muted/40 px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-primary/20"
              />
              <div className="flex shrink-0 items-center gap-1 rounded-xl border border-border bg-muted/40 px-2 py-1.5">
                {TAG_COLOR_OPTIONS.map(color => (
                  <button
                    key={color}
                    title={color}
                    onClick={() => setNewColor(color)}
                    className={`h-4 w-4 rounded-full border transition-all ${LABEL_COLORS[color]} ${
                      newColor === color ? 'scale-110 border-foreground/60' : 'border-transparent hover:scale-105'
                    }`}
                  />
                ))}
              </div>
            </div>
            <div className="flex gap-2">
              <button
                onClick={isTagLimitReached ? (tier === 'pro' ? undefined : () => navigate('/pricing')) : handleCreate}
                disabled={isTagLimitReached ? tier === 'pro' : (!newName.trim() || creatingCount > 0)}
                style={isTagLimitReached ? undefined : { backgroundColor: accentColor }}
                title={isTagLimitReached ? (tier === 'pro' ? `Tag limit reached (${maxTags} max on Pro)` : `Tag limit reached (${maxTags} max). Click to upgrade.`) : undefined}
                className={`flex-1 rounded-xl px-3 py-2 text-sm font-semibold transition-all ${
                  isTagLimitReached
                    ? tier === 'pro'
                      ? 'bg-muted text-muted-foreground cursor-not-allowed border border-border opacity-70'
                      : 'bg-amber-600 hover:bg-amber-700 text-white cursor-pointer shadow-xs'
                    : 'text-white hover:opacity-90 disabled:opacity-50'
                }`}
              >
                {isTagLimitReached ? 'Limit reached' : creatingCount > 0 ? 'Adding...' : 'Add tag'}
              </button>
              <button
                onClick={onClose}
                className="rounded-xl border border-border px-3 py-2 text-sm text-muted-foreground"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
};

export default TagsModal;