import { useEffect, useState } from 'react';
import { fetchPublicAppSettings, type PublicAppSettings } from '@/components/shared/AnnouncementBanner';

export type PublicFeatureKey = keyof PublicAppSettings['features'];

/** Latest public settings seen by any consumer (shared module cache). */
let lastSettings: PublicAppSettings | null = null;

/**
 * Cached access to GET /api/settings/public (admin feature flags, banners...).
 * Shares the 60s module cache / in-flight request with AnnouncementBanner and
 * updates live when any consumer refetches (the 'public-settings' event).
 */
export function usePublicSettings(): PublicAppSettings | null {
  const [settings, setSettings] = useState<PublicAppSettings | null>(lastSettings);
  useEffect(() => {
    let alive = true;
    const onUpdate = (e: Event) => {
      const data = (e as CustomEvent<PublicAppSettings>).detail;
      if (data) { lastSettings = data; if (alive) setSettings(data); }
    };
    window.addEventListener('public-settings', onUpdate);
    void fetchPublicAppSettings().then(d => {
      if (d) { lastSettings = d; if (alive) setSettings(d); }
    });
    return () => { alive = false; window.removeEventListener('public-settings', onUpdate); };
  }, []);
  return settings;
}

/**
 * Feature flag lookup. Features count as enabled until settings load (or if
 * the request fails) so nav items never flicker away on a slow network.
 */
export function useFeatureEnabled() {
  const settings = usePublicSettings();
  return (feature: PublicFeatureKey): boolean => settings?.features?.[feature] !== false;
}
