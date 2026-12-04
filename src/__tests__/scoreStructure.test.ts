/**
 * A score from outside the editor is refused when its SHAPE cannot be held, before it replaces
 * anything. The sweep at the end swaps every value in a sound score for junk, one at a time:
 * each mutant is either refused or can be validated and exported without anything throwing.
 */
import { findScoreStructureProblem, readExternalScore } from '../utils/scoreStructure';
import { validateScore } from '../utils/validation';
import { generateABC } from '../exporters/abcExporter';
import { generateMusicXML } from '../exporters/musicXmlExporter';
import { getValidChordQuants } from '../services/chord/ChordQuants';
import { importScoreText, importScoreData } from '../importers';
import { JUNK, event, mutate, pathsOf, sound } from './helpers/scoreSweep';

const withStaff = (staff: unknown) => ({ ...sound(), staves: [staff] });
const withMeasure = (measure: unknown) =>
  withStaff({ id: 's', clef: 'treble', keySignature: 'C', measures: [measure] });
const withEvent = (ev: unknown) => withMeasure({ id: 'm', events: [ev] });

describe('findScoreStructureProblem', () => {
  it('accepts a sound score', () => {
    expect(findScoreStructureProblem(sound())).toBeNull();
  });

  it('accepts what the editor has always loaded: no ids, no optional fields', () => {
    expect(
      findScoreStructureProblem({
        staves: [{ measures: [{ events: [{ duration: 'quarter', notes: [{ pitch: 'C4' }] }] }] }],
      })
    ).toBeNull();
  });

  it.each([
    [null, 'the score must be an object'],
    ['a score', 'the score must be an object'],
    [[], 'the score must be an object'],
    [{}, 'missing or empty staves'],
    [{ staves: [] }, 'missing or empty staves'],
    [{ staves: 'none' }, 'missing or empty staves'],
    [{ staves: [null] }, 'staves[0] must be an object'],
    [{ staves: [{}] }, 'staves[0].measures must be an array'],
    [{ staves: [{ measures: null }] }, 'staves[0].measures must be an array'],
    [{ staves: [{ measures: [null] }] }, 'staves[0].measures[0] must be an object'],
    [{ staves: [{ measures: [{ id: 'm' }] }] }, 'staves[0].measures[0].events must be an array'],
    [
      { staves: [{ measures: [{ id: 'm', events: null }] }] },
      'staves[0].measures[0].events must be an array',
    ],
    [{ ...sound(), bpm: 'fast' }, 'bpm must be a number'],
    [{ ...sound(), timeSignature: 4 }, 'timeSignature must be a string'],
    [
      { ...sound(), timeSignature: 'common' },
      'timeSignature must be a meter such as "4/4", or "none"',
    ],
    [{ ...sound(), metadata: { title: 7 } }, 'metadata.title must be a string'],
    [{ ...sound(), chordTrack: {} }, 'chordTrack must be an array'],
    [{ ...sound(), chordTrack: [null] }, 'chordTrack[0] must be an object'],
    [
      { ...sound(), chordTrack: [{ measure: 0, quant: 'x', symbol: 'C' }] },
      'chordTrack[0].quant must be a number, zero or more',
    ],
    [
      { ...sound(), chordTrack: [{ measure: -1, quant: 0, symbol: 'C' }] },
      'chordTrack[0].measure must be a whole number, zero or more',
    ],
  ])('refuses %j', (score, reason) => {
    expect(findScoreStructureProblem(score)).toBe(reason);
  });

  it.each([
    [null, 'must be an object'],
    [{ id: 'e', notes: [] }, 'duration undefined is not a note value'],
    [event('e', 'banana', ['C4']), 'duration "banana" is not a note value'],
    [event('e', 'constructor', ['C4']), 'duration "constructor" is not a note value'],
    [{ id: 'e', duration: 'quarter', notes: null }, 'notes must be an array'],
    [{ id: 'e', duration: 'quarter', notes: [] }, 'has no notes and is not a rest'],
    [{ id: 'e', duration: 'quarter', notes: [null] }, 'notes[0] must be an object'],
    [
      { id: 'e', duration: 'quarter', notes: [{ id: 'n' }] },
      'notes[0].pitch undefined is not a pitch such as "C4"',
    ],
    [event('e', 'quarter', ['H4']), 'notes[0].pitch "H4" is not a pitch such as "C4"'],
    [
      { id: 'e', duration: 'quarter', notes: [{ id: 'n', pitch: 60 }] },
      'notes[0].pitch 60 is not a pitch such as "C4"',
    ],
    [event('e', 'eighth', ['C4'], { tuplet: 'triplet' }), 'tuplet must be an object'],
    [
      event('e', 'eighth', ['C4'], { tuplet: { ratio: null, groupSize: 3, position: 0 } }),
      'tuplet.ratio must be two positive whole numbers',
    ],
    [
      event('e', 'eighth', ['C4'], { tuplet: { ratio: [3, 0], groupSize: 3, position: 0 } }),
      'tuplet.ratio must be two positive whole numbers',
    ],
    [
      event('e', 'eighth', ['C4'], { tuplet: { ratio: [3, 2], groupSize: 0, position: 0 } }),
      'tuplet.groupSize must be a positive whole number',
    ],
    [
      event('e', 'eighth', ['C4'], { tuplet: { ratio: [3, 2], groupSize: 3, position: 3 } }),
      'tuplet.position must be a whole number below tuplet.groupSize',
    ],
  ])('refuses the event %j', (ev, reason) => {
    expect(findScoreStructureProblem(withEvent(ev))).toBe(
      `staves[0].measures[0].events[0] ${reason}`
    );
  });

  it.each(['4/4', '6/8', '12/8', '5/4', 'none'])('accepts the meter %s', (timeSignature) => {
    expect(findScoreStructureProblem({ ...sound(), timeSignature })).toBeNull();
  });

  it('lets a rest go without a pitch field, on the note or on the event', () => {
    expect(
      findScoreStructureProblem(
        withMeasure({
          id: 'm',
          events: [
            { id: 'a', duration: 'quarter', isRest: true, notes: [] },
            { id: 'b', duration: 'quarter', isRest: true, notes: [{ id: 'n' }] },
            { id: 'c', duration: 'quarter', notes: [{ id: 'n2', isRest: true }] },
          ],
        })
      )
    ).toBeNull();
  });
});

