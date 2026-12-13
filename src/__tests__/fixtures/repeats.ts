import type { Ending, Measure, RepeatSign, Score } from '@/types';

/** A measure holding one whole note. */
export const wholeNoteMeasure = (id: string, pitch = 'C5'): Measure => ({
  id,
  events: [{ id: `${id}-e`, duration: 'whole', dotted: false, notes: [{ id: `${id}-n`, pitch }] }],
});

/** A one-staff 4/4 score of `count` whole-note measures (`m0`, `m1`, …) with this structure. */
export const scoreWithRepeats = (
  count: number,
  repeatSigns?: RepeatSign[],
  endings?: Ending[]
): Score => ({
  title: 'Repeats',
  timeSignature: '4/4',
  keySignature: 'C',
  bpm: 120,
  staves: [
    {
      id: 'staff-1',
      clef: 'treble',
      keySignature: 'C',
      measures: Array.from({ length: count }, (_, index) => wholeNoteMeasure(`m${index}`)),
    },
  ],
  ...(repeatSigns ? { repeatSigns } : {}),
  ...(endings ? { endings } : {}),
});

export const start = (measureIndex: number): RepeatSign => ({ type: 'start', measureIndex });

export const end = (measureIndex: number, times?: number): RepeatSign => ({
  type: 'end',
  measureIndex,
  ...(times === undefined ? {} : { times }),
});

export const ending = (numbers: number[], first: number, last = first): Ending => ({
  numbers,
  startMeasureIndex: first,
  endMeasureIndex: last,
});
