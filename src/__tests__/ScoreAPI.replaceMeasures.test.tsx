import { renderHook, act } from '@testing-library/react';
import { useScoreAPI } from '../hooks/api';
import { ScoreProvider } from '../context/ScoreContext';
import { ThemeProvider } from '../context/ThemeContext';
import { DEFAULT_RIFF_CONFIG, Measure, Score } from '../types';
import type { Result } from '../api.types';

const whole = (id: string, pitch: string | null): Measure => ({
  id,
  events: [
    {
      id: `${id}-e`,
      duration: 'whole',
      dotted: false,
      ...(pitch ? {} : { isRest: true }),
      notes: [{ id: `${id}-e-n`, pitch, ...(pitch ? {} : { isRest: true }) }],
    },
  ],
});

/** A melody over an empty left hand, with supplied harmony. */
const leadSheet = (): Score => ({
  title: 'Lead sheet',
  timeSignature: '4/4',
  keySignature: 'C',
  bpm: 100,
  staves: [
    {
      id: 'melody',
      clef: 'treble',
      keySignature: 'C',
      measures: [whole('mel-1', 'E4'), whole('mel-2', 'D4')],
    },
    {
      id: 'left',
      clef: 'bass',
      keySignature: 'C',
      measures: [whole('left-1', null), whole('left-2', null)],
    },
  ],
  chordTrack: [
    { id: 'c1', measure: 0, quant: 0, symbol: 'C' },
    { id: 'c2', measure: 1, quant: 0, symbol: 'G' },
  ],
});

const accompaniment = (): Measure[] => [
  { ...whole('left-1', 'C3'), events: whole('acc-1', 'C3').events },
  { ...whole('left-2', 'G2'), events: whole('acc-2', 'G2').events },
];

const setup = () => {
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <ThemeProvider>
      <ScoreProvider initialScore={leadSheet()}>{children}</ScoreProvider>
    </ThemeProvider>
  );
  const { result } = renderHook(
    () => useScoreAPI({ instanceId: 'replace', config: DEFAULT_RIFF_CONFIG }),
    { wrapper }
  );
  return () => result.current;
};

const leftHand = (score: Score) =>
  score.staves[1].measures.map((m) => m.events.map((e) => e.notes[0].pitch));

