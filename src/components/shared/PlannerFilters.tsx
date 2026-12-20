import { useId, useState, type ReactNode } from 'react';
import { Search, SlidersHorizontal } from 'lucide-react';
import { useLanguage } from '@/context/LanguageContext';
import './PlannerFilters.css';

type PlannerFiltersProps = {
  kind: 'tasks' | 'notes';
  search: string;
  onSearch: (value: string) => void;
  active: boolean;
  children: ReactNode;
};

export function PlannerFilters({ kind, search, onSearch, active, children }: PlannerFiltersProps) {
  const { t } = useLanguage();
  const [expanded, setExpanded] = useState(false);
  const id = useId();

  return (
    <div className="page-filters min-w-0 shrink-0 px-4 sm:px-6 py-3 sm:py-4 border-b border-border bg-card/10">
      <div className="flex flex-wrap items-center gap-3">
        <div className="planner-search relative min-w-0 basis-56 flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <input
            type="search"
            placeholder={kind === 'tasks' ? t('Search tasks...') : t('Search notes...')}
            aria-label={kind === 'tasks' ? t('Search tasks') : t('Search notes')}
            value={search}
            onChange={e => onSearch(e.target.value)}
            className="w-full pl-10 pr-3 py-2.5 text-sm bg-muted/50 border border-border rounded-xl text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20"
          />
        </div>
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={id}
          onClick={() => setExpanded(value => !value)}
          className={`planner-filter-toggle hidden min-h-11 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold ${active || expanded ? 'border-primary/30 bg-primary/10 text-primary' : 'border-border bg-card text-foreground'}`}
        >
          <SlidersHorizontal className="size-4 shrink-0" />
          {t('Filters')}
          {active && <span className="rounded-full size-1.5 bg-primary" aria-label={t('Filters applied')} />}
        </button>
        <div id={id} data-expanded={expanded} className="planner-filter-options contents">
          {children}
        </div>
      </div>
    </div>
  );
}
