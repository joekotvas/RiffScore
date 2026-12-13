/**
 * Playback of repeats and endings: the notes and the chords sound in the order the score is
 * performed, on one clock.
 *
 * Timing reference (4/4 at 60 bpm): one measure lasts 4 seconds.
 */

import { createTimeline } from '@/services/TimelineService';
import { createChordPlaybackEvents } from '@/services/ChordPlaybackService';
import { getPlaybackOffset, getPlaybackTiming } from '@/services/MeasureTiming';
import type { Score } from '@/types';
import { end, ending, scoreWithRepeats, start } from '../fixtures/repeats';

const BPM = 60;

/** `|: m0 m1 |1 m2 :|2 m3 |` */
const twoEndings = (): Score =>
  scoreWithRepeats(4, [start(0), end(2)], [ending([1], 2), ending([2], 3)]);

const played = (score: Score): [measure: number, pass: number, time: number][] =>
  createTimeline(score, BPM).map(({ measureIndex, pass, time }) => [measureIndex, pass, time]);

describe('createTimeline', () => {
  it('plays a repeated section once for every pass', () => {
    expect(played(scoreWithRepeats(2, [end(0, 3)]))).toEqual([
      [0, 1, 0],
      [0, 2, 4],
      [0, 3, 8],
      [1, 1, 12],
    ]);
  });

  it('takes the ending of the pass', () => {
    expect(played(twoEndings())).toEqual([
      [0, 1, 0],
      [1, 1, 4],
      [2, 1, 8],
      [0, 2, 12],
      [1, 2, 16],
      [3, 2, 20],
    ]);
  });

  it('carries a tie into the ending that is played', () => {
    const score = twoEndings();
    score.staves[0].measures[1].events[0].notes[0].tied = true;

    expect(
      createTimeline(score, BPM).map(({ measureIndex, duration }) => [measureIndex, duration])
    ).toEqual([
      [0, 4],
      [1, 8], // goes on in the first ending
      [0, 4],
      [1, 8], // goes on in the second ending
    ]);
  });

  it('gives a measure that a repeat cuts short its real length', () => {
    const score = scoreWithRepeats(2, [end(0)]);
    score.staves[0].measures[0].events[0].duration = 'half';
    score.staves[0].measures[0].isPickup = true;

    expect(played(score)).toEqual([
      [0, 1, 0],
      [0, 2, 2],
      [1, 1, 4],
    ]);
  });

  it('gives a short measure its length whichever staff says that it is short', () => {
    const score = scoreWithRepeats(2, [end(0)]);
    const lower = scoreWithRepeats(2).staves[0];
    lower.measures[0] = { ...lower.measures[0], isPickup: true };
    lower.measures[0].events[0].duration = 'half';
    score.staves[0].measures[0].events = [];
    score.staves.push({ ...lower, id: 'staff-2', clef: 'bass' });

    expect(getPlaybackTiming(score).measures.map(({ span }) => span)).toEqual([32, 32, 64]);
  });

  it('gives a short measure that lost its music the length of the meter', () => {
    const score = scoreWithRepeats(3, [end(0)]);
    score.staves[0].measures[1] = { id: 'm1', events: [], isPickup: true };

    expect(played(score)).toEqual([
      [0, 1, 0],
      [0, 2, 4],
      [2, 1, 12],
    ]);
  });

  it('keeps a staff that ends early in time with the others', () => {
    const score = twoEndings();
    const lower = scoreWithRepeats(1).staves[0];
    score.staves.push({ ...lower, id: 'staff-2', clef: 'bass' });

    expect(
      createTimeline(score, BPM)
        .filter(({ staffIndex }) => staffIndex === 1)
        .map(({ time }) => time)
    ).toEqual([0, 12]);
  });
});

describe('createChordPlaybackEvents', () => {
  it('plays the chords of a section again on every pass', () => {
    const score: Score = {
      ...twoEndings(),
      chordTrack: [
        { id: 'c1', measure: 0, quant: 0, symbol: 'C' },
        { id: 'c2', measure: 0, quant: 32, symbol: 'F' },
        { id: 'c3', measure: 3, quant: 0, symbol: 'G' },
      ],
    };

    expect(
      createChordPlaybackEvents(score, BPM).map(({ symbol, time, duration }) => [
        symbol,
        time,
        duration,
      ])
    ).toEqual([
      ['C', 0, 2],
      ['F', 2, 2],
      ['C', 12, 2],
      ['F', 14, 2],
      ['G', 20, 4],
    ]);
  });
});

describe('getPlaybackTiming', () => {
  it('places every played measure on the clock', () => {
    const { measures, total } = getPlaybackTiming(scoreWithRepeats(2, [end(0)]));

    expect(measures).toEqual([
      { measureIndex: 0, pass: 1, start: 0, span: 64 },
      { measureIndex: 0, pass: 2, start: 64, span: 64 },
      { measureIndex: 1, pass: 1, start: 128, span: 64 },
    ]);
    expect(total).toBe(192);
  });
});

describe('getPlaybackOffset', () => {
  it('finds a measure on its first pass when none is named', () => {
    expect(getPlaybackOffset(twoEndings(), BPM, 1, 32)).toBe(6);
  });

  it('finds a measure on the pass that is named', () => {
    expect(getPlaybackOffset(twoEndings(), BPM, 1, 32, 2)).toBe(18);
  });

  it('finds an ending whichever pass plays it', () => {
    expect(getPlaybackOffset(twoEndings(), BPM, 3)).toBe(20);
  });

  it('ends with the performance for a measure past the score', () => {
    expect(getPlaybackOffset(twoEndings(), BPM, 9)).toBe(24);
  });
});
