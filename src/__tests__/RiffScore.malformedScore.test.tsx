/* eslint-disable testing-library/no-node-access -- The contract is that the score's SVG is still mounted; it is found by element, as it has no role of its own. */
/**
 * A malformed score offered to a mounted editor is refused and the editor carries on: the score,
 * the selection and the history are as they were, and nothing is unmounted.
 */
import React from 'react';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { RiffScore } from '../RiffScore';
import type { MusicEditorAPI } from '../api.types';
import { useScoreAPI } from '../hooks/api';
import { ScoreProvider } from '../context/ScoreContext';
import { ThemeProvider } from '../context/ThemeContext';
import { DEFAULT_RIFF_CONFIG } from '../types';
import { JUNK, event, mutate, paged, pathsOf, sound } from './helpers/scoreSweep';

jest.mock('../hooks/audio/useMIDI', () => ({ useMIDI: () => ({ midiStatus: {} }) }));
jest.mock('../engines/toneEngine', () => ({
  ...jest.requireActual('../engines/toneEngine'),
  playNote: jest.fn(),
}));

const ui = { showToolbar: false, showFooter: false, scale: 1 };

const mount = (id: string, score: unknown = sound()) => {
  const view = render(<RiffScore id={id} config={{ score: score as never, ui }} />);
  return { ...view, api: window.riffScore.get(id) as MusicEditorAPI };
};

const firstBar = (api: MusicEditorAPI) =>
  api.getScore().staves[0].measures[0].events.map((e) => e.notes.map((n) => n.pitch));

const MALFORMED: [string, unknown, string][] = [
  ['a staff with no measures', { staves: [{}] }, 'staves[0].measures must be an array'],
  [
    'a measure with no events',
    { staves: [{ id: 's', clef: 'treble', measures: [{ id: 'm', events: null }] }] },
    'staves[0].measures[0].events must be an array',
  ],
  [
    'an event with no notes array',
    {
      staves: [
        {
          id: 's',
          clef: 'treble',
          measures: [{ id: 'm', events: [{ id: 'e', duration: 'quarter', notes: null }] }],
        },
      ],
    },
    'staves[0].measures[0].events[0] notes must be an array',
  ],
  ['a staff that is null', { staves: [null] }, 'staves[0] must be an object'],
];

