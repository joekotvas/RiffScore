/**
 * Compact score builders for the importer round-trip suites (ABC and MusicXML share them).
 *
 *   ev('F#4:q.')                 a dotted quarter F♯4
 *   ev('C4-:h')                  a half note tied to the next
 *   ev('Bb4!:q') / ev('Bb4?:q')  a forced / a courtesy (parenthesized) accidental glyph
 *   ev(['E4:q', 'G4'])           a chord (the first spec sets the value)
 *   ev({ rest: '8.' })           a dotted eighth rest
 *   tuplet([3, 2], ['C4:8', 'D4:8', 'E4:8'])   a triplet; `base` overrides the tuplet's base value
 */

import type { Score, ScoreEvent } from '@/types';
import { end, ending, start } from '../fixtures/repeats';

let seq = 0;
export const nid = (): string => `n${++seq}`;

export type Spec = string | { rest: string } | string[];

export const DUR: Record<string, string> = {
  w: 'whole',
  h: 'half',
  q: 'quarter',
  '8': 'eighth',
  '16': 'sixteenth',
  '32': 'thirtysecond',
  '64': 'sixtyfourth',
};

export const ev = (spec: Spec, tuplet?: ScoreEvent['tuplet']): ScoreEvent => {
  const parse = (s: string) => {
    const m = s.match(/^([^:]+?)(-)?([!?])?(?::([a-z0-9]+?)(\.)?)?$/)!;
    return {
      pitch: m[1],
      tied: !!m[2],
      display: m[3] === '!' ? 'show' : m[3] === '?' ? 'courtesy' : undefined,
      duration: DUR[m[4] ?? 'q'],
      dotted: !!m[5],
    };
  };
  if (typeof spec === 'object' && !Array.isArray(spec)) {
    const d = spec.rest.replace('.', '');
    const id = nid();
    return {
      id,
      duration: DUR[d],
      dotted: spec.rest.endsWith('.'),
      isRest: true,
      notes: [{ id: `${id}-rest`, pitch: null, isRest: true }],
      ...(tuplet ? { tuplet } : {}),
    };
  }
  const specs = (Array.isArray(spec) ? spec : [spec]).map(parse);
  return {
    id: nid(),
    duration: specs[0].duration,
    dotted: specs[0].dotted,
    notes: specs.map((s) => ({
      id: nid(),
      pitch: s.pitch,
      ...(s.tied ? { tied: true } : {}),
      ...(s.display ? { accidentalDisplay: s.display as 'show' | 'courtesy' } : {}),
    })),
    ...(tuplet ? { tuplet } : {}),
  };
};

/** The duration name a spec denotes ('C4:8' → 'eighth', { rest: 'q' } → 'quarter'). */
export const specDuration = (spec: Spec): string => {
  const text = typeof spec === 'string' ? spec : Array.isArray(spec) ? spec[0] : `z:${spec.rest}`;
  return DUR[text.split(':')[1]?.replace('.', '') ?? 'q'];
};

export const tuplet = (ratio: [number, number], specs: Spec[], base?: string): ScoreEvent[] => {
  const id = `t${++seq}`;
  const baseDuration = base ?? specDuration(specs[0]);
  return specs.map((s, position) =>
    ev(s, { ratio, groupSize: specs.length, position, id, baseDuration })
  );
};

export interface StaffSpec {
  clef: 'treble' | 'bass' | 'alto' | 'tenor';
  measures: (ScoreEvent[] | { pickup: ScoreEvent[] })[];
}

export const score = (
  opts: {
    title?: string;
    timeSignature?: string;
    keySignature?: string;
    bpm?: number;
    chords?: [number, number, string][];
  },
  ...staves: StaffSpec[]
): Score => ({
  title: opts.title ?? 'Fixture',
  timeSignature: opts.timeSignature ?? '4/4',
  keySignature: opts.keySignature ?? 'C',
  bpm: opts.bpm ?? 120,
  staves: staves.map((st) => ({
    id: nid(),
    clef: st.clef,
    keySignature: opts.keySignature ?? 'C',
    measures: st.measures.map((m) =>
      Array.isArray(m) ? { id: nid(), events: m } : { id: nid(), events: m.pickup, isPickup: true }
    ),
  })),
  chordTrack: (opts.chords ?? []).map(([measure, quant, symbol]) => ({
    id: nid(),
    measure,
    quant,
    symbol,
  })),
});

