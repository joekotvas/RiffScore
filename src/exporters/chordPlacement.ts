/**
 * Where each chord symbol goes in an ABC or MusicXML export.
 *
 * In the editor a chord symbol may sit on any beat where ANY staff starts a note or rest
 * (`getValidChordQuants`). ABC and MusicXML have no free-standing harmony line: a symbol is
 * written into one staff's stream of notes, in front of the event it sits over. Writing symbols
 * only while walking the top staff loses every chord whose beat the top staff holds through — a
 * whole note in the right hand over a left hand that moves.
 *
 * So each chord is given to the first staff, top down, that starts an event on its beat. A
 * chord the top staff can carry stays on the top staff, exactly as before; the others travel in
 * the staff that has the beat, and both importers read them back from there. Each chord is
 * written once, however many staves share its beat.
 *
 * @tested src/__tests__/exporters/chordPlacement.test.ts
 */
import type { ChordSymbol, Measure, Score, ScoreEvent } from '@/types';
import { getMeasureCapacity } from '@/constants';
import { getNoteDuration } from '@/utils/core';
import { quantizeChordAnchor } from '@/services/chord/ChordQuants';
import { abcBarEvents, padMeasureForExport } from './exportNormalize';

export interface ChordExportPlan {
  /** The chord to write in front of the event starting at `quant` in this staff's bar, if any. */
  chordAt(staffIndex: number, measureIndex: number, quant: number): ChordSymbol | undefined;
  /** Chords that cannot be written: no staff starts an event on their beat. */
  unplaced: ChordSymbol[];
  /** Chords that are not written because a later chord stands on the same beat. */
  displaced: ChordSymbol[];
}

/**
 * ABC writes a chord symbol between double quotes and has no way to write a quote inside them:
 * one in the symbol would end it early and spill the rest into the tune.
 */
export const canWriteAbcChord = (symbol: string): boolean => !/["\r\n]/.test(symbol);

const slot = (staffIndex: number, measureIndex: number, quant: number): string =>
  `${staffIndex}:${measureIndex}:${quantizeChordAnchor(quant)}`;

/**
 * Plan the chord symbols of `score` for an exporter.
 *
 * @param eventsFor - The events the exporter will actually write for a bar (after any padding),
 *   since those are the places a symbol can be attached to.
 * @param emptyBar - What the exporter writes for a bar with no events: one `'rest'` (which
 *   starts on beat 0 and can carry a symbol) or `'nothing'`.
 */
export const planChordExport = (
  score: Score,
  eventsFor: (measure: Measure, measureIndex: number) => ScoreEvent[],
  emptyBar: 'rest' | 'nothing'
): ChordExportPlan => {
  const staves = score.staves ?? [];
  const placed = new Map<string, ChordSymbol>();
  const unplaced: ChordSymbol[] = [];
  const displaced: ChordSymbol[] = [];

  // The beats each staff starts an event on, per bar, worked out only for bars with a chord.
  const starts = new Map<string, Set<number>>();
  const startsOf = (staffIndex: number, measureIndex: number): Set<number> | null => {
    const measure = staves[staffIndex]?.measures[measureIndex];
    if (!measure) return null;
    const key = `${staffIndex}:${measureIndex}`;
    let known = starts.get(key);
    if (!known) {
      known = new Set<number>();
      const events = eventsFor(measure, measureIndex);
      if (events.length === 0 && emptyBar === 'rest') known.add(0);
      let at = 0;
      for (const event of events) {
        known.add(quantizeChordAnchor(at));
        at += getNoteDuration(event.duration, event.dotted, event.tuplet);
      }
      starts.set(key, known);
    }
    return known;
  };

  for (const chord of score.chordTrack ?? []) {
    const quant = quantizeChordAnchor(chord.quant);
    const staffIndex = staves.findIndex((_, index) => startsOf(index, chord.measure)?.has(quant));
    if (staffIndex === -1) {
      unplaced.push(chord);
      continue;
    }
    // Two chords on one beat: the later one is written, as before.
    const key = slot(staffIndex, chord.measure, quant);
    const earlier = placed.get(key);
    if (earlier && earlier !== chord) displaced.push(earlier);
    placed.set(key, chord);
  }

  // A chord object listed more than once can be displaced and then written after all.
  const written = new Set(placed.values());
  return {
    chordAt: (staffIndex, measureIndex, quant) => placed.get(slot(staffIndex, measureIndex, quant)),
    unplaced,
    displaced: [...new Set(displaced)].filter((chord) => !written.has(chord)),
  };
};

/**
 * The plan each exporter writes from. The two differ only in an empty bar: MusicXML writes it as
 * one whole-bar rest, which can carry a symbol on beat 0, where ABC writes rests of the bar's
 * length (or, for a pickup or an unmetered bar every staff leaves empty, nothing at all).
 */
export const chordExportPlan = (score: Score, format: 'abc' | 'musicxml'): ChordExportPlan => {
  if (format === 'abc') return planChordExport(score, abcBarEvents(score), 'nothing');
  const capacity = getMeasureCapacity(score.timeSignature || '4/4');
  return planChordExport(
    score,
    (measure) => (measure.events.length === 0 ? [] : padMeasureForExport(measure, capacity)),
    'rest'
  );
};
