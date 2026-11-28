import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const toastSpy = vi.fn();
vi.mock('@/hooks/use-toast', () => ({ toast: (...args: unknown[]) => toastSpy(...args) }));

import { useWidgetGrid, type GridWidget, type UseWidgetGridApi } from './useWidgetGrid';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Kind = 'a' | 'b';
const initial: GridWidget<Kind>[] = [
  { id: 'a', type: 'a', title: 'A', col: 1, row: 1, w: 6, h: 2 },
  { id: 'b', type: 'b', title: 'B', col: 7, row: 1, w: 6, h: 2 },
];
const defs = initial.map(w => ({ ...w, desc: '', icon: () => null, accent: 'label-blue', tier: 'free' as const, minW: 3, minH: 1 }));
let api: UseWidgetGridApi<Kind>;

function Harness() {
  api = useWidgetGrid({ defs, storageKey: 'sync-test', defaultLayout: () => initial.map(w => ({ ...w })), tier: 'free', serverKey: 'sync-test' });
  return null;
}

const flush = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve(); }); };

describe('useWidgetGrid server persistence (serverKey)', () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    localStorage.clear();
    toastSpy.mockReset();
    vi.useFakeTimers();
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  function mount() {
    const el = document.createElement('div');
    const root = createRoot(el);
    act(() => root.render(<Harness />));
    return () => act(() => root.unmount());
  }

  it('hydrates a customized layout saved on another device', async () => {
    const remote = [{ ...initial[1], col: 1, row: 1, w: 12, h: 1 }];
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ layout: remote, customized: true, updatedAt: 'x' }) });
    const unmount = mount();
    await flush(); await flush();
    expect(api.layout.map(w => [w.id, w.w, w.h])).toEqual([['b', 12, 1]]);
    expect(localStorage.getItem('sync-test__customized')).toBe('1');
    unmount();
  });

  it('uploads a user change after a short debounce', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ layout: null, customized: false, updatedAt: null }) });
    const unmount = mount();
    await flush();
    act(() => api.removeWidget('a'));
    await act(async () => { vi.advanceTimersByTime(600); });
    await flush();
    const put = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT');
    expect(put?.[0]).toBe('/api/dashboard/layouts/sync-test');
    const body = JSON.parse(put![1].body);
    expect(body.customized).toBe(true);
    expect(body.layout.map((w: { id: string }) => w.id)).toEqual(['b']);
    unmount();
  });

  it('keeps the local change when the save fails and re-uploads it on the next load', async () => {
    let putOk = false;
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) =>
      init?.method === 'PUT'
        ? { ok: putOk, json: async () => ({}) }
        // The server still holds an older customized layout.
        : { ok: true, json: async () => ({ layout: initial, customized: true, updatedAt: 'x' }) });
    let unmount = mount();
    await flush(); await flush();
    act(() => api.removeWidget('a'));
    await act(async () => { vi.advanceTimersByTime(600); });
    await flush(); await flush();
    expect(api.layout.map(w => w.id)).toEqual(['b']);
    expect(localStorage.getItem('sync-test__unsynced')).toBe('1');
    unmount();

    // Reload: the stale server copy must not overwrite the newer local layout.
    putOk = true;
    fetchMock.mockClear();
    unmount = mount();
    await flush(); await flush(); await flush();
    expect(api.layout.map(w => w.id)).toEqual(['b']);
    const put = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT');
    expect(JSON.parse(put![1].body).layout.map((w: { id: string }) => w.id)).toEqual(['b']);
    await flush();
    expect(localStorage.getItem('sync-test__unsynced')).toBeNull();
    unmount();
  });

  it('flushes a pending debounced save on unmount instead of dropping it', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ layout: null, customized: false, updatedAt: null }) });
    const unmount = mount();
    await flush();
    act(() => api.removeWidget('a'));
    unmount();
    await flush();
    const put = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT');
    expect(put).toBeTruthy();
    expect(put![1].keepalive).toBe(true);
    expect(JSON.parse(put![1].body).layout.map((w: { id: string }) => w.id)).toEqual(['b']);
  });
});