/** Scores with bars that are shorter than the meter on purpose, for both round trips. */
export const shortBarScores: Record<string, Score> = {
  'a pickup, a bar cut in two and a last bar that gives back the pickup': score(
    { timeSignature: '3/4' },
    {
      clef: 'treble',
      measures: [
        { pickup: [ev('G4:q')] },
        [ev('C5:h'), ev('B4:q')],
        { pickup: [ev('A4:h')] },
        { pickup: [ev('B4:8'), ev('C5:8')] },
        [ev('D5:h.')],
        { pickup: [ev('C5:h')] },
      ],
    }
  ),
  'short bars on a grand staff, one of them empty in one hand and one a rest in both': score(
    { timeSignature: '4/4', chords: [[1, 0, 'Am']] },
    {
      clef: 'treble',
      measures: [
        [ev('E4:w')],
        { pickup: [] },
        { pickup: [ev('F4:q')] },
        { pickup: [ev({ rest: 'q' })] },
        { pickup: [ev('E4:h')] },
      ],
    },
    {
      clef: 'bass',
      measures: [
        [ev('C3:h'), ev('G3:h')],
        { pickup: [ev('A2:h.')] },
        { pickup: [ev('D3:q')] },
        { pickup: [ev({ rest: 'q' })] },
        { pickup: [ev('C3:q'), ev('C2:q')] },
      ],
    }
  ),
};

/** Scores with repeat signs and endings, for both round trips. */
export const repeatScores: Record<string, Score> = {
  'a pickup, a cut bar, a section played three times and two endings': {
    ...score(
      { timeSignature: '3/4', chords: [[4, 0, 'C']] },
      {
        clef: 'treble',
        measures: [
          { pickup: [ev('G4:q')] },
          [ev('C5:h'), ev('B4:q')],
          { pickup: [ev('A4:h')] },
          { pickup: [ev('B4:8'), ev('C5:8')] }, // |: cuts the bar in two
          [ev('D5:h.')],
          { pickup: [ev('E5:h')] }, // :| does it again
          [ev('F5:h.')],
          { pickup: [ev('C5:h')] },
        ],
      }
    ),
    repeatSigns: [start(3), end(5, 3)],
    endings: [ending([1, 2], 5), ending([3], 6, 7)],
  },
  'two repeated parts that meet on one bar line': {
    ...score(
      {},
      { clef: 'treble', measures: ['C4:w', 'D4:w', 'E4:w', 'F4:w'].map((s) => [ev(s)]) }
    ),
    repeatSigns: [start(0), end(1), start(2), end(3)],
  },
  'repeated parts of different counts that meet, one of them at the start of a line': {
    ...score(
      {},
      {
        clef: 'treble',
        measures: ['C4:w', 'D4:w', 'E4:w', 'F4:w', 'G4:w', 'A4:w', 'B4:w', 'C5:w', 'D5:w'].map(
          (s) => [ev(s)]
        ),
      }
    ),
    repeatSigns: [start(0), end(1, 3), start(2), end(3), start(4), end(5, 4)],
  },
  'a grand staff whose endings run on into other music': {
    ...score(
      { timeSignature: '2/4' },
      {
        clef: 'treble',
        measures: [
          [ev('E4:h')],
          [ev('F4:h')],
          [ev('G4:h')],
          [ev('A4:h')],
          [],
          [ev('B4:h')],
          [ev('C5:h')],
        ],
      },
      {
        clef: 'bass',
        measures: [
          [ev('C3:h')],
          [ev('D3:h')],
          [],
          [ev('F3:h')],
          [ev('G3:h')],
          [ev('A3:h')],
          [ev('C3:h')],
        ],
      }
    ),
    repeatSigns: [end(1), start(5), end(6)],
    endings: [ending([1], 1), ending([2], 2), ending([1, 2, 3, 5], 6)],
  },
  'a single measure that is a whole repeat, with an ending after it': {
    ...score({}, { clef: 'treble', measures: ['C4:w', 'D4:w', 'E4:w'].map((s) => [ev(s)]) }),
    repeatSigns: [start(1), end(1, 99)],
    endings: [ending([1], 2)],
  },
};
