/**
 * Through the API: a chord symbol on a beat only the lower staff starts survives export and
 * import in ABC and MusicXML, and a chord that cannot be written is reported, not dropped in
 * silence.
 */
import { renderHook, act } from '@testing-library/react';
import { useScoreAPI } from '../hooks/api';
import { ScoreProvider } from '../context/ScoreContext';
import { ThemeProvider } from '../context/ThemeContext';
import { DEFAULT_RIFF_CONFIG } from '../types';

const setup = () => {
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <ThemeProvider>
      <ScoreProvider>{children}</ScoreProvider>
    </ThemeProvider>
  );
  const { result } = renderHook(
    () => useScoreAPI({ instanceId: 'chord-export', config: DEFAULT_RIFF_CONFIG }),
    { wrapper }
  );
  return () => result.current;
};

const chords = (api: ReturnType<ReturnType<typeof setup>>) =>
  (api.getScore().chordTrack ?? []).map((c) => [c.measure, c.quant, c.symbol]);

/** A held whole note over two quarter notes, with G7 on the second quarter. */
const heldOverMoving = (api: ReturnType<ReturnType<typeof setup>>) =>
  api
    .reset('grand', 1)
    .select(0, 0)
    .addNote('C5', 'whole')
    .select(0, 1)
    .addNote('C3', 'quarter')
    .addNote('D3', 'quarter')
    .addChord({ measure: 0, quant: 16 }, 'G7');

describe('ScoreAPI chord symbols in export', () => {
  let warn: jest.SpyInstance;
  beforeEach(() => {
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => warn.mockRestore());

  it.each(['abc', 'musicxml'] as const)(
    'keeps a lower-staff chord through %s export and import',
    (format) => {
      const api = setup();
      let text = '';
      act(() => {
        heldOverMoving(api());
        text = api().export(format);
      });
      expect(api().result).toMatchObject({ ok: true, status: 'info', method: 'export' });
      expect(chords(api())).toEqual([[0, 16, 'G7']]);

      act(() => {
        api().reset('treble', 1).import(format, text);
      });
      expect(api().result).toMatchObject({ ok: true, status: 'info', method: 'import' });
      expect(chords(api())).toEqual([[0, 16, 'G7']]);
    }
  );

  it.each(['abc', 'musicxml'] as const)('says so when a chord has no place in %s', (format) => {
    const api = setup();
    let text = '';
    act(() => {
      heldOverMoving(api());
      // A chord half-way through a quarter note: nothing starts there on either staff.
      const score = api().getScore();
      api().loadScore({
        ...score,
        chordTrack: [...(score.chordTrack ?? []), { id: 'x', measure: 0, quant: 8, symbol: 'Am' }],
      });
      text = api().export(format);
    });

    expect(text).toContain(format === 'abc' ? '"G7"' : '<harmony>');
    expect(text).not.toContain(format === 'abc' ? '"Am"' : '<kind>minor</kind>');
    expect(api().result).toMatchObject({
      ok: true,
      status: 'warning',
      method: 'export',
      code: 'EXPORT_WARNINGS',
      details: {
        format,
        warnings: [
          'Chord symbol "Am" in bar 1 is not on the start of a note or rest and was left out',
        ],
      },
    });
  });

  it('json export carries every chord and needs no warning', () => {
    const api = setup();
    let text = '';
    act(() => {
      heldOverMoving(api());
      text = api().export('json');
    });
    expect(api().result).toMatchObject({ ok: true, status: 'info' });
    expect(JSON.parse(text).chordTrack).toHaveLength(1);
  });
});
