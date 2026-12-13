/**
 * Repeat tracks — what the bar lines of several parts come to, whatever they say.
 */
import { Warnings } from '@/importers/importUtils';
import { ENDINGS_WARNING, mergeRepeatTracks, RepeatTrack } from '@/importers/repeatTrack';
import type { RepeatStructure } from '@/services/repeats/RepeatStructure';
import { end, ending, start } from '../fixtures/repeats';

/** The structure of `barCount` measures out of one track per writer, and the warnings. */
const merge = (
  barCount: number,
  ...writers: ((track: RepeatTrack) => void)[]
): RepeatStructure & { warnings: string[] } => {
  const warnings = new Warnings();
  const tracks = writers.map((write) => {
    const track = new RepeatTrack();
    write(track);
    return track;
  });
  return { ...mergeRepeatTracks(tracks, barCount, warnings), warnings: warnings.list() };
};

const SIGNS_WARNING = 'Repeat signs without a bar to repeat were ignored';

describe('RepeatTrack', () => {
  it('puts a sign on the measure it opens or closes', () => {
    const { repeatSigns, warnings } = merge(4, (track) => {
      track.startRepeat(1);
      track.endRepeat(3);
      track.startRepeat(3);
      track.endRepeat(4, 3);
    });
    expect(repeatSigns).toEqual([start(1), end(2), start(3), end(3, 3)]);
    expect(warnings).toEqual([]);
  });

  it('keeps a count a repeat can have', () => {
    const { repeatSigns } = merge(5, (track) => {
      track.endRepeat(1, 1);
      track.endRepeat(2, -7);
      track.endRepeat(3, 2);
      track.endRepeat(4, Infinity);
    });
    expect(repeatSigns).toEqual([end(2), end(3, 99)]);
  });

  it('ends an ending at its right end, at the next ending, or with the music', () => {
    const { endings, warnings } = merge(6, (track) => {
      track.openEnding(1, [1]);
      expect(track.closeEnding(1)).toBe(false);
      expect(track.closeEnding(2)).toBe(true);
      expect(track.closeEnding(3)).toBe(false);
      track.openEnding(3, [2, 3]);
      track.openEnding(4, [4]);
    });
    expect(endings).toEqual([ending([1], 1), ending([2, 3], 3), ending([4], 4, 5)]);
    expect(warnings).toEqual([]);
  });

  it('gives an ending without numbers its right end and leaves it out', () => {
    const { endings } = merge(3, (track) => {
      track.openEnding(0, null);
      expect(track.closeEnding(1)).toBe(true);
      track.openEnding(1, [2]);
    });
    expect(endings).toEqual([ending([2], 1, 2)]);
  });
});

describe('mergeRepeatTracks', () => {
  it('counts once what every part writes, and takes the word of the first', () => {
    const write = (times?: number) => (track: RepeatTrack) => {
      track.startRepeat(0);
      track.openEnding(1, [1, 2]);
      track.endRepeat(2, times);
      track.openEnding(2, [3]);
    };
    const { repeatSigns, endings, warnings } = merge(4, write(3), write(), write(4));
    expect(repeatSigns).toEqual([start(0), end(1, 3)]);
    expect(endings).toEqual([ending([1, 2], 1), ending([3], 2, 3)]);
    expect(warnings).toEqual([]);
  });

  it('adds what only a later part writes', () => {
    const { repeatSigns, endings } = merge(
      4,
      (track) => track.openEnding(3, [2]),
      (track) => {
        track.openEnding(2, [1]);
        track.endRepeat(3);
        track.closeEnding(3);
      }
    );
    expect(repeatSigns).toEqual([end(2)]);
    expect(endings).toEqual([ending([1], 2), ending([2], 3)]);
  });

  it('leaves out signs before the first bar and after the last one', () => {
    const { repeatSigns, warnings } = merge(2, (track) => {
      track.endRepeat(0);
      track.startRepeat(2);
      track.endRepeat(2);
    });
    expect(repeatSigns).toEqual([end(1)]);
    expect(warnings).toEqual([`${SIGNS_WARNING} (2 occurrences)`]);
  });

  it('leaves out endings without a bar, and those that overlap another', () => {
    const { endings, warnings } = merge(
      4,
      (track) => {
        track.openEnding(0, [1]);
        track.openEnding(0, [2]); // "1." has no bar left
        track.closeEnding(3);
        track.openEnding(4, [3]); // after the last bar
      },
      (track) => track.openEnding(2, [4]),
      (track) => track.openEnding(0, [5])
    );
    expect(endings).toEqual([ending([2], 0, 2)]);
    expect(warnings).toEqual([`${ENDINGS_WARNING} (4 occurrences, first at bar 1)`]);
  });
});
