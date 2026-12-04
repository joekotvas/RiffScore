/**
 * addNote / addRest take a note value by name. A name the editor does not know must be refused
 * before anything changes: stored as written it has no length, and the score can no longer be
 * exported. Both methods share setDuration's vocabulary.
 */
import { renderHook, act } from '@testing-library/react';
import { useScoreAPI } from '../hooks/api';
import { ScoreProvider } from '../context/ScoreContext';
import { ThemeProvider } from '../context/ThemeContext';
import { DEFAULT_RIFF_CONFIG, Score } from '../types';
import { getNoteDuration } from '../utils/core';
import { parseDuration } from '../utils/validation';

const setup = () => {
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <ThemeProvider>
      <ScoreProvider>{children}</ScoreProvider>
    </ThemeProvider>
  );
  const { result } = renderHook(
    () => useScoreAPI({ instanceId: 'entry-duration', config: DEFAULT_RIFF_CONFIG }),
    { wrapper }
  );
  act(() => {
    result.current.reset('treble', 2).select(0);
  });
  return () => result.current;
};

const durations = (score: Score) =>
  score.staves[0].measures.map((m) => m.events.map((e) => e.duration));

/** Total length of everything on the staff, in quants (64 to the whole note). */
const totalQuants = (score: Score) =>
  score.staves[0].measures
    .flatMap((m) => m.events)
    .reduce((sum, e) => sum + getNoteDuration(e.duration, e.dotted, e.tuplet), 0);

const CANONICAL: [string, number][] = [
  ['whole', 64],
  ['half', 32],
  ['quarter', 16],
  ['eighth', 8],
  ['sixteenth', 4],
  ['thirtysecond', 2],
  ['sixtyfourth', 1],
];