describe('readExternalScore', () => {
  it('returns the migrated score', () => {
    const read = readExternalScore(sound());
    expect(read.ok && read.score.schemaVersion).toBeGreaterThan(0);
  });

  it('checks what migration brings into the staves', () => {
    // A legacy top-level `measures` replaces the first staff's measures during migration.
    const read = readExternalScore({ ...sound(), measures: [{ id: 'm', events: null }] });
    expect(read).toEqual({ ok: false, error: 'staves[0].measures[0].events must be an array' });
  });

  it('keeps musical problems out of it: an over-full bar is still a score', () => {
    const overfull = withMeasure({
      id: 'm',
      events: [event('a', 'whole', ['C4']), event('b', 'whole', ['D4'])],
    });
    const read = readExternalScore(overfull);
    expect(read.ok).toBe(true);
    expect(read.ok && validateScore(read.score).valid).toBe(false);
  });
});

describe('JSON import', () => {
  it.each([
    [{ staves: [{}] }, 'staves[0].measures must be an array'],
    [
      { staves: [{ id: 's', clef: 'treble', measures: [{ id: 'm', events: null }] }] },
      'staves[0].measures[0].events must be an array',
    ],
    [{ staves: [null] }, 'staves[0] must be an object'],
  ])('reports %j as a failed import', (bad, error) => {
    const text = JSON.stringify(bad);
    expect(importScoreText(text)).toEqual({ ok: false, format: 'json', error, warnings: [] });
    expect(importScoreData(Uint8Array.from(Buffer.from(text)))).toMatchObject({ ok: false, error });
  });

  it('still imports a sound score, with musical problems as warnings', () => {
    expect(importScoreText(JSON.stringify(sound()))).toMatchObject({ ok: true, warnings: [] });
    const overfull = withMeasure({
      id: 'm',
      events: [event('a', 'whole', ['C4']), event('b', 'whole', ['D4'])],
    });
    const result = importScoreText(JSON.stringify(overfull));
    expect(result.ok).toBe(true);
    expect(result.warnings).toHaveLength(1);
  });
});

describe('every value swapped for junk', () => {
  const paths = pathsOf(sound());

  it('covers the whole score', () => {
    expect(paths.length).toBeGreaterThan(100);
  });

  it('is refused, or loads into a score that validates and exports without throwing', () => {
    let refused = 0;
    let accepted = 0;
    for (const path of paths) {
      for (const junk of JUNK) {
        const mutant = mutate(sound(), path, junk);
        const where = `${path.join('.')} = ${JSON.stringify(junk)}`;
        let read: ReturnType<typeof readExternalScore>;
        try {
          read = readExternalScore(mutant);
        } catch (e) {
          throw new Error(`readExternalScore threw for ${where}: ${(e as Error).message}`);
        }
        if (!read.ok) {
          refused++;
          continue;
        }
        accepted++;
        try {
          validateScore(read.score);
          getValidChordQuants(read.score);
          generateABC(read.score, read.score.bpm);
          generateMusicXML(read.score);
          JSON.stringify(read.score);
        } catch (e) {
          throw new Error(`accepted but unusable: ${where}: ${(e as Error).message}`);
        }
        // The text route reaches the same verdict and never throws either.
        const viaText = importScoreText(JSON.stringify(mutant), 'json');
        if (!viaText.ok) throw new Error(`text route disagreed: ${where}: ${viaText.error}`);
      }
    }
    expect(refused).toBeGreaterThan(100);
    expect(accepted).toBeGreaterThan(100);
  });
});
