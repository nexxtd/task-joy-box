import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchSectionJson } from './SectionState';

const respond = (body: string, status = 200) => vi.fn(async () => new Response(body, { status }));

describe('fetchSectionJson', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('returns parsed JSON on success', async () => {
    vi.stubGlobal('fetch', respond(JSON.stringify({ code: 'ABCD' })));
    await expect(fetchSectionJson('/api/referrals/me')).resolves.toEqual({ code: 'ABCD' });
  });

  it('rejects an HTML fallback page instead of rendering a broken section', async () => {
    vi.stubGlobal('fetch', respond('<!doctype html><html></html>'));
    await expect(fetchSectionJson('/api/billing/summary')).rejects.toThrow(/unexpected response/);
  });

  it('uses the server message on errors and a friendly fallback otherwise', async () => {
    vi.stubGlobal('fetch', respond(JSON.stringify({ error: 'Could not load referrals.' }), 500));
    await expect(fetchSectionJson('/x')).rejects.toThrow('Could not load referrals.');
    vi.stubGlobal('fetch', respond('Bad gateway', 502));
    await expect(fetchSectionJson('/x')).rejects.toThrow(/on our side/);
  });

  it('turns network failures into an offline message', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    await expect(fetchSectionJson('/x')).rejects.toThrow(/offline/);
  });
});
