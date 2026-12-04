/**
 * A chord symbol may sit on any beat where some staff starts a note or rest. Export has to carry
 * every one of them, including those on a beat the top staff holds through, and import has to
 * bring them back to the same bar and beat.
 */
import { generateABC } from '../../exporters/abcExporter';
import { generateMusicXML } from '../../exporters/musicXmlExporter';
import { planChordExport } from '../../exporters/chordPlacement';
import { padMeasureForExport } from '../../exporters/exportNormalize';
import { parseABC } from '../../importers/abcImporter';
import { parseMusicXML } from '../../importers/musicXmlImporter';
import { getValidChordQuants, quantizeChordAnchor } from '../../services/chord/ChordQuants';
import { validateScore } from '../../utils/validation';
import type { ChordSymbol, Measure, Score, ScoreEvent } from '../../types';

// --- Building scores from a compact spelling ---------------------------------------------------

const VALUES: Record<string, string> = {
  w: 'whole',
  h: 'half',
  q: 'quarter',
  e: 'eighth',
  s: 'sixteenth',
};

let nextId = 0;
const id = (prefix: string) => `${prefix}${nextId++}`;

/**
 * One bar from tokens: `w h q e s` are note values, a trailing `.` dots one, a trailing `r` makes
 * it a rest, and `T` is an eighth-note triplet (three notes in the time of a quarter).
 */
const bar = (spelling: string, pitch: string, isPickup = false): Measure => {
  const events: ScoreEvent[] = [];
  for (const token of spelling.split(' ').filter(Boolean)) {
    if (token === 'T') {
      const group = id('t');
      for (let position = 0; position < 3; position++) {
        const eventId = id('e');
        events.push({
          id: eventId,
          duration: 'eighth',
          dotted: false,
          notes: [{ id: `${eventId}n`, pitch }],
          tuplet: { ratio: [3, 2], groupSize: 3, position, baseDuration: 'eighth', id: group },
        });
      }
      continue;
    }
    const isRest = token.includes('r');
    const eventId = id('e');
    events.push({
      id: eventId,
      duration: VALUES[token[0]],
      dotted: token.includes('.'),
      ...(isRest ? { isRest: true } : {}),
      notes: [
        { id: `${eventId}n`, pitch: isRest ? null : pitch, ...(isRest ? { isRest: true } : {}) },
      ],
    });
  }
  return { id: id('m'), events, ...(isPickup ? { isPickup: true } : {}) };
};

const PITCHES = ['C5', 'E4', 'G3', 'C3'];
const CLEFS = ['treble', 'treble', 'bass', 'bass'] as const;
const SYMBOLS = ['C', 'Dm', 'E7', 'Fmaj7', 'G7', 'Am', 'Bb', 'Cm7', 'D', 'Em', 'F', 'G', 'A7'];

/** A score from one list of bar spellings per staff, with a chord on every beat that allows one. */
const scoreOf = (staves: string[][], options: { pickup?: boolean; meter?: string } = {}): Score => {
  const score: Score = {
    title: 'Chords',
    timeSignature: options.meter ?? '4/4',
    keySignature: 'C',
    bpm: 100,
    staves: staves.map((bars, s) => ({
      id: `staff${s}`,
      clef: CLEFS[s],
      keySignature: 'C',
      measures: bars.map((spelling, m) => bar(spelling, PITCHES[s], !!options.pickup && m === 0)),
    })),
    chordTrack: [],
  };
  let n = 0;
  const positions = getValidChordQuants(score);
  score.chordTrack = [...positions.keys()]
    .sort((a, b) => a - b)
    .flatMap((measure) =>
      [...positions.get(measure)!]
        .sort((a, b) => a - b)
        .map((quant) => ({
          id: `c${n}`,
          measure,
          quant,
          symbol: SYMBOLS[n++ % SYMBOLS.length],
        }))
    );
  return score;
};

