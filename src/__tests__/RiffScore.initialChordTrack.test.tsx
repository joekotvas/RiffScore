/* eslint-disable testing-library/no-container, testing-library/no-node-access -- Chord symbols are SVG groups with no accessible role; the contract is the drawn `.riff-ChordSymbol` elements. */
import React from 'react';
import { act, render } from '@testing-library/react';
import { RiffScore } from '../RiffScore';
import { RiffScoreSession } from '../context/RiffScoreSession';
import type { MusicEditorAPI } from '../api.types';
import type { Score } from '../types';

jest.mock('../hooks/audio/useMIDI', () => ({ useMIDI: () => ({ midiStatus: {} }) }));
jest.mock('../engines/toneEngine', () => ({
  ...jest.requireActual('../engines/toneEngine'),
  playNote: jest.fn(),
}));

const quarter = (id: string, pitch: string) => ({
  id,
  duration: 'quarter',
  dotted: false,
  notes: [{ id: `${id}-n`, pitch }],
});

/** A lead sheet: melody staff, empty bass staff, and a two-entry chord track. */
const leadSheet = (): Score => ({
  title: 'Lead Sheet',
  timeSignature: '4/4',
  keySignature: 'C',
  bpm: 96,
  staves: [
    {
      id: 'melody',
      clef: 'treble',
      keySignature: 'C',
      measures: [
        {
          id: 'm1',
          events: [
            quarter('e1', 'C4'),
            quarter('e2', 'E4'),
            quarter('e3', 'G4'),
            quarter('e4', 'E4'),
          ],
        },
        {
          id: 'm2',
          events: [
            quarter('e5', 'F4'),
            quarter('e6', 'A4'),
            quarter('e7', 'C5'),
            quarter('e8', 'A4'),
          ],
        },
      ],
    },
    {
      id: 'bass',
      clef: 'bass',
      keySignature: 'C',
      measures: [
        { id: 'b1', events: [] },
        { id: 'b2', events: [] },
      ],
    },
  ],
  chordTrack: [
    { id: 'chord-1', measure: 0, quant: 0, symbol: 'C' },
    { id: 'chord-2', measure: 1, quant: 0, symbol: 'F' },
  ],
});

const ui = { showToolbar: false, showFooter: false, scale: 1 };
const drawnChords = (container: HTMLElement) =>
  Array.from(container.querySelectorAll('.riff-ChordSymbol')).map((el) => el.textContent);
const storedChords = (api: MusicEditorAPI) =>
  (api.getScore().chordTrack ?? []).map(({ measure, quant, symbol }) => ({
    measure,
    quant,
    symbol,
  }));
const expectedChords = [
  { measure: 0, quant: 0, symbol: 'C' },
  { measure: 1, quant: 0, symbol: 'F' },
];

describe('chord track at startup', () => {
  test('config.score keeps its chordTrack and draws it on first render', () => {
    const { container } = render(
      <RiffScore id="config-chords" config={{ score: leadSheet(), ui }} />
    );
    const api = window.riffScore.get('config-chords')!;

    expect(storedChords(api)).toEqual(expectedChords);
    expect(drawnChords(container)).toEqual(['C', 'F']);
    // The lead sheet is the document's starting point, not an undoable edit.
    act(() => {
      api.undo();
    });
    expect(storedChords(api)).toEqual(expectedChords);
    expect(drawnChords(container)).toEqual(['C', 'F']);
  });

  test('a session seeded with config.score keeps its chordTrack', () => {
    const { container } = render(
      <RiffScoreSession config={{ score: leadSheet() }}>
        <RiffScore id="session-chords" config={{ ui }} />
      </RiffScoreSession>
    );

    expect(storedChords(window.riffScore.get('session-chords')!)).toEqual(expectedChords);
    expect(drawnChords(container)).toEqual(['C', 'F']);
  });

  test('config.score chordTrack also applies to generated staves', () => {
    const { chordTrack } = leadSheet();
    const { container } = render(
      <RiffScore
        id="generated-chords"
        config={{ score: { staff: 'treble', measureCount: 2, chordTrack }, ui }}
      />
    );

    expect(storedChords(window.riffScore.get('generated-chords')!)).toEqual(expectedChords);
    expect(drawnChords(container)).toEqual(['C', 'F']);
  });

  test('chord recognition still owns the chord track over config.score.chordTrack', () => {
    const { container } = render(
      <RiffScore
        id="recognized-chords"
        config={{ score: leadSheet(), chord: { recognition: { enabled: true } }, ui }}
      />
    );

    // The melody is single notes, so recognition infers nothing and the seeded symbols are gone.
    expect(storedChords(window.riffScore.get('recognized-chords')!)).toEqual([]);
    expect(drawnChords(container)).toEqual([]);
  });

  test('loadScore from an apiRef callback (before mount effects) draws its chords', () => {
    let api: MusicEditorAPI | null = null;
    const loadOnAttach = (instance: MusicEditorAPI | null) => {
      if (instance && !api) {
        api = instance;
        instance.loadScore(leadSheet());
      }
    };
    const { container } = render(
      <RiffScore
        id="early-load"
        apiRef={loadOnAttach}
        config={{ score: { staff: 'grand', measureCount: 2 }, ui }}
      />
    );

    expect(api).not.toBeNull();
    expect(storedChords(api!)).toEqual(expectedChords);
    // The whole score reached the screen, not just the chords.
    expect(container.querySelectorAll('.NoteHead')).toHaveLength(8);
    expect(drawnChords(container)).toEqual(['C', 'F']);
  });
});
