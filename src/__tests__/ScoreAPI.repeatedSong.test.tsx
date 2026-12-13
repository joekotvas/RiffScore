/**
 * Two songs with repeats, each taken through an editing session: MusicXML in, edits through the
 * public API, MusicXML out. Nothing but the edit may change.
 *
 * The melodies are made up.
 */
import { act, render } from '@testing-library/react';
import { RiffScore } from '../RiffScore';
import type { MusicEditorAPI } from '../api.types';
import { parseMusicXML } from '../importers';
import { getPlaybackOrder } from '../services/repeats/PlaybackOrder';
import type { Score } from '../types';
import { calculateTotalQuants } from '../utils/core';
import { MeasureXml, musicXmlSong } from './fixtures/musicXmlSong';
import { end, ending, start } from './fixtures/repeats';

/**
 * 3/4 with a pickup, played three times. The repeat ends after beat two, so that the pickup
 * completes the bar on the way back; the last bar is short by the pickup too.
 */
const THREE_TIMES = musicXmlSong({ title: 'River Song', beats: 3, fifths: 1, mode: 'major' }, [
  { notes: 'D4:1', implicit: true },
  { left: '<repeat direction="forward"/>', notes: 'G4:2 A4:1', chords: { 0: 'G' } },
  { notes: 'B4:1.5 A4:0.5 G4:1', chords: { 0: 'C', 2: 'D' } },
  { notes: 'D5:3~', chords: { 0: 'G' } },
  {
    left: '<ending number="1, 2" type="start"/>',
    notes: 'D5:1 D4:1',
    chords: { 1: 'D' },
    right: '<ending number="1, 2" type="stop"/><repeat direction="backward" times="3"/>',
  },
  { left: '<ending number="3" type="start"/>', notes: 'G4:3', chords: { 0: 'C' } },
  { notes: 'G4:2', chords: { 0: 'G' }, right: '<ending number="3" type="stop"/>' },
]);

/** 4/4 in two repeated parts that meet on one bar line. */
const TWO_PARTS = musicXmlSong({ title: 'Two Hills', beats: 4, fifths: 0, mode: 'minor' }, [
  { left: '<repeat direction="forward"/>', notes: 'A4:1 C5:1 E5:2', chords: { 0: 'Am' } },
  { notes: 'D5:1 B4:1 A4:2', chords: { 0: 'E', 2: 'Am' }, right: '<repeat direction="backward"/>' },
  { left: '<repeat direction="forward"/>', notes: 'C5:3 B4:1', chords: { 0: 'F' } },
  { notes: 'B4:2 A4:2', chords: { 0: 'E', 1: 'Am' }, right: '<repeat direction="backward"/>' },
] satisfies MeasureXml[]);

const open = (musicxml: string): MusicEditorAPI => {
  render(<RiffScore id="song" config={{ score: { musicxml } }} />);
  return window.riffScore.get('song')!;
};

/** What is written in a score, without the ids: this is what a file has to carry. */
const contentOf = (score: Score) => ({
  title: score.title,
  key: score.keySignature,
  meter: score.timeSignature,
  bpm: score.bpm,
  signs: score.repeatSigns,
  endings: score.endings,
  chords: score.chordTrack?.map(({ measure, quant, symbol }) => [measure, quant, symbol]),
  measures: score.staves[0].measures.map((measure) => ({
    short: !!measure.isPickup,
    quants: calculateTotalQuants(measure.events),
    events: measure.events.map(({ duration, dotted, isRest, notes }) => [
      isRest ? 'rest' : notes.map((note) => `${note.pitch}${note.tied ? '~' : ''}`).join('+'),
      `${duration}${dotted ? '.' : ''}`,
    ]),
  })),
});

/** The score as another program would find it: exported, and read back from the file. */
const reopened = (api: MusicEditorAPI): Score => {
  const result = parseMusicXML(api.export('musicxml'));
  expect(result).toMatchObject({ ok: true, warnings: [] });
  if (!result.ok) throw new Error(result.error);
  return result.score;
};

const playedMeasures = (score: Score): number[] =>
  getPlaybackOrder(score).map(({ measureIndex }) => measureIndex);

