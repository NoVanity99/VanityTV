import { describe, expect, it } from 'vitest';
import { activeSegment, mapSegments, pickFeatured } from '../discover';
import { mapItem } from '../items';

const T = 10_000_000;

describe('mapSegments', () => {
  it('converts ticks, names the kinds and sorts by start', () => {
    const segments = mapSegments([
      { Type: 'Outro', StartTicks: 1300 * T, EndTicks: 1380 * T },
      { Type: 'Intro', StartTicks: 30 * T, EndTicks: 90 * T },
    ]);
    expect(segments).toEqual([
      { kind: 'intro', startSeconds: 30, endSeconds: 90 },
      { kind: 'credits', startSeconds: 1300, endSeconds: 1380 },
    ]);
  });

  it('drops unknown kinds and segments too short to skip', () => {
    expect(mapSegments([{ Type: 'Unknown', StartTicks: 0, EndTicks: 60 * T }, { Type: 'Intro', StartTicks: 0, EndTicks: 2 * T }])).toEqual([]);
    expect(mapSegments(null)).toEqual([]);
  });
});

describe('activeSegment', () => {
  const segments = mapSegments([{ Type: 'Intro', StartTicks: 30 * T, EndTicks: 90 * T }]);
  it('is the segment being played', () => {
    expect(activeSegment(segments, 29)).toBeNull();
    expect(activeSegment(segments, 30)?.kind).toBe('intro');
    expect(activeSegment(segments, 60)?.kind).toBe('intro');
  });
  it('stops offering in the last second', () => {
    expect(activeSegment(segments, 89.5)).toBeNull();
    expect(activeSegment(segments, 95)).toBeNull();
  });
});

describe('pickFeatured', () => {
  const withArt = mapItem({ Id: 'a', Name: 'A', Type: 'Movie', BackdropImageTags: ['t'] });
  const noArt = mapItem({ Id: 'b', Name: 'B', Type: 'Movie' });
  const latest = mapItem({ Id: 'c', Name: 'C', Type: 'Movie', BackdropImageTags: ['t'] });
  it('prefers something to resume, then next up, then new additions', () => {
    expect(pickFeatured([withArt], [latest], [latest])?.id).toBe('a');
    expect(pickFeatured([], [withArt], [latest])?.id).toBe('a');
    expect(pickFeatured([], [], [latest])?.id).toBe('c');
  });
  it('skips items without wide artwork', () => {
    expect(pickFeatured([noArt], [], [latest])?.id).toBe('c');
    expect(pickFeatured([noArt], [], [])).toBeNull();
  });
});

describe('people', () => {
  it('maps cast and crew, without duplicates', () => {
    const item = mapItem({
      Id: 'm',
      Type: 'Movie',
      People: [
        { Id: 'p1', Name: 'Ada', Role: 'Captain', Type: 'Actor', PrimaryImageTag: 'x' },
        { Id: 'p2', Name: 'Bo', Type: 'Director' },
        { Id: 'p1', Name: 'Ada', Type: 'Writer' },
      ],
    });
    expect(item.people).toEqual([
      { id: 'p1', name: 'Ada', role: 'Captain', imageTag: 'x', kind: 'cast' },
      { id: 'p2', name: 'Bo', role: 'Director', imageTag: null, kind: 'director' },
    ]);
  });
});
