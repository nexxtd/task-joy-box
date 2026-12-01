import React, { useEffect, useState } from "react";
import { Check, ChevronDown, History } from "lucide-react";
import {
  fetchServerChangelog,
  getCombinedChangelog,
  readAdminChangelog,
  readServerChangelogCache,
  subscribeChangelog,
  type ChangelogEntry,
} from "@/lib/appVersion";

/**
 * Update Log section for the Support page (item 9). Lists every update
 * newest-first (version, release date, changes); the newest entry is open by
 * default, older entries are collapsed and expandable. Sources: built-in
 * CHANGELOG merged with admin-added updates (local + server-mirrored).
 */
const UpdateLogSection: React.FC<{ id?: string }> = ({ id = "update-log" }) => {
  const [entries, setEntries] = useState<ChangelogEntry[]>(() => getCombinedChangelog());
  const [openVersion, setOpenVersion] = useState<string | null>(() => getCombinedChangelog()[0]?.version ?? null);

  useEffect(() => {
    // Instant paint from local data, then merge server-mirrored updates.
    let cancelled = false;
    fetchServerChangelog().then((server) => {
      if (cancelled) return;
      const combined = getCombinedChangelog(readAdminChangelog(), server.length ? server : readServerChangelogCache());
      setEntries(combined);
      setOpenVersion((prev) => prev ?? combined[0]?.version ?? null);
    });
    const unsub = subscribeChangelog(() => {
      setEntries(getCombinedChangelog());
    });
    return () => {
      cancelled = true;
      unsub();
    };
  }, []);

  return (
    <section id={id} className="rounded-xl border border-border/60 bg-card p-5">
      <div className="mb-4">
        <h2 className="text-base font-semibold text-foreground">Update log</h2>
        <p className="text-sm text-muted-foreground mt-0.5">Every release, newest first, so you can see what changed and when.</p>
      </div>
      {entries.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border py-10 text-center">
          <History className="w-8 h-8 mx-auto mb-2 opacity-30 text-muted-foreground" />
          <p className="text-sm font-semibold text-foreground">No updates yet</p>
          <p className="text-xs text-muted-foreground mt-1">Check back soon for the latest changes.</p>
        </div>
      ) : (
        <div className="rounded-lg border border-border/60 divide-y divide-border/60 overflow-hidden">
          {entries.map((entry, idx) => {
            const isOpen = openVersion === entry.version;
            return (
              <div key={entry.version} className="[content-visibility:auto] [contain-intrinsic-size:auto_60px]">
                <button
                  onClick={() => setOpenVersion(isOpen ? null : entry.version)}
                  aria-expanded={isOpen}
                  className="w-full flex items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/40"
                >
                  <span className="flex-shrink-0 w-16 rounded-md bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary tabular-nums text-center truncate">
                    v{entry.version}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-semibold text-foreground truncate">{entry.title}</span>
                    <span className="block text-[11px] text-muted-foreground mt-0.5">{entry.date}</span>
                  </span>
                  {idx === 0 && (
                    <span className="flex-shrink-0 rounded-md bg-muted text-foreground text-xs font-medium px-2 py-0.5">
                      Latest
                    </span>
                  )}
                  <ChevronDown className={`w-4 h-4 text-muted-foreground flex-shrink-0 ${isOpen ? "rotate-180" : ""}`} />
                </button>
                {isOpen && (
                  <ul className="px-4 pb-4 pt-1 space-y-2">
                    {entry.changes.map((c, i) => (
                      <li key={i} className="flex gap-2.5 text-sm text-muted-foreground">
                        <Check className="mt-0.5 w-4 h-4 text-primary flex-shrink-0" />
                        <span className="flex-1">{c}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};

export default UpdateLogSection;
