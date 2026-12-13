/**
 * Export-time measure padding (#242 Stage E).
 *
 * Under-full measures (from shift-left delete) materialize trailing rests FOR EXPORT only;
 * measures marked as short keep their length, and full/tuplet bars are left alone; and reserved
 * tuplet slots already export as rests (so a tuplet bar is treated as full and never
 * double-padded).
 */
import { exportBarEvents, padMeasureForExport } from '@/exporters/exportNormalize';
import { getBarLengths } from '@/services/MeasureTiming';
import { generateMusicXML } from '@/exporters/musicXmlExporter';
import { DeleteEventCommand } from '@/commands/DeleteEventCommand';
import { sumQuants } from '@/utils/tuplet';
import { createDefaultScore, Measure, Score, ScoreEvent } from '@/types';
import { ev, score as scoreOf, tuplet } from '../helpers/roundTripFixtures';

const trip = (id: string, pitch: string, position: number): ScoreEvent => ({
  id,
  duration: 'eighth',
  dotted: false,
  notes: [{ id: `${id}n`, pitch }],
  tuplet: { ratio: [3, 2], groupSize: 3, position, baseDuration: 'eighth', id: 'T' },
});

const note = (id: string, duration: string): ScoreEvent => ({
  id,
  duration,
  dotted: false,
  notes: [{ id: `${id}n`, pitch: 'C4' }],
});
const measure = (events: ScoreEvent[]): Measure => ({ id: 'm', events });

describe('padMeasureForExport', () => {
  it('pads an under-full bar to capacity with trailing rests', () => {
    const padded = padMeasureForExport(
      measure([note('a', 'quarter'), note('b', 'quarter'), note('c', 'quarter')]), // 48 of 64
      64
    );
    expect(padded.length).toBeGreaterThan(3);
    expect(sumQuants(padded).quants).toBe(64);
    expect(padded.slice(3).every((e) => e.isRest)).toBe(true); // the pad is rests
  });

  it('leaves a full bar untouched', () => {
    const events = [note('w', 'whole')];
    expect(padMeasureForExport(measure(events), 64)).toBe(events);
  });

  it('materializes an empty bar as a full-bar rest (e.g. grand-staff parity padding)', () => {
    const padded = padMeasureForExport(measure([]), 64);
    expect(padded.length).toBeGreaterThan(0);
    expect(padded.every((e) => e.isRest)).toBe(true);
    // exporters consume footprint quants — the rest(s) must fill the whole bar, not leave it empty.
    expect(sumQuants(padded).quants).toBe(64);
  });

  it('leaves a bar without a meter untouched', () => {
    const events = [note('a', 'quarter')];
    expect(padMeasureForExport(measure(events), Infinity)).toBe(events);
  });
});

