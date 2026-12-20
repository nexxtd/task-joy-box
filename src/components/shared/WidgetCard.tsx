import type { ComponentType, CSSProperties, PointerEventHandler, ReactNode } from 'react';
import { GripVertical, Pencil, X } from 'lucide-react';
import { useLanguage } from '@/context/LanguageContext';
import type { WidgetDensity } from '@/lib/widgetGeometry';
import './WidgetCard.css';

type WidgetCardProps = {
  title: string;
  icon: ComponentType<{ className?: string }>;
  accent: string;
  density: WidgetDensity;
  placement?: CSSProperties;
  moving: boolean;
  displaced: boolean;
  dragging: boolean;
  suppressMotion: boolean;
  onMove: PointerEventHandler<HTMLButtonElement>;
  onResize: PointerEventHandler<HTMLDivElement>;
  onEditTags?: () => void;
  onRemove: () => void;
  children: ReactNode;
};

/** The same widget stays mounted as its pane switches between grid and stack. */
export function WidgetCard({
  title, icon: Icon, accent, density, placement, moving, displaced, dragging, suppressMotion,
  onMove, onResize, onEditTags, onRemove, children,
}: WidgetCardProps) {
  const { t } = useLanguage();
  return (
    <section
      aria-label={title}
      data-density={density}
      data-moving={moving || undefined}
      data-dragging={dragging || undefined}
      className={`widget-card flex flex-col min-w-0 rounded-2xl border border-border bg-card overflow-hidden ${displaced ? 'animate-widget-flash' : ''}`}
      style={{ ...placement, '--widget-accent': `var(--${accent})`, transition: suppressMotion || moving ? 'none' : undefined } as CSSProperties}
    >
      <div className="widget-bar flex items-center gap-2.5 select-none shrink-0 border-b border-border">
        <span className="widget-symbol inline-grid shrink-0 place-items-center rounded-lg">
          <Icon className="size-4" />
        </span>
        <h3 className="min-w-0 flex-1 truncate text-sm font-semibold tracking-tight text-foreground" title={title}>{title}</h3>
        <div className="widget-controls flex items-center shrink-0">
          {onEditTags && (
            <button type="button" onClick={onEditTags} title={t('Edit tags')} aria-label={t('Edit tags')}>
              <Pencil className="size-4" />
            </button>
          )}
          {placement && (
            <button
              type="button"
              onPointerDown={onMove}
              className="cursor-grab active:cursor-grabbing touch-none"
              title={t('Move')}
              aria-label={`${t('Move')} ${title}`}
            >
              <GripVertical className="size-4" />
            </button>
          )}
          <button type="button" onClick={onRemove} className="widget-remove" title={t('Remove')} aria-label={`${t('Remove')} ${title}`}>
            <X className="size-4" />
          </button>
        </div>
      </div>
      <div className="widget-body min-w-0 min-h-0 flex-1">
        {children}
      </div>
      {placement && (
        <div
          onPointerDown={onResize}
          className="widget-resize absolute bottom-0 right-0 size-6 cursor-se-resize touch-none"
          title={t('Resize')}
        />
      )}
    </section>
  );
}