describe.each([
  ['a pickup, three passes and two endings', THREE_TIMES],
  ['two repeated parts', TWO_PARTS],
])('%s', (_name, file) => {
  test('comes back from a file as it went in', () => {
    const api = open(file);

    expect(contentOf(reopened(api))).toEqual(contentOf(api.getScore()));
  });

  test('comes back to the same file when every edit is undone', () => {
    const api = open(file);
    const before = api.export('musicxml');

    act(() => {
      api.select(2, 0, 0).setPitch('E5').addMeasure(2).deleteMeasure(3).deleteMeasure(0);
    });
    expect(api.export('musicxml')).not.toBe(before);
    act(() => {
      api.undo().undo().undo().undo();
    });
    expect(api.export('musicxml')).toBe(before);
  });
});

describe('an editing session on a song with three passes', () => {
  test('reads the whole form', () => {
    const score = open(THREE_TIMES).getScore();

    expect(contentOf(score)).toMatchObject({
      title: 'River Song',
      key: 'G',
      meter: '3/4',
      bpm: 84,
      signs: [start(1), end(4, 3)],
      endings: [ending([1, 2], 4), ending([3], 5, 6)],
    });
    expect(contentOf(score).measures.map(({ short, quants }) => [short, quants])).toEqual([
      [true, 16],
      [false, 48],
      [false, 48],
      [false, 48],
      [true, 32],
      [false, 48],
      [true, 32],
    ]);
    expect(playedMeasures(score)).toEqual([0, 1, 2, 3, 4, 1, 2, 3, 4, 1, 2, 3, 5, 6]);
  });

  test('keeps it through a note, a length, a tie, a measure added and one removed', () => {
    const api = open(THREE_TIMES);
    const before = contentOf(api.getScore());

    act(() => {
      api.select(1, 0, 1).setPitch('B4'); // a note
      api.select(1, 0, 1).setDuration('eighth').move('right').addNote('C5', 'eighth'); // a length
      api.select(5, 0, 0).toggleTie(); // a tie
      api.addMeasure(3).select(3).addNote('E5', 'half', true); // a measure inside the repeat
      api.deleteMeasure(2); // and one out of it
    });

    const after = contentOf(api.getScore());
    expect(after).toEqual({
      ...before,
      chords: [
        [1, 0, 'G'],
        [3, 0, 'G'],
        [4, 16, 'D'],
        [5, 0, 'C'],
        [6, 0, 'G'],
      ],
      measures: [
        before.measures[0],
        {
          short: false,
          quants: 48,
          events: [
            ['G4', 'half'],
            ['B4', 'eighth'],
            ['C5', 'eighth'],
          ],
        },
        { short: false, quants: 48, events: [['E5', 'half.']] },
        before.measures[3],
        before.measures[4],
        { short: false, quants: 48, events: [['G4~', 'half.']] },
        before.measures[6],
      ],
    });
    expect(contentOf(reopened(api))).toEqual(after);
  });

  test('keeps the repeat when the measure with its sign is removed', () => {
    const api = open(THREE_TIMES);

    act(() => {
      api.deleteMeasure(1);
    });
    expect(contentOf(reopened(api))).toMatchObject({
      signs: [start(1), end(3, 3)],
      endings: [ending([1, 2], 3), ending([3], 4, 5)],
    });
  });
});

describe('an editing session on a song in two parts', () => {
  test('keeps both repeats when measures are added on either side of the sign between them', () => {
    const api = open(TWO_PARTS);
    expect(playedMeasures(api.getScore())).toEqual([0, 1, 0, 1, 2, 3, 2, 3]);

    act(() => {
      api.addMeasure(1).select(1).addNote('G4', 'whole');
      api.addMeasure(4).select(4).addNote('F4', 'whole');
    });

    const score = reopened(api);
    expect(contentOf(score)).toEqual(contentOf(api.getScore()));
    expect(score.repeatSigns).toEqual([start(0), end(2), start(3), end(5)]);
    expect(playedMeasures(score)).toEqual([0, 1, 2, 0, 1, 2, 3, 4, 5, 3, 4, 5]);
  });
});
