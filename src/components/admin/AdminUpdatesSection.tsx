// Update log: release notes users see in Support and on "What's new".
import React, { useEffect, useMemo, useState } from 'react';
import { Loader2, Plus, Trash2 } from 'lucide-react';
import { toast } from '@/hooks/use-toast';
import { confirmDialog } from '@/components/shared/confirmDialog';
import {
  addAdminEntry, deleteAdminEntry, fetchServerChangelog, getCombinedChangelog, readAdminChangelog, readServerChangelogCache, subscribeChangelog, type ChangelogEntry,
} from '@/lib/appVersion';
import { AdminBadge, AdminCard, AdminPageHeader, adminCls } from './AdminUI';

const AdminUpdatesSection: React.FC = () => {
  const [updates, setUpdates] = useState<ChangelogEntry[]>(() => getCombinedChangelog());
  const [version, setVersion] = useState('');
  const [changes, setChanges] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchServerChangelog().then(server => {
      if (!cancelled) setUpdates(getCombinedChangelog(readAdminChangelog(), server.length ? server : readServerChangelogCache()));
    });
    const unsub = subscribeChangelog(() => setUpdates(getCombinedChangelog()));
    return () => { cancelled = true; unsub(); };
  }, []);

  const adminAdded = useMemo(() => new Set(readAdminChangelog().map(a => a.version.toLowerCase())), [updates]);

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    const v = version.trim();
    const list = changes.split('\n').map(s => s.trim()).filter(Boolean);
    if (!v || list.length === 0) { toast({ title: 'Add a version and at least one change', variant: 'destructive' }); return; }
    setSaving(true);
    try {
      if (addAdminEntry({ version: v, changes: list })) {
        toast({ title: 'Update published', description: 'It now shows in Support and What\'s new.' });
        setVersion(''); setChanges(''); setUpdates(getCombinedChangelog());
      } else toast({ title: 'Could not add update', variant: 'destructive' });
    } finally { setSaving(false); }
  };

  const remove = async (v: string) => {
    if (!(await confirmDialog(`Delete update "${v}" from the update log?`))) return;
    deleteAdminEntry(v);
    setUpdates(getCombinedChangelog());
    toast({ title: 'Update deleted' });
  };

  return (
    <div className="space-y-6">
      <AdminPageHeader title="Update log" description="Release notes users see in Support and on What's new, so they know what changed." />

      <AdminCard title="Publish an update" description="Write one change per line, in words a user would understand.">
        <form onSubmit={add} className="grid grid-cols-1 items-start gap-3 lg:grid-cols-[200px_1fr_auto]">
          <div>
            <label className={adminCls.label}>Version</label>
            <input type="text" placeholder="e.g. 0.7.3" value={version} onChange={e => setVersion(e.target.value)} className={adminCls.input} />
          </div>
          <div>
            <label className={adminCls.label}>Changes</label>
            <textarea rows={3} placeholder="e.g. Faster dashboard loading" value={changes} onChange={e => setChanges(e.target.value)} className={`${adminCls.input} resize-y`} />
          </div>
          <button type="submit" disabled={saving} className={`${adminCls.btnPrimary} lg:mt-7`}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Publish
          </button>
        </form>
      </AdminCard>

      <AdminCard title="Published updates" description="Newest first. Only updates added here can be deleted; built-in ones ship with the app." padded={false}>
        {updates.length === 0 ? <p className="px-5 py-6 text-sm text-muted-foreground">No updates yet.</p> : (
          <ul>
            {updates.map(u => {
              const mine = adminAdded.has(u.version.toLowerCase());
              return (
                <li key={u.version} className="flex items-start gap-3 border-b border-border/60 px-5 py-3 text-sm last:border-0">
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 font-medium">v{u.version} <span className="font-normal text-muted-foreground">{u.date}</span>{mine && <AdminBadge>Added by admin</AdminBadge>}</p>
                    <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
                      {u.changes.slice(0, 4).map((c, i) => <li key={i} className="truncate">{c}</li>)}
                      {u.changes.length > 4 && <li>+{u.changes.length - 4} more</li>}
                    </ul>
                  </div>
                  {mine && <button type="button" onClick={() => remove(u.version)} className={adminCls.btnGhost} aria-label="Delete update"><Trash2 className="h-4 w-4" /></button>}
                </li>
              );
            })}
          </ul>
        )}
      </AdminCard>
    </div>
  );
};

export default AdminUpdatesSection;