describe('ScoreAPI entry durations', () => {
  let error: jest.SpyInstance;
  beforeEach(() => {
    error = jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => error.mockRestore());

  describe.each([
    [
      'addNote',
      (api: ReturnType<ReturnType<typeof setup>>, d: string, mode?: 'insert') =>
        api.addNote('C4', d, false, mode ? { mode } : undefined),
    ],
    [
      'addRest',
      (api: ReturnType<ReturnType<typeof setup>>, d: string, mode?: 'insert') =>
        api.addRest(d, false, mode ? { mode } : undefined),
    ],
  ] as const)('%s', (method, add) => {
    it.each(['banana', '', '  ', 'constructor', '__proto__', '3n', 'quarter.'])(
      'refuses %j and changes nothing',
      (bad) => {
        const api = setup();
        const score = api().getScore();
        const selection = api().getSelection();
        const revision = api().getRevision();

        act(() => {
          add(api(), bad);
        });

        expect(api().result).toMatchObject({
          ok: false,
          method,
          code: 'INVALID_DURATION',
          details: { duration: bad },
        });
        expect(api().getScore()).toBe(score);
        expect(api().getSelection()).toEqual(selection);
        expect(api().getRevision()).toBe(revision);
      }
    );

    it('refuses a value that is not a string', () => {
      const api = setup();
      const score = api().getScore();
      act(() => {
        add(api(), 4 as unknown as string);
      });
      expect(api().result).toMatchObject({ ok: false, code: 'INVALID_DURATION' });
      expect(api().getScore()).toBe(score);
    });

    it('refuses in insert mode as well', () => {
      const api = setup();
      act(() => {
        api().addNote('E4', 'quarter');
      });
      const score = api().getScore();
      act(() => {
        add(api().select(0), 'banana', 'insert');
      });
      expect(api().result).toMatchObject({ ok: false, code: 'INVALID_DURATION' });
      expect(api().getScore()).toBe(score);
    });

    it('leaves history alone: undo still reverts the entry before it', () => {
      const api = setup();
      const empty = durations(api().getScore());
      act(() => {
        api().addNote('E4', 'quarter');
        add(api(), 'banana');
        api().undo();
      });
      expect(durations(api().getScore())).toEqual(empty);
    });

    it('refuses inside a transaction without spoiling the rest of it', () => {
      const api = setup();
      act(() => {
        api().beginTransaction();
        api().addNote('E4', 'quarter');
        add(api(), 'banana');
        expect(api().result).toMatchObject({ ok: false, code: 'INVALID_DURATION' });
        api().addNote('F4', 'half');
        api().commitTransaction();
      });
      expect(durations(api().getScore())[0]).toEqual(['quarter', 'half']);

      act(() => {
        api().undo();
      });
      expect(durations(api().getScore())[0]).toEqual([]);
    });

    it.each(CANONICAL)('stores %s at its own length', (name, quants) => {
      const api = setup();
      act(() => {
        add(api(), name);
      });
      expect(api().result.ok).toBe(true);
      expect(durations(api().getScore())[0]).toEqual([name]);
      expect(totalQuants(api().getScore())).toBe(quants);
    });

    it.each(CANONICAL.slice(0, 6))(
      'stores a dotted %s at one and a half times its length',
      (name, quants) => {
        const api = setup();
        act(() => {
          if (method === 'addNote') api().addNote('C4', name, true);
          else api().addRest(name, true);
        });
        expect(api().result.ok).toBe(true);
        expect(totalQuants(api().getScore())).toBe(quants * 1.5);
      }
    );

    it('keeps the full length when the value runs over the barline', () => {
      const api = setup();
      act(() => {
        api().addNote('E4', 'half');
        add(api(), 'whole');
      });
      expect(api().result.ok).toBe(true);
      expect(totalQuants(api().getScore())).toBe(32 + 64);
    });

    it('stores shorthand under its canonical name', () => {
      const api = setup();
      act(() => {
        add(api(), '16th');
        add(api(), ' Q ');
        add(api(), '8n');
      });
      expect(durations(api().getScore())[0]).toEqual(['sixteenth', 'quarter', 'eighth']);
      expect(api().result.details).toMatchObject({ duration: 'eighth' });
    });

    it('leaves the score exportable after a refusal', () => {
      const api = setup();
      act(() => {
        api().addNote('E4', 'quarter');
        add(api(), 'banana');
      });
      let xml = '';
      let abc = '';
      act(() => {
        xml = api().export('musicxml');
        abc = api().export('abc');
      });
      expect(api().result.ok).toBe(true);
      expect(xml).toContain('<step>E</step>');
      expect(abc).toContain('E ');
    });
  });

  it('refuses an unknown duration even when the target is a tuplet member', () => {
    const api = setup();
    act(() => {
      api().addNote('C4', 'eighth').addNote('D4', 'eighth').addNote('E4', 'eighth');
    });
    act(() => {
      api().select(0, 0, 0, 0);
      api().makeTuplet(3, 2);
    });
    expect(api().getScore().staves[0].measures[0].events[0].tuplet).toBeDefined();
    const score = api().getScore();
    act(() => {
      api().select(0, 0, 0).addNote('G4', 'banana');
    });
    expect(api().result).toMatchObject({ ok: false, code: 'INVALID_DURATION' });
    expect(api().getScore()).toBe(score);
  });

  it('setDuration accepts everything the entry methods accept', () => {
    const names = [
      'whole',
      'half',
      'quarter',
      'eighth',
      'sixteenth',
      'thirtysecond',
      'sixtyfourth',
    ];
    names.forEach((name) => expect(parseDuration(name)).toBe(name));

    const api = setup();
    act(() => {
      api().addNote('C4', 'quarter').select(0, 0, 0).setDuration('sixtyfourth');
    });
    expect(api().result.ok).toBe(true);
    expect(durations(api().getScore())[0]).toEqual(['sixtyfourth']);

    act(() => {
      api().setDuration('banana');
    });
    expect(api().result).toMatchObject({ ok: false, code: 'INVALID_DURATION' });
  });
});
