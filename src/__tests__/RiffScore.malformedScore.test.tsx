/* eslint-disable testing-library/no-node-access -- The contract is that the score's SVG is still mounted; it is found by element, as it has no role of its own. */
/**
 * A malformed score offered to a mounted editor is refused and the editor carries on: the score,
 * the selection and the history are as they were, and nothing is unmounted.
 */
import React from 'react';
import { act, render } from '@testing-library/react';
import { RiffScore } from '../RiffScore';
import type { MusicEditorAPI } from '../api.types';
import { JUNK, mutate, pathsOf, sound } from './helpers/scoreSweep';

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

  it('whatever junk is swapped in, the editor refuses it or draws it', () => {
    const { api, container } = mount('sweep');
    let refused = 0;
    let drawn = 0;
    for (const path of pathsOf(sound())) {
      for (const junk of JUNK) {
        const mutant = mutate(sound(), path, junk);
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
});