const anchors = (chords: ChordSymbol[] | undefined) =>
  (chords ?? [])
    .map((c) => [c.measure, quantizeChordAnchor(c.quant), c.symbol] as const)
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);

const deepFreeze = <T>(value: T): T => {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
};

const count = (text: string, piece: string) => text.split(piece).length - 1;

// --- The reported case -------------------------------------------------------------------------

describe('a chord on a beat only the lower staff starts', () => {
  // Right hand holds a whole note; left hand moves on beat 2, where G7 sits.
  const reported = (): Score => ({
    ...scoreOf([['w'], ['q q']]),
    chordTrack: [{ id: 'g7', measure: 0, quant: 16, symbol: 'G7' }],
  });

  it('is a position the editor allows', () => {
    expect(getValidChordQuants(reported()).get(0)!.has(16)).toBe(true);
  });

  it('is written in ABC, in the voice that has the beat', () => {
    const abc = generateABC(reported(), 100);
    expect(count(abc, '"G7"')).toBe(1);
    const [upper, lower] = abc.split('V:2');
    expect(upper).not.toContain('"G7"');
    // The lower voice's two quarter notes, with the symbol in front of the second.
    expect(lower).toContain('E "G7"E');
  });

  it('is written in MusicXML, on its own beat', () => {
    const xml = generateMusicXML(reported());
    expect(count(xml, '<harmony>')).toBe(1);
    // After the <backup> into the lower staff, between its first and second notes.
    const lower = xml.slice(xml.indexOf('<backup>'));
    const firstNote = lower.indexOf('<note>');
    const secondNote = lower.indexOf('<note>', firstNote + 1);
    const harmony = lower.indexOf('<harmony>');
    expect(harmony).toBeGreaterThan(firstNote);
    expect(harmony).toBeLessThan(secondNote);
  });

  it('comes back from ABC on the same bar and beat', () => {
    const result = parseABC(generateABC(reported(), 100));
    expect(result.ok && anchors(result.score.chordTrack)).toEqual([[0, 16, 'G7']]);
    expect(result.warnings).toEqual([]);
  });

  it('comes back from MusicXML on the same bar and beat', () => {
    const result = parseMusicXML(generateMusicXML(reported()));
    expect(result.ok && anchors(result.score.chordTrack)).toEqual([[0, 16, 'G7']]);
    expect(result.warnings).toEqual([]);
  });
});

// --- Placement ---------------------------------------------------------------------------------

describe('planChordExport', () => {
  const plan = (score: Score) =>
    planChordExport(score, (measure) => padMeasureForExport(measure, 64), 'nothing');

  it('keeps a chord on the top staff whenever the top staff starts on its beat', () => {
    const score = scoreOf([['h h'], ['q q q q']]);
    const p = plan(score);
    expect(p.chordAt(0, 0, 0)?.symbol).toBe('C');
    expect(p.chordAt(0, 0, 32)?.symbol).toBe('E7');
    expect(p.chordAt(1, 0, 0)).toBeUndefined();
    expect(p.chordAt(1, 0, 32)).toBeUndefined();
  });

  it('gives the others to the first staff down that has the beat', () => {
    const score = scoreOf([['w'], ['h h'], ['q q q q']]);
    const p = plan(score);
    expect(p.chordAt(1, 0, 32)?.symbol).toBe('E7');
    expect(p.chordAt(2, 0, 32)).toBeUndefined();
    expect(p.chordAt(2, 0, 16)?.symbol).toBe('Dm');
    expect(p.chordAt(2, 0, 48)?.symbol).toBe('Fmaj7');
    expect(p.unplaced).toEqual([]);
  });

  it('reports a chord no staff can carry', () => {
    const score: Score = {
      ...scoreOf([['w'], ['h h']]),
      chordTrack: [
        { id: 'a', measure: 0, quant: 8, symbol: 'Am' },
        { id: 'b', measure: 5, quant: 0, symbol: 'G' },
        { id: 'c', measure: 0, quant: 32, symbol: 'F' },
      ],
    };
    expect(plan(score).unplaced.map((c) => c.id)).toEqual(['a', 'b']);
  });
});

