// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

// The router reads window.location when it loads; give it a stand-in.
vi.stubGlobal('window', { location: { hash: '' }, clearTimeout, setTimeout });
const { buildPath, parseRoute } = await import('./router');

describe('parseRoute', () => {
  it('treats an empty hash as home', () => {
    expect(parseRoute('')).toEqual({ path: '/', segments: [], query: {} });
  });
  it('splits path segments and decodes the query', () => {
    expect(parseRoute('#/library/abc?sort=rating&genre=Sci-Fi%20%26%20Fantasy&flag')).toEqual({
      path: '/library/abc',
      segments: ['library', 'abc'],
      query: { sort: 'rating', genre: 'Sci-Fi & Fantasy', flag: '' },
    });
  });
  it('survives malformed escapes', () => {
    expect(parseRoute('#/search?q=100%').query.q).toBe('100%');
  });
});

describe('buildPath', () => {
  it('leaves out empty values and encodes the rest', () => {
    expect(buildPath('/library/abc', { sort: null, show: '', genre: 'Sci-Fi & Fantasy' })).toBe(
      '/library/abc?genre=Sci-Fi%20%26%20Fantasy',
    );
    expect(buildPath('/search', {})).toBe('/search');
  });
  it('round-trips through parseRoute', () => {
    const query = { q: 'blade runner 2049?' };
    expect(parseRoute(`#${buildPath('/search', query)}`).query).toEqual(query);
  });
});
