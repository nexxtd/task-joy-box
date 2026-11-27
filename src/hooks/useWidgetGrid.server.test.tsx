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

  it('rolls back and shows an error when the save fails', async () => {
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) =>
      init?.method === 'PUT'
        ? { ok: false, json: async () => ({}) }
        : { ok: true, json: async () => ({ layout: null, customized: false, updatedAt: null }) });
    const unmount = mount();
    await flush();
    act(() => api.removeWidget('a'));
    expect(api.layout.map(w => w.id)).toEqual(['b']);
    await act(async () => { vi.advanceTimersByTime(600); });
    await flush(); await flush();
    expect(api.layout.map(w => w.id).sort()).toEqual(['a', 'b']);
    expect(toastSpy).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive' }));
    unmount();
  });
});