describe('short bars in an export', () => {
  /** Quants written for each bar, staff by staff. */
  const written = (score: Score): number[][] => {
    const barEvents = exportBarEvents(score);
    return score.staves.map((staff) =>
      staff.measures.map((m, index) => sumQuants(barEvents(m, index)).quants)
    );
  };

  it('keep the length of their music wherever they stand', () => {
    const score = scoreOf(
      { timeSignature: '3/4' },
      {
        clef: 'treble',
        measures: [
          { pickup: [ev('C4:q')] },
          [ev('D4:h')], // unfinished, not short
          { pickup: [ev('E4:h')] },
          { pickup: [ev('F4:q')] },
          { pickup: [ev('G4:h')] },
        ],
      }
    );
    expect(getBarLengths(score)).toEqual([
      { span: 16, isShort: true },
      { span: 48, isShort: false },
      { span: 32, isShort: true },
      { span: 16, isShort: true },
      { span: 32, isShort: true },
    ]);
    expect(written(score)).toEqual([[16, 48, 32, 16, 32]]);
  });

  it('last as long as the longest staff in every staff, whichever of them is marked', () => {
    const score = scoreOf(
      { timeSignature: '3/4' },
      { clef: 'treble', measures: [[ev('C4:q')], [ev('D4:h.')], [ev('E4:q')], []] },
      {
        clef: 'bass',
        measures: [
          { pickup: [ev('C3:h')] },
          [ev('D3:h.')],
          { pickup: [ev('E3:h')] },
          { pickup: [ev('F3:q')] },
        ],
      }
    );
    expect(written(score)).toEqual([
      [32, 48, 32, 16],
      [32, 48, 32, 16],
    ]);
  });

  it('are ordinary bars when they are full, or hold no music', () => {
    const score = scoreOf(
      { timeSignature: '2/4' },
      {
        clef: 'treble',
        measures: [{ pickup: [ev('C4:h')] }, { pickup: [ev('D4:h')] }, { pickup: [] }],
      },
      {
        clef: 'bass',
        measures: [{ pickup: [ev('C3:q')] }, { pickup: [ev('D3:q')] }, { pickup: [] }],
      }
    );
    expect(getBarLengths(score).map(({ isShort }) => isShort)).toEqual([false, false, false]);
    expect(written(score)).toEqual([
      [32, 32, 32],
      [32, 32, 32],
    ]);
  });

  it('leave a pickup empty when every staff does', () => {
    const score = scoreOf({}, { clef: 'treble', measures: [{ pickup: [] }, [ev('C4:w')]] });
    expect(getBarLengths(score)[0]).toEqual({ span: 0, isShort: true });
    expect(written(score)).toEqual([[0, 64]]);
  });

  it('do not complete a tuplet that is unfinished', () => {
    const unfinished = tuplet([3, 2], ['C4:8', 'D4:8', 'E4:8']).slice(0, 2);
    const score = scoreOf(
      {},
      { clef: 'treble', measures: [[ev('C4:w')], { pickup: unfinished }] },
      { clef: 'bass', measures: [[ev('C3:w')], { pickup: [ev('C3:h')] }] }
    );
    expect(exportBarEvents(score)(score.staves[0].measures[1], 1)).toBe(unfinished);
  });

  it('mean nothing without a meter, where every bar is as long as its music', () => {
    const score = scoreOf(
      { timeSignature: 'none' },
      { clef: 'treble', measures: [[ev('C4:w')], { pickup: [ev('D4:q')] }] },
      { clef: 'bass', measures: [[ev('C3:q')], []] }
    );
    expect(getBarLengths(score)).toEqual([
      { span: 64, isShort: false },
      { span: 16, isShort: false },
    ]);
    expect(written(score)).toEqual([
      [64, 16],
      [16, 16],
    ]);
  });
});

describe('MusicXML export of shift-left content (#242)', () => {
  it('completes an under-full measure with a rest', () => {
    const score: Score = createDefaultScore();
    score.timeSignature = '4/4';
    score.staves = [
      {
        ...score.staves[0],
        measures: [{ id: 'm0', events: [note('a', 'quarter'), note('b', 'quarter')] }],
      },
    ];
    const xml = generateMusicXML(score);
    expect(xml).toContain('<rest'); // the 32-quant deficit is materialized as rest(s)
  });

  it('keeps the tuplet bracket balanced after deleting a member (reserved slot at the tail)', () => {
    const score: Score = createDefaultScore();
    score.timeSignature = '4/4';
    score.staves = [
      {
        ...score.staves[0],
        measures: [
          { id: 'm0', events: [trip('t0', 'C5', 0), trip('t1', 'E5', 1), trip('t2', 'G5', 2)] },
        ],
      },
    ];
    const after = new DeleteEventCommand(0, 't1').execute(score); // → [C5, G5, reserved]
    const xml = generateMusicXML(after);
    const starts = (xml.match(/<tuplet type="start"/g) || []).length;
    const stops = (xml.match(/<tuplet type="stop"/g) || []).length;
    expect(starts).toBe(stops); // balanced bracket (the reserved-rest tail emits the stop)
    expect(starts).toBe(1);
  });
});
