import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { usePetEnabled, useXpSummary, XP_REFRESH_EVENT } from './useXp';
import { isPublicWidget } from '@/lib/dashboardWidgetRegistry';

const auth = vi.hoisted(() => ({ user: { id: 1, isAdmin: false }, planConfirmed: true }));
vi.mock('@/context/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('./XpWidgets', () => ({ MascotStreakBody: () => null, XpTodayBody: () => null }));

function Preview() {
  const enabled = usePetEnabled();
  const { summary } = useXpSummary();
  return <span>{enabled && summary ? summary.level : 'hidden'}</span>;
}

afterEach(() => vi.unstubAllGlobals());

describe('Pet preview', () => {
  it('does not load, show cached levels or respond to old refresh events for regular accounts', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ level: 7, petEnabled: true }) });
    vi.stubGlobal('fetch', fetchMock);
    const container = document.createElement('div');
    const root = createRoot(container);
    const render = async () => act(async () => { root.render(<Preview />); });
    try {
      await render();
      expect(container.textContent).toBe('hidden');
      expect(fetchMock).not.toHaveBeenCalled();
      auth.user = { id: 2, isAdmin: true };
      auth.planConfirmed = false;
      await render();
      expect(fetchMock).not.toHaveBeenCalled();
      auth.planConfirmed = true;
      await render();
      expect(container.textContent).toBe('7');
      expect(fetchMock).toHaveBeenCalledTimes(1);
      auth.user = { id: 3, isAdmin: false };
      await render();
      window.dispatchEvent(new Event(XP_REFRESH_EVENT));
      expect(container.textContent).toBe('hidden');
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      act(() => root.unmount());
    }
  });

  it('keeps ordinary widgets when loading layouts that contain retired widget IDs', () => {
    const layout = ['mascot-streak', 'tasks', 'xp-today', 'xp-weekly', 'notes-overview'].map(type => ({ type }));
    expect(layout.filter(isPublicWidget)).toEqual([{ type: 'tasks' }, { type: 'notes-overview' }]);
  });
});