describe('a malformed score offered to a mounted editor', () => {
  let error: jest.SpyInstance;
  let warn: jest.SpyInstance;
  beforeEach(() => {
    error = jest.spyOn(console, 'error').mockImplementation(() => {});
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    error.mockRestore();
    warn.mockRestore();
  });

  describe.each(MALFORMED)('%s', (_name, bad, reason) => {
    it('loadScore refuses it and leaves the editor as it was', () => {
      const { api, container } = mount('refuse-load');
      act(() => {
        api.select(0, 0, 0, 0);
      });
      const score = api.getScore();
      const selection = api.getSelection();
      const revision = api.getRevision();

      act(() => {
        api.loadScore(bad as never);
      });

      expect(api.result).toMatchObject({
        ok: false,
        method: 'loadScore',
        code: 'INVALID_SCORE',
        message: `Cannot load score: ${reason}`,
      });
      expect(api.getScore()).toBe(score);
      expect(api.getSelection()).toEqual(selection);
      expect(api.getRevision()).toBe(revision);
      expect(container.querySelector('svg')).not.toBeNull();
    });

    it('import refuses it the same way', () => {
      const { api, container } = mount('refuse-import');
      const score = api.getScore();

      act(() => {
        api.import('json', JSON.stringify(bad));
      });

      expect(api.result).toMatchObject({ ok: false, method: 'import', code: 'IMPORT_FAILED' });
      expect(api.result.message).toContain(reason);
      expect(api.getScore()).toBe(score);
      expect(container.querySelector('svg')).not.toBeNull();
    });

    it('a later edit and its undo still work', () => {
      const { api } = mount('refuse-then-edit');
      const before = firstBar(api);
      act(() => {
        api.loadScore(bad as never);
        api.select(0, 0, 0, 0).setPitch('E5');
      });
      expect(firstBar(api)[0][0]).toBe('E5');
      act(() => {
        api.undo();
      });
      expect(firstBar(api)).toEqual(before);
    });

    it('as config.score it is set aside for the default staves', () => {
      const { api, container } = mount('refuse-config', bad);
      expect(api.getScore().staves.length).toBeGreaterThan(0);
      expect(api.getScore().staves[0].measures.length).toBeGreaterThan(0);
      expect(container.querySelector('svg')).not.toBeNull();
      expect(warn.mock.calls.flat().join(' ')).toContain(reason);
    });
  });

  it.each([
    ['a score as a host writes it', sound],
    ['a score as the editor saves it, stamped and in page view', paged],
  ])('whatever junk is swapped into %s, the editor refuses it or draws it', (_name, fixture) => {
    const { api, container } = mount('sweep');
    let refused = 0;
    let drawn = 0;
    for (const path of pathsOf(fixture())) {
      for (const junk of JUNK) {
        const mutant = mutate(fixture(), path, junk);
        const where = `${path.join('.')} = ${JSON.stringify(junk)}`;
        const before = api.getScore();
        try {
          act(() => {
            api.loadScore(mutant as never);
          });
        } catch (e) {
          throw new Error(`loadScore threw for ${where}: ${(e as Error).message}`);
        }
        if (api.result.ok) drawn++;
        else {
          refused++;
          if (api.getScore() !== before) throw new Error(`refused but changed: ${where}`);
        }
        if (!container.querySelector('svg')) throw new Error(`editor gone after ${where}`);
      }
    }
    expect(refused).toBeGreaterThan(100);
    expect(drawn).toBeGreaterThan(100);
  });

  it('opens again a score the editor itself saved with an odd pitch and an odd meter', () => {
    const { api, container } = mount('own-save');
    let saved = '';
    act(() => {
      // Both are stored as given by the setters; the save must not become a file nothing opens.
      api.select(0, 0, 0, 0).setPitch('H4');
      api.setTimeSignature('3+2/8');
    });
    act(() => {
      saved = api.export('json');
    });
    const stored = JSON.parse(saved);
    expect(stored.timeSignature).toBe('3+2/8');
    expect(JSON.stringify(stored)).toContain('"H4"');

    act(() => {
      api.reset('treble', 1).import('json', saved);
    });
    expect(api.result).toMatchObject({ ok: true, method: 'import' });
    expect(JSON.stringify(api.result.details)).toContain('pitch \\"H4\\" is not a note');
    expect(api.getScore().timeSignature).toBe('3+2/8');
    expect(container.querySelector('svg')).not.toBeNull();
  });

  describe('page view', () => {
    const unequal = () => {
      const score = sound();
      score.staves[1].measures.pop();
      return score;
    };

    it('draws staves of different lengths, which load so that they can be fixed', () => {
      const { api, container } = mount('page-unequal');
      act(() => {
        api.loadScore(unequal());
      });
      expect(api.result).toMatchObject({ ok: true, code: 'SCORE_VALIDATION_WARNINGS' });
      act(() => {
        api.setViewMode('page');
      });
      expect(container.querySelector('svg')).not.toBeNull();
      act(() => {
        api.loadScore({ ...unequal(), layout: { viewMode: 'page' } } as never);
      });
      expect(container.querySelector('svg')).not.toBeNull();
      expect(api.getScore().staves.map((staff) => staff.measures.length)).toEqual([2, 1]);
    });

    it('opens a score whose layout names only the view', () => {
      const { api, container } = mount('page-partial');
      act(() => {
        api.loadScore({ ...sound(), layout: { viewMode: 'page' } } as never);
      });
      expect(api.result.ok).toBe(true);
      expect(api.getViewMode()).toBe('page');
      expect(api.getScore().layout).toMatchObject({ pageSize: 'letter', margins: 'normal' });
      expect(container.querySelector('svg')).not.toBeNull();
    });

    it('imports one as JSON too', () => {
      const { api, container } = mount('page-partial-import');
      act(() => {
        api.import('json', JSON.stringify({ ...sound(), layout: { viewMode: 'page' } }));
      });
      expect(api.result.ok).toBe(true);
      expect(api.getViewMode()).toBe('page');
      expect(api.getScore().layout).toMatchObject({ pageSize: 'letter', staffSize: 60 });
      expect(container.querySelector('svg')).not.toBeNull();
    });

    it('takes a layout field named as undefined for one left out', () => {
      const { api, container } = mount('page-undefined');
      act(() => {
        api.loadScore({
          ...sound(),
          layout: { viewMode: 'page', pageSize: undefined, margins: undefined },
        } as never);
      });
      expect(api.result.ok).toBe(true);
      expect(api.getScore().layout).toMatchObject({
        viewMode: 'page',
        pageSize: 'letter',
        margins: 'normal',
      });
      expect(container.querySelector('svg')).not.toBeNull();
    });

    it('keeps the page the editor is set to for the fields such a layout leaves out', () => {
      const { api, container } = mount('page-partial-kept');
      act(() => {
        api.setLayoutConfig({ pageSize: 'a4', margins: 'wide' });
      });
      act(() => {
        api.loadScore({ ...sound(), layout: { viewMode: 'page', margins: 'narrow' } } as never);
      });
      expect(api.result.ok).toBe(true);
      // What the score names wins; what it leaves out stays as the editor had it.
      expect(api.getScore().layout).toMatchObject({
        viewMode: 'page',
        margins: 'narrow',
        pageSize: 'a4',
      });
      expect(container.querySelector('svg')).not.toBeNull();
    });
  });

  it('Escape works on a note in a bar only the lower staff has', () => {
    const { api } = mount('escape-lower');
    const score = sound();
    score.staves[0].measures.pop();
    score.staves[1].measures[1].events = [event('l2a', 'whole', ['G2', 'B2'])];
    act(() => {
      api.loadScore(score);
    });
    act(() => {
      api.select(1, 1, 0, 0);
    });
    const canvas = screen.getByRole('application');
    act(() => {
      canvas.focus();
    });
    // The first Escape widens one note of a chord to the whole chord.
    expect(() => fireEvent.keyDown(canvas, { key: 'Escape' })).not.toThrow();
    const selection = api.getSelection();
    expect(selection).toMatchObject({ staffIndex: 1, measureIndex: 1, eventId: 'l2a' });
    expect(selection.selectedNotes).toHaveLength(2);
  });

  describe('as config.score', () => {
    const { staves, chordTrack } = sound();
    const upperBar = (api: MusicEditorAPI) => api.getScore().staves[0].measures[0].events.length;

    it.each([
      ['a chord track of nulls', { chordTrack: [null] }],
      ['a chord track that is not a list', { chordTrack: {} }],
      ['a chord with no beat', { chordTrack: [{ measure: 0, quant: 'x', symbol: 'C' }] }],
      ['a meter that is not one', { timeSignature: 'banana' }],
      ['a meter that is a number', { timeSignature: 42 }],
      ['a key every object answers to', { keySignature: 'constructor' }],
      ['a tempo in words', { bpm: 'fast' }],
      ['a title that is an object', { title: {} }],
    ])('%s is set aside and the staves are kept', (_name, header) => {
      const { title, timeSignature, keySignature, bpm } = sound();
      const expected = { title, timeSignature, keySignature, bpm, chordTrack };
      const { api, container } = mount('config-header', { ...expected, staves, ...header });
      expect(container.querySelector('svg')).not.toBeNull();
      expect(upperBar(api)).toBe(5);
      expect(warn.mock.calls.flat().join(' ')).toContain('config.score ignored');
      // Only the field that is wrong is set aside; it reads as the default.
      const fallback = { title: 'Untitled', timeSignature: '4/4', keySignature: 'C', bpm: 120 };
      const [field] = Object.keys(header) as (keyof typeof expected)[];
      const score = api.getScore();
      for (const name of Object.keys(expected) as (keyof typeof expected)[]) {
        if (name !== field) expect(score[name]).toEqual(expected[name]);
      }
      if (field === 'chordTrack') expect(score.chordTrack ?? []).toEqual([]);
      else expect(score[field]).toBe(fallback[field]);
    });

    it('bad staves are set aside and the header is kept over generated ones', () => {
      const { title, timeSignature, keySignature, bpm } = sound();
      const { api, container } = mount('config-bad-staves', {
        title,
        timeSignature,
        keySignature,
        bpm,
        chordTrack,
        staves: [{ measures: [{ id: 'm', events: null }] }],
      });
      expect(container.querySelector('svg')).not.toBeNull();
      expect(api.getScore()).toMatchObject({ title, timeSignature, keySignature, bpm });
      expect(api.getScore().staves[0].keySignature).toBe(keySignature);
      expect(warn.mock.calls.flat().join(' ')).toContain('config.score ignored');
    });

    it('keeps the header when it is the template that cannot be followed', () => {
      const { api, container } = mount('config-template', {
        measureCount: Infinity,
        title: 'Keep',
        timeSignature: '3/4',
      });
      expect(container.querySelector('svg')).not.toBeNull();
      expect(api.getScore()).toMatchObject({ title: 'Keep', timeSignature: '3/4' });
    });

    it('reads a header field given as null as the default', () => {
      const { api } = mount('config-null', { ...sound(), bpm: null, title: null });
      expect(api.getScore()).toMatchObject({ bpm: 120, title: 'Untitled', keySignature: 'G' });
      expect(api.export('abc')).toContain('Q:1/4=120');
    });

    it('with nothing sound it still starts from a complete default score', () => {
      const { api, container } = mount('config-nothing', {
        title: {},
        timeSignature: 42,
        keySignature: 'constructor',
        bpm: 'fast',
        chordTrack: [null],
        staves: [null],
      });
      expect(container.querySelector('svg')).not.toBeNull();
      expect(api.getScore()).toMatchObject({
        title: 'Untitled',
        timeSignature: '4/4',
        keySignature: 'C',
        bpm: 120,
      });
      expect(api.export('abc')).not.toContain('undefined');
    });

    it.each([
      ['a chord track of nulls', { chordTrack: [null] }],
      ['a meter that is not one', { timeSignature: 'banana' }],
      ['a meter that is a number', { timeSignature: 42 }],
      ['a key every object answers to', { keySignature: 'constructor' }],
      ['a template that does not exist', { staff: 'banana', measureCount: 'many' }],
    ])('%s with no staves still mounts an editor', (_name, header) => {
      const { api, container } = mount('config-generated', header);
      expect(container.querySelector('svg')).not.toBeNull();
      expect(api.getScore().staves.length).toBeGreaterThan(0);
    });

    it('a meter left on the staff is checked once migration has lifted it', () => {
      const [upper, lower] = staves;
      const { api, container } = mount('config-staff-meter', {
        timeSignature: null,
        staves: [{ ...upper, timeSignature: 'banana' }, lower],
      });
      expect(container.querySelector('svg')).not.toBeNull();
      expect(api.getScore().staves.length).toBeGreaterThan(0);
    });

    it('keeps a sound header over sound staves, as before', () => {
      const { api } = mount('config-sound', { ...sound() });
      expect(api.getScore()).toMatchObject({ title: 'Sound', keySignature: 'G', bpm: 96 });
      expect(api.getScore().chordTrack).toHaveLength(2);
      expect(warn.mock.calls.flat().join(' ')).not.toContain('config.score ignored');
    });
  });

  it.each([
    ['a staff with no measures', { staves: [{}] }],
    ['a measure with no events', { staves: [{ measures: [{ id: 'm', events: null }] }] }],
    ['a chord track of nulls', { ...sound(), chordTrack: [null] }],
  ])('ScoreProvider sets aside an initial score with %s', (_name, bad) => {
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <ThemeProvider>
        <ScoreProvider initialScore={bad as never}>{children}</ScoreProvider>
      </ThemeProvider>
    );
    const { result } = renderHook(
      () => useScoreAPI({ instanceId: 'provider-seed', config: DEFAULT_RIFF_CONFIG }),
      { wrapper }
    );
    expect(result.current.getScore().staves.length).toBeGreaterThan(0);
    expect(warn.mock.calls.flat().join(' ')).toContain('initial score ignored');
  });
});