// --- Round trips -------------------------------------------------------------------------------

const CASES: [string, Score][] = [
  ['one staff', scoreOf([['q q h', 'w']])],
  [
    'two staves on different grids',
    scoreOf([
      ['w', 'h h'],
      ['q q q q', 'e e q h'],
    ]),
  ],
  [
    'a held top staff over a moving bass',
    scoreOf([
      ['w', 'w', 'w'],
      ['q q q q', 'h q q', 'q. e h'],
    ]),
  ],
  [
    'three staves',
    scoreOf([
      ['w', 'h h'],
      ['h h', 'w'],
      ['q q q q', 'q q h'],
    ]),
  ],
  [
    'four staves',
    scoreOf([
      ['w', 'w'],
      ['h h', 'h. q'],
      ['q q q q', 'w'],
      ['e e e e h', 'q q q q'],
    ]),
  ],
  [
    'a triplet in the lower staff',
    scoreOf([
      ['w', 'h h'],
      ['T q h', 'q T T q'],
    ]),
  ],
  [
    'triplets against duplets',
    scoreOf([
      ['T T h', 'w'],
      ['e e e e h', 'T h.'],
    ]),
  ],
  [
    'explicit rests',
    scoreOf([
      ['w', 'hr h'],
      ['qr q qr q', 'q qr h'],
    ]),
  ],
  [
    'a bar the top staff leaves empty',
    scoreOf([
      ['', 'w'],
      ['q q h', 'h h'],
    ]),
  ],
  [
    'a pickup',
    scoreOf(
      [
        ['q', 'w', 'h h'],
        ['q', 'q q q q', 'w'],
      ],
      { pickup: true }
    ),
  ],
  [
    'three in a bar',
    scoreOf(
      [
        ['h.', 'h q'],
        ['q q q', 'q. e q'],
      ],
      { meter: '3/4' }
    ),
  ],
];

describe.each(CASES)('%s', (_name, score) => {
  const expected = anchors(score.chordTrack);

  it('is a sound score with chords on beats below the top staff', () => {
    expect(validateScore(score).valid).toBe(true);
    expect(expected.length).toBeGreaterThan(0);
  });

  it('writes every chord exactly once in ABC', () => {
    const abc = generateABC(score, score.bpm);
    expect(count(abc, '"')).toBe(expected.length * 2);
  });

  it('writes every chord exactly once in MusicXML', () => {
    expect(count(generateMusicXML(score), '<harmony>')).toBe(expected.length);
  });

  it('round-trips every chord through ABC', () => {
    const result = parseABC(generateABC(score, score.bpm));
    expect(result.ok && anchors(result.score.chordTrack)).toEqual(expected);
  });

  it('round-trips every chord through MusicXML', () => {
    const result = parseMusicXML(generateMusicXML(score));
    expect(result.ok && anchors(result.score.chordTrack)).toEqual(expected);
    expect(result.warnings.filter((w) => w.includes('Chord symbols'))).toEqual([]);
  });

  it('does not touch the score it exports', () => {
    const frozen = deepFreeze(JSON.parse(JSON.stringify(score)) as Score);
    const before = JSON.stringify(frozen);
    expect(() => {
      generateABC(frozen, frozen.bpm);
      generateMusicXML(frozen);
    }).not.toThrow();
    expect(JSON.stringify(frozen)).toBe(before);
  });
});

describe('an empty top staff bar', () => {
  it('carries a chord on beat 0 in front of its whole-bar rest in MusicXML', () => {
    const score: Score = {
      ...scoreOf([[''], ['']]),
      chordTrack: [{ id: 'c', measure: 0, quant: 0, symbol: 'C' }],
    };
    const xml = generateMusicXML(score);
    expect(count(xml, '<harmony>')).toBe(1);
    expect(xml.indexOf('<harmony>')).toBeLessThan(xml.indexOf('<rest'));
  });
});
