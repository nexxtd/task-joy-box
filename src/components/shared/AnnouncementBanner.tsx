import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Megaphone, AlertTriangle, CheckCircle2, Info, Wrench, X } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';

/** Shape of GET /api/settings/public (server/routes/settings.ts). */
export interface PublicAppSettings {
  maintenance: { enabled: boolean; message: string | null };
  announcement: { enabled: boolean; message: string; tone: 'info' | 'success' | 'warning' | 'critical'; link: string };
  signup: { open: boolean; googleEnabled: boolean };
  passwordPolicy: { minLength: number; requireUppercase: boolean; requireNumber: boolean; requireSymbol: boolean };
  uploads: { maxAttachmentMb: number };
  appearance: { defaultTheme: string; defaultAccentColor: string };
  supportEmail: string;
  features: Record<'ai' | 'projectChat' | 'templates' | 'publicTemplates' | 'integrations' | 'whiteboards' | 'deepFocus', boolean>;
}

let cached: { at: number; data: PublicAppSettings } | null = null;
let inflight: Promise<PublicAppSettings | null> | null = null;

export async function fetchPublicAppSettings(force = false): Promise<PublicAppSettings | null> {
  if (!force && cached && Date.now() - cached.at < 60_000) return cached.data;
  if (inflight) return inflight;
  inflight = fetch('/api/settings/public', { credentials: 'include' })
    .then(r => (r.ok ? r.json() : null))
    .then((data: PublicAppSettings | null) => {
      if (data) {
        cached = { at: Date.now(), data };
        window.dispatchEvent(new CustomEvent('public-settings', { detail: data }));
      }
      return data;
    })
    .catch(() => null)
    .finally(() => { inflight = null; });
  return inflight;
}

const DISMISS_KEY = 'announcement_dismissed';
const hashText = (s: string) => {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return String(h);
};

const TONES = {
  info: { cls: 'bg-blue-500/10 border-blue-500/20 text-blue-700 dark:text-blue-300', Icon: Info },
  success: { cls: 'bg-emerald-500/10 border-emerald-500/20 text-emerald-700 dark:text-emerald-300', Icon: CheckCircle2 },
  warning: { cls: 'bg-amber-500/10 border-amber-500/25 text-amber-700 dark:text-amber-300', Icon: AlertTriangle },
  critical: { cls: 'bg-destructive/10 border-destructive/25 text-destructive', Icon: Megaphone },
} as const;

/**
 * Global banners driven by Admin > Settings:
 *  - announcement banner (dismissible per message)
 *  - "maintenance mode is on" notice for admins (non-admins get the full
 *    maintenance screen from App.tsx instead)
 */
export default function AnnouncementBanner() {
  const { user } = useAuth();
  const [settings, setSettings] = useState<PublicAppSettings | null>(cached?.data ?? null);
  const [dismissed, setDismissed] = useState<string>(() => {
    try { return localStorage.getItem(DISMISS_KEY) || ''; } catch { return ''; }
  });

  useEffect(() => {
    let alive = true;
    const load = () => { void fetchPublicAppSettings(true).then(d => { if (alive && d) setSettings(d); }); };
    load();
    const id = window.setInterval(load, 5 * 60_000);
    const onFocus = () => { void fetchPublicAppSettings().then(d => { if (alive && d) setSettings(d); }); };
    window.addEventListener('focus', onFocus);
    return () => { alive = false; window.clearInterval(id); window.removeEventListener('focus', onFocus); };
  }, []);

  if (!settings) return null;
  const a = settings.announcement;
  const announcementHash = a?.enabled ? hashText(a.message + a.tone + a.link) : '';
  const showAnnouncement = !!a?.enabled && dismissed !== announcementHash;
  const showMaintenanceNotice = !!settings.maintenance?.enabled && !!(user as any)?.isAdmin;
  if (!showAnnouncement && !showMaintenanceNotice) return null;

  const tone = TONES[a?.tone] || TONES.info;
  const dismiss = () => {
    setDismissed(announcementHash);
    try { localStorage.setItem(DISMISS_KEY, announcementHash); } catch {}
  };
  const isExternal = /^https?:\/\//i.test(a?.link || '');

  return (
    <div className="fixed top-2 left-1/2 -translate-x-1/2 z-[70] w-[min(720px,calc(100vw-1rem))] space-y-1.5 pointer-events-none">
      {showMaintenanceNotice && (
        <div className="pointer-events-auto flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold shadow-lg backdrop-blur bg-amber-500/15 border-amber-500/30 text-amber-700 dark:text-amber-300 animate-in fade-in slide-in-from-top-2 duration-300">
          <Wrench className="w-3.5 h-3.5 flex-shrink-0" />
          <span className="truncate min-w-0 flex-1">Maintenance mode is ON — non-admin users currently see the maintenance screen.</span>
          <Link to="/admin" className="flex-shrink-0 underline underline-offset-2 hover:opacity-80">Admin settings</Link>
        </div>
      )}
      {showAnnouncement && (
        <div role="status" className={`pointer-events-auto flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold shadow-lg backdrop-blur bg-background/90 animate-in fade-in slide-in-from-top-2 duration-300 ${tone.cls}`}>
          <tone.Icon className="w-3.5 h-3.5 flex-shrink-0" />
          <span className="truncate min-w-0 flex-1" title={a.message}>{a.message}</span>
          {a.link && (isExternal ? (
            <a href={a.link} target="_blank" rel="noreferrer" className="flex-shrink-0 underline underline-offset-2 hover:opacity-80">Learn more</a>
          ) : (
            <Link to={a.link} className="flex-shrink-0 underline underline-offset-2 hover:opacity-80">Learn more</Link>
          ))}
          <button type="button" onClick={dismiss} aria-label="Dismiss announcement" className="flex-shrink-0 p-0.5 rounded-md hover:bg-foreground/10 transition-colors">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
