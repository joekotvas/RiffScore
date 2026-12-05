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
import { validateScore } from '../utils/validation';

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

    it.each(CANONICAL)('stores a dotted %s at one and a half times its length', (name, quants) => {
      const api = setup();
      act(() => {
        if (method === 'addNote') api().addNote('C4', name, true);
        else api().addRest(name, true);
      });
      expect(api().result.ok).toBe(true);
      expect(totalQuants(api().getScore())).toBe(quants * 1.5);
    });

    it('keeps the full length when the value runs over the barline', () => {
      const api = setup();
      act(() => {
        api().addNote('E4', 'half');
        add(api(), 'whole');
      });
      expect(api().result.ok).toBe(true);
      expect(totalQuants(api().getScore())).toBe(32 + 64);
    });

    it('keeps the full length when what is left after the barline is not one note value', () => {
      const api = setup();
      act(() => {
        // 24 quants of room: the whole note leaves 40 for the next bar, a half tied to an eighth.
        api().addRest('half').addRest('eighth');
        add(api(), 'whole');
      });
      expect(api().result.ok).toBe(true);
      expect(totalQuants(api().getScore())).toBe(32 + 8 + 64);
      expect(durations(api().getScore())[1]).toEqual(['half', 'eighth']);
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

  describe('setDuration', () => {
    const SPELLINGS: [string, string][] = [
      ...CANONICAL.map(([name]): [string, string] => [name, name]),
      ['w', 'whole'],
      ['h', 'half'],
      ['q', 'quarter'],
      ['8n', 'eighth'],
      ['16th', 'sixteenth'],
      ['32nd', 'thirtysecond'],
      ['64n', 'sixtyfourth'],
      [' Quarter ', 'quarter'],
    ];

    it.each(SPELLINGS)('takes %j and stores %s', (spelling, canonical) => {
      const api = setup();
      act(() => {
        api().addNote('C4', 'sixtyfourth');
      });
      act(() => {
        api().select(0, 0, 0).setDuration(spelling);
      });
      expect(api().result).toMatchObject({ ok: true, details: { duration: canonical } });
      expect(durations(api().getScore())[0]).toEqual([canonical]);
    });

    it('refuses what the entry methods refuse', () => {
      const api = setup();
      act(() => {
        api().addNote('C4', 'quarter').select(0, 0, 0).setDuration('banana');
      });
      expect(api().result).toMatchObject({ ok: false, code: 'INVALID_DURATION' });
      expect(durations(api().getScore())[0]).toEqual(['quarter']);
    });

    it('sees the note added earlier in the same chain when it checks the bar', () => {
      const api = setup();
      act(() => {
        // One tick: the render-time copy of the score does not have the two notes yet.
        api().addNote('C4', 'quarter').addNote('D4', 'half').select(0, 0, 0).setDuration('whole');
      });
      expect(api().result).toMatchObject({ ok: false, code: 'DURATION_OVERFLOW' });
      expect(durations(api().getScore())[0]).toEqual(['quarter', 'half']);
    });
  });

  describe('updateEvent', () => {
    it('refuses an unknown duration instead of storing it', () => {
      const api = setup();
      act(() => {
        api().addNote('C4', 'quarter').select(0, 0, 0).updateEvent({ duration: 'banana' });
      });
      expect(api().result).toMatchObject({ ok: false, code: 'INVALID_DURATION' });
      expect(durations(api().getScore())[0]).toEqual(['quarter']);
      let xml = '';
      act(() => {
        xml = api().export('musicxml');
      });
      expect(xml).toContain('<type>quarter</type>');
    });

    it('stores shorthand under its canonical name', () => {
      const api = setup();
      act(() => {
        api().addNote('C4', 'quarter').select(0, 0, 0).updateEvent({ duration: 'h' });
      });
      expect(api().result.ok).toBe(true);
      expect(durations(api().getScore())[0]).toEqual(['half']);
    });

    it('refuses a duration that is not a string', () => {
      const api = setup();
      act(() => {
        api()
          .addNote('C4', 'quarter')
          .select(0, 0, 0)
          .updateEvent({ duration: 42 as unknown as string });
      });
      expect(api().result).toMatchObject({ ok: false, code: 'INVALID_DURATION' });
      expect(durations(api().getScore())[0]).toEqual(['quarter']);
    });
  });

  describe('updateEvent with props that would leave an event the editor cannot hold', () => {
    const BAD: [string, unknown, string][] = [
      ['no notes', { notes: [] }, 'has no notes and is not a rest'],
      ['notes that are not a list', { notes: null }, 'notes must be an array'],
      ['a tuplet in words', { tuplet: 'triplet' }, 'tuplet must be an object'],
      [
        'a tuplet of nothing',
        { tuplet: { ratio: [0, 0], groupSize: 0, position: 9 } },
        'tuplet.ratio must be two positive whole numbers',
      ],
      [
        'a pitch that is a number',
        { notes: [{ id: 'n', pitch: 60 }] },
        'notes[0].pitch must be a string such as "C4"',
      ],
    ];

    it.each(BAD)('refuses %s and changes nothing', (_name, props, reason) => {
      const api = setup();
      act(() => {
        api().addNote('C4', 'quarter');
      });
      const score = api().getScore();
      act(() => {
        api()
          .select(0, 0, 0)
          .updateEvent(props as never);
      });
      expect(api().result).toMatchObject({
        ok: false,
        method: 'updateEvent',
        code: 'INVALID_EVENT',
        message: `Invalid event: ${reason}`,
      });
      expect(api().getScore()).toBe(score);
    });

    it.each([null, undefined, 'dotted', 42])('refuses props of %j without throwing', (props) => {
      const api = setup();
      act(() => {
        api().addNote('C4', 'quarter');
      });
      const score = api().getScore();
      expect(() =>
        act(() => {
          api()
            .select(0, 0, 0)
            .updateEvent(props as never);
        })
      ).not.toThrow();
      expect(api().result).toMatchObject({ ok: false, code: 'INVALID_EVENT' });
      expect(api().getScore()).toBe(score);
    });

    it('still takes the props it is for', () => {
      const api = setup();
      act(() => {
        api().addNote('C4', 'quarter').select(0, 0, 0).updateEvent({ dotted: true });
      });
      expect(api().result.ok).toBe(true);
      expect(api().getScore().staves[0].measures[0].events[0].dotted).toBe(true);
    });

    it.each([
      ['yes', true],
      [1, true],
      [0, false],
      [null, false],
    ])('stores a dot given as %p as %p, never as it came', (given, stored) => {
      const api = setup();
      act(() => {
        api()
          .addNote('C4', 'quarter')
          .select(0, 0, 0)
          .updateEvent({ dotted: given as never });
      });
      expect(api().result.ok).toBe(true);
      expect(api().getScore().staves[0].measures[0].events[0].dotted).toBe(stored);
    });
  });

  describe('setDuration', () => {
    it.each([
      ['yes', true],
      [0, false],
    ])('stores a dot given as %p as %p', (given, stored) => {
      const api = setup();
      act(() => {
        api()
          .addNote('C4', 'quarter')
          .select(0, 0, 0)
          .setDuration('half', given as never);
      });
      expect(api().result.ok).toBe(true);
      expect(api().getScore().staves[0].measures[0].events[0]).toMatchObject({
        duration: 'half',
        dotted: stored,
      });
    });
  });

  describe('a pitch with no octave', () => {
    it.each(['C', 'Bb', 'F#'])('%s is refused by addNote: it names no note to play', (pitch) => {
      const api = setup();
      const score = api().getScore();
      act(() => {
        api().addNote(pitch, 'quarter');
      });
      expect(api().result).toMatchObject({ ok: false, code: 'INVALID_PITCH' });
      expect(api().getScore()).toBe(score);
    });
  });

  describe('values no string conversion can show', () => {
    const HOSTILE: [string, unknown][] = [
      ['an object with no prototype', Object.create(null)],
      ['a symbol', Symbol('quarter')],
      [
        'an object whose toString throws',
        {
          toString() {
            throw new Error('no');
          },
        },
      ],
    ];

    it.each(HOSTILE)('%s is refused by every method, not thrown', (_name, value) => {
      const api = setup();
      act(() => {
        api().addNote('C4', 'quarter');
      });
      const before = durations(api().getScore());
      const bad = value as string;
      const calls = [
        () => api().addNote('D4', bad),
        () => api().addRest(bad),
        () => api().select(0, 0, 0).setDuration(bad),
        () => api().select(0, 0, 0).updateEvent({ duration: bad }),
      ];
      for (const call of calls) {
        expect(() =>
          act(() => {
            call();
          })
        ).not.toThrow();
        expect(api().result).toMatchObject({ ok: false, code: 'INVALID_DURATION' });
        expect(durations(api().getScore())).toEqual(before);
      }
    });
  });

  describe('a value that runs over the barline', () => {
    const METERS: [string, number][] = [
      ['4/4', 64],
      ['3/4', 48],
      ['6/8', 48],
      ['2/4', 32],
    ];
    /** Every length one event can spell on the 64th grid, plain and dotted. */
    const VALUES = CANONICAL.flatMap(([name, quants]): [string, boolean, number][] =>
      quants > 1
        ? [
            [name, false, quants],
            [name, true, quants * 1.5],
          ]
        : [[name, false, quants]]
    );

    it.each(METERS)(
      'is written at its full length from every position in %s',
      (meter, capacity) => {
        const failures: string[] = [];
        for (const isRest of [false, true]) {
          for (const mode of ['overwrite', 'insert'] as const) {
            for (let offset = 0; offset < capacity; offset++) {
              for (const [name, dotted, quants] of VALUES) {
                const api = setup();
                act(() => {
                  api().setTimeSignature(meter);
                  api().select(0);
                  // Lead in with rests up to the offset, largest values first.
                  let left = offset;
                  for (const [lead, size] of CANONICAL) {
                    while (left >= size) {
                      api().addRest(lead);
                      left -= size;
                    }
                  }
                });
                act(() => {
                  if (isRest) api().addRest(name, dotted, { mode });
                  else api().addNote('C4', name, dotted, { mode });
                });
                const score = api().getScore();
                const total = totalQuants(score);
                const where = `${isRest ? 'rest' : 'note'} ${dotted ? 'dotted ' : ''}${name} at ${offset} (${mode})`;
                if (!api().result.ok) {
                  failures.push(`${where}: refused (${api().result.message})`);
                } else if (total !== offset + quants) {
                  failures.push(`${where}: ${total - offset} quants, expected ${quants}`);
                } else if (!validateScore(score).valid) {
                  failures.push(`${where}: invalid bar`);
                } else if (!isRest) {
                  // One sounding note: every part tied on, except the last.
                  const parts = score.staves[0].measures
                    .flatMap((m) => m.events)
                    .filter((e) => !e.isRest);
                  const ties = parts.map((e) => !!e.notes[0].tied);
                  if (ties.some((tied, i) => tied !== i < parts.length - 1)) {
                    failures.push(`${where}: ties ${JSON.stringify(ties)}`);
                  }
                }
              }
            }
          }
        }
        expect(failures).toEqual([]);
      }
    );

    it('writes the whole remainder over what the next bar already holds', () => {
      const api = setup();
      act(() => {
        // Bar 2 is full of quarter notes; bar 1 has room for a dotted quarter.
        api().select(1);
        api().addNote('G4', 'quarter').addNote('G4', 'quarter');
        api().addNote('G4', 'quarter').addNote('G4', 'quarter');
        api().select(0);
        api().addRest('half').addRest('eighth');
        api().addNote('C4', 'whole');
      });
      expect(api().result.ok).toBe(true);
      const score = api().getScore();
      expect(validateScore(score).valid).toBe(true);
      const [, second] = score.staves[0].measures;
      // A half tied to an eighth of the new note, then what was not written over.
      expect(second.events.slice(0, 2).map((e) => [e.duration, e.notes[0].pitch])).toEqual([
        ['half', 'C4'],
        ['eighth', 'C4'],
      ]);
      expect(second.events.slice(0, 2).map((e) => !!e.notes[0].tied)).toEqual([true, false]);
      const sounding = score.staves[0].measures
        .flatMap((m) => m.events)
        .filter((e) => e.notes[0]?.pitch === 'C4')
        .reduce((sum, e) => sum + getNoteDuration(e.duration, e.dotted, e.tuplet), 0);
      expect(sounding).toBe(64);
    });

    it('carries a value whole into the next bar when this one has no room left', () => {
      const api = setup();
      act(() => {
        api().addNote('D4', 'half').addNote('D4', 'half');
        // Nothing needs splitting: the bar is full, so the dotted sixty-fourth starts the next.
        api().addNote('C4', 'sixtyfourth', true);
      });
      expect(api().result.ok).toBe(true);
      expect(api().getScore().staves[0].measures[1].events).toMatchObject([
        { duration: 'sixtyfourth', dotted: true },
      ]);
    });

    it('writes a dotted whole as one note after a full bar of 3/2', () => {
      const api = setup();
      act(() => {
        api().setTimeSignature('3/2');
        api().select(0);
        api().addNote('D4', 'whole', true);
        api().addNote('C4', 'whole', true);
      });
      expect(api().result.ok).toBe(true);
      expect(api().getScore().staves[0].measures[1].events).toMatchObject([
        { duration: 'whole', dotted: true, notes: [{ pitch: 'C4' }] },
      ]);
    });

    it('splits at the barline of a bar whose tuplets add up a hair off the grid', () => {
      const api = setup();
      const rest = (id: string) => ({
        id,
        duration: 'quarter',
        dotted: false,
        isRest: true,
        notes: [{ id: `${id}n`, pitch: null, isRest: true }],
      });
      const septuplet = Array.from({ length: 7 }, (_, position) => ({
        id: `s${position}`,
        duration: 'eighth',
        dotted: false,
        notes: [{ id: `s${position}n`, pitch: 'E4' }],
        tuplet: { ratio: [7, 4], groupSize: 7, position, baseDuration: 'eighth', id: 'sept' },
      }));
      act(() => {
        const score = api().getScore();
        api().loadScore({
          ...score,
          staves: [
            {
              ...score.staves[0],
              measures: [
                { id: 'm1', events: [...septuplet, rest('r1'), rest('r2')] },
                { id: 'm2', events: [] },
              ],
            },
          ],
        } as never);
      });
      act(() => {
        // After the septuplet, half a bar is left: the whole note is a half tied to a half.
        api().select(0, 0, 7).addNote('C4', 'whole');
      });
      expect(api().result.ok).toBe(true);
      const [first, second] = api().getScore().staves[0].measures;
      expect(first.events.at(-1)).toMatchObject({ duration: 'half', notes: [{ tied: true }] });
      expect(second.events).toMatchObject([{ duration: 'half', notes: [{ pitch: 'C4' }] }]);
    });

    it('counts a bar that tuplets fill a hair short of the grid as full', () => {
      const api = setup();
      const septuplet = (group: string) =>
        Array.from({ length: 7 }, (_, position) => ({
          id: `${group}${position}`,
          duration: 'eighth',
          dotted: false,
          notes: [{ id: `${group}${position}n`, pitch: 'E4' }],
          tuplet: { ratio: [7, 4], groupSize: 7, position, baseDuration: 'eighth', id: group },
        }));
      act(() => {
        const score = api().getScore();
        api().loadScore({
          ...score,
          staves: [
            {
              ...score.staves[0],
              measures: [
                { id: 'm1', events: [...septuplet('a'), ...septuplet('b')] },
                { id: 'm2', events: [] },
              ],
            },
          ],
        } as never);
      });
      act(() => {
        // Append cursor at the end of the first bar: the value starts the next one, unsplit.
        api().select(0, 0, 13).move('right');
        api().addNote('C4', 'sixtyfourth', true);
      });
      expect(api().result).toMatchObject({ ok: true });
      expect(JSON.stringify(api().result.details ?? {})).not.toContain('split');
      const [first, second] = api().getScore().staves[0].measures;
      expect(first.events).toHaveLength(14);
      expect(second.events).toMatchObject([{ duration: 'sixtyfourth', dotted: true }]);
    });

    it('a refusal leaves the cursor, and a transaction the host has open, as they were', () => {
      const api = setup();
      act(() => {
        api().beginTransaction();
        api().addNote('E4', 'quarter');
        // 63 of the bar's 64 quants: a dotted sixty-fourth here would have to be split.
        api().addRest('half').addRest('eighth', true).addRest('thirtysecond', true);
      });
      const selection = api().getSelection();
      act(() => {
        api().addNote('C4', 'sixtyfourth', true);
      });
      expect(api().result).toMatchObject({ ok: false, code: 'ADD_NOTE_FAILED' });
      expect(api().getSelection()).toEqual(selection);
      act(() => {
        api().addNote('F4', 'sixtyfourth');
        api().commitTransaction();
      });
      expect(durations(api().getScore())[0]).toEqual([
        'quarter',
        'half',
        'eighth',
        'thirtysecond',
        'sixtyfourth',
      ]);
    });

    it('refuses a dotted sixty-fourth that would have to be split, and says why', () => {
      const api = setup();
      act(() => {
        // 63 of the bar's 64 quants.
        api().addRest('half', true).addRest('eighth', true).addRest('thirtysecond', true);
      });
      const before = durations(api().getScore());
      act(() => {
        api().addNote('C4', 'sixtyfourth', true);
      });
      expect(api().result).toMatchObject({ ok: false, code: 'ADD_NOTE_FAILED' });
      expect(api().result.message).toContain('shorter than a sixty-fourth');
      expect(durations(api().getScore())).toEqual(before);
    });
  });

  describe('the other arguments', () => {
    it('treats an unknown mode as overwrite rather than over-filling the bar', () => {
      const api = setup();
      act(() => {
        api().addNote('C4', 'whole').select(0, 0, 0);
        api().addNote('D4', 'quarter', false, { mode: 'banana' as never });
      });
      expect(validateScore(api().getScore()).valid).toBe(true);
      expect(totalQuants(api().getScore())).toBeLessThanOrEqual(64);
    });

    it('stores dotted as a boolean whatever truthy thing it is given', () => {
      const api = setup();
      act(() => {
        api().addNote('C4', 'quarter', 'yes' as never);
        api().addRest('eighth', 0 as never);
      });
      expect(
        api()
          .getScore()
          .staves[0].measures[0].events.map((e) => e.dotted)
      ).toEqual([true, false]);
    });

    it('a refusal followed by rollbackTransaction restores what the transaction began with', () => {
      const api = setup();
      const empty = durations(api().getScore());
      act(() => {
        api().beginTransaction();
        api().addNote('E4', 'quarter');
        api().addNote('F4', 'banana');
        api().rollbackTransaction();
      });
      expect(durations(api().getScore())).toEqual(empty);
    });
  });
});