describe('ScoreAPI replaceMeasures', () => {
  let error: jest.SpyInstance;
  beforeEach(() => {
    error = jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => error.mockRestore());

  it('replaces the measures and leaves the melody and harmony alone', () => {
    const api = setup();
    const before = api().getScore();
    const baseRevision = api().getRevision();

    act(() => {
      api().replaceMeasures({
        staffIndex: 1,
        measureIndex: 0,
        measures: accompaniment(),
        baseRevision,
      });
    });

    const after = api().getScore();
    expect(api().result).toMatchObject({
      ok: true,
      method: 'replaceMeasures',
      message: 'Replaced 2 measures',
      details: { staffIndex: 1, measureIndex: 0, count: 2, revision: baseRevision + 1 },
    });
    expect(leftHand(after)).toEqual([['C3'], ['G2']]);
    expect(after.staves[0]).toBe(before.staves[0]);
    expect(after.chordTrack).toBe(before.chordTrack);
    expect(api().getRevision()).toBe(baseRevision + 1);
  });

  it('is one undo step, and redo brings the same music back', () => {
    const api = setup();
    const before = api().getScore();

    act(() => {
      api().replaceMeasures({ staffIndex: 1, measureIndex: 0, measures: accompaniment() });
    });
    const replaced = api().getScore();

    act(() => {
      api().undo();
    });
    expect(api().getScore().staves).toEqual(before.staves);
    expect(api().getScore().chordTrack).toEqual(before.chordTrack);

    act(() => {
      api().redo();
    });
    expect(api().getScore()).toEqual(replaced);

    act(() => {
      api().undo().undo(); // nothing further back than the one step
    });
    expect(api().getScore().staves).toEqual(before.staves);
  });

  it('refuses a replacement prepared against an older revision and changes nothing', () => {
    const api = setup();
    const baseRevision = api().getRevision();
    const reported: Result[] = [];

    act(() => {
      api().setBpm(140); // the score moves on while the replacement is being prepared
    });
    const moved = api().getScore();
    act(() => {
      api().on('error', (result) => reported.push(result));
      api().replaceMeasures({
        staffIndex: 1,
        measureIndex: 0,
        measures: accompaniment(),
        baseRevision,
      });
    });

    expect(api().result).toMatchObject({
      ok: false,
      code: 'STALE_REVISION',
      details: { baseRevision, revision: baseRevision + 1 },
    });
    expect(reported.map((r) => r.code)).toEqual(['STALE_REVISION']);
    expect(api().getScore()).toBe(moved);

    act(() => {
      api().undo(); // history still ends at the bpm change
    });
    expect(api().getScore().bpm).toBe(100);
  });

  it('treats an undo as a change: work prepared before it is stale', () => {
    const api = setup();
    act(() => {
      api().setBpm(140);
    });
    const baseRevision = api().getRevision();
    act(() => {
      api().undo();
      api().replaceMeasures({
        staffIndex: 1,
        measureIndex: 0,
        measures: accompaniment(),
        baseRevision,
      });
    });
    expect(api().result.code).toBe('STALE_REVISION');
  });

  it.each([
    ['a staff that does not exist', { staffIndex: 4, measureIndex: 0 }, 'INVALID_STAFF'],
    ['a range past the end', { staffIndex: 1, measureIndex: 1 }, 'INVALID_MEASURE_INDEX'],
    ['a fractional index', { staffIndex: 1, measureIndex: 0.5 }, 'INVALID_MEASURE_INDEX'],
  ])('refuses %s', (_name, target, code) => {
    const api = setup();
    const before = api().getScore();
    act(() => {
      api().replaceMeasures({ ...target, measures: accompaniment() });
    });
    expect(api().result).toMatchObject({ ok: false, code });
    expect(api().getScore()).toBe(before);
  });

  it('refuses the whole replacement when any measure is invalid, listing every problem', () => {
    const api = setup();
    const before = api().getScore();
    const measures = accompaniment();
    measures[1].events[0].notes[0].pitch = 'H2';
    measures[0].events[0].id = 'mel-1-e'; // collides with the melody

    act(() => {
      api().replaceMeasures({ staffIndex: 1, measureIndex: 0, measures });
    });

    expect(api().result).toMatchObject({
      ok: false,
      code: 'INVALID_MEASURE_CONTENT',
      details: {
        errors: [
          { staffIndex: 1, measureIndex: 0, reason: 'event id "mel-1-e" is already in use' },
          { staffIndex: 1, measureIndex: 1, reason: 'note "acc-2-e-n" has invalid pitch "H2"' },
        ],
      },
    });
    expect(api().getScore()).toBe(before);
    expect(api().getRevision()).toBe(0);
  });

  it('drops a selection that pointed into the replaced measures, in the same turn', () => {
    const api = setup();
    act(() => {
      api().select(1, 1, 0, 0); // second measure of the left hand
    });
    expect(api().getSelection()).toMatchObject({ staffIndex: 1, eventId: 'left-2-e' });

    let during = api().getSelection();
    act(() => {
      during = api()
        .replaceMeasures({ staffIndex: 1, measureIndex: 0, measures: accompaniment() })
        .getSelection();
    });
    expect(during.eventId).toBeNull();
    expect(during.selectedNotes).toEqual([]);
  });

  it('keeps a selection elsewhere in the score', () => {
    const api = setup();
    act(() => {
      api().select(0, 0, 0, 0);
      api().replaceMeasures({ staffIndex: 1, measureIndex: 0, measures: accompaniment() });
    });
    expect(api().getSelection()).toMatchObject({ staffIndex: 0, eventId: 'mel-1-e' });
  });

  it('joins an open transaction as part of its single undo step', () => {
    const api = setup();
    const before = api().getScore();
    act(() => {
      api()
        .beginTransaction()
        .replaceMeasures({ staffIndex: 1, measureIndex: 0, measures: accompaniment().slice(0, 1) })
        .setBpm(72)
        .commitTransaction('Arrange');
    });
    expect(leftHand(api().getScore())).toEqual([['C3'], [null]]);

    act(() => {
      api().undo();
    });
    expect(api().getScore().staves).toEqual(before.staves);
    expect(api().getScore().bpm).toBe(100);
  });
});
