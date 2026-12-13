/**
 * Ending brackets as the canvas places them: above the notes and the chord symbols, at one height
 * on a system, with room reserved only where there is an ending, in scroll view and in page view.
 * `Ending.test.tsx` proves the shape of one bracket.
 */

/* eslint-disable testing-library/no-node-access */
jest.mock('@/hooks/audio/useMIDI', () => ({
  useMIDI: () => ({ midiStatus: { connected: false, error: null } }),
}));

import { screen } from '@testing-library/react';
import { CONFIG, DEFAULT_LAYOUT_CONFIG } from '@/config';
import { ENDING } from '@/constants';
import { calculateScoreLayout } from '@/engines/layout/scoreLayout';
import { calculateChordTextTop } from '@/engines/layout/vertical';
import { calculatePageLayout } from '@/services/PageLayoutService';
import {
  DEFAULT_CHORD_DISPLAY,
  type ChordDisplayConfig,
  type ChordSymbol,
  type Measure,
  type Score,
} from '@/types';
import { end, ending, scoreWithRepeats, start, wholeNoteMeasure } from '../fixtures/repeats';
import { composedPoint } from '../helpers/svgGeometry';
import { renderEditor } from '../helpers/visual';

const inPageView = (score: Score, staffSize = 100): Score => ({
  ...score,
  layout: { ...DEFAULT_LAYOUT_CONFIG, viewMode: 'page', staffSize },
});

const withMeasure = (score: Score, index: number, measure: Measure): Score => ({
  ...score,
  staves: score.staves.map((staff) => ({
    ...staff,
    measures: staff.measures.map((other, i) => (i === index ? measure : other)),
  })),
});

const chord = (measure: number): ChordSymbol => ({
  id: `c${measure}`,
  measure,
  quant: 0,
  symbol: 'C',
});

const bracketOf = (name: RegExp | string): Element =>
  screen.getByRole('img', { name }).querySelector('.riff-Ending__bracket')!;

/** Drawn points of a bracket, in the units of its <svg>. */
const points = (name: RegExp | string): { x: number; y: number }[] => {
  const bracket = bracketOf(name);
  return bracket
    .getAttribute('d')!
    .split(/[ML]/)
    .filter(Boolean)
    .map((pair) => {
      const [x, y] = pair.trim().split(' ').map(Number);
      return composedPoint(bracket, { x, y });
    });
};
const lineY = (name: RegExp | string): number => Math.min(...points(name).map(({ y }) => y));
const hookY = (name: RegExp | string): number => Math.max(...points(name).map(({ y }) => y));

const viewBox = (): { top: number; height: number } => {
  const svg = screen
    .getByTestId('score-canvas-container')
    .querySelector('svg.riff-ScoreCanvas__svg')!;
  const box = svg.getAttribute('viewBox')?.split(' ').map(Number);
  return { top: box?.[1] ?? 0, height: box?.[3] ?? Number(svg.getAttribute('height')) };
};

/** `|: m0 | 1. m1 :| 2. m2` and one more measure. */
const twoEndings = (): Score =>
  scoreWithRepeats(4, [start(0), end(1)], [ending([1], 1), ending([2], 2)]);

describe('ending brackets in scroll view', () => {
  it('stand over their measures with a gap between them, the second one open', () => {
    const score = twoEndings();
    const { measures } = calculateScoreLayout(score).staves[0];
    renderEditor(score);

    const first = points('Ending 1 at measure 2');
    const second = points('Ending 2 at measure 3');
    expect(first).toHaveLength(4);
    expect(second).toHaveLength(3);
    expect(first[0].x).toBeCloseTo(measures[1].x);
    expect(second[0].x).toBeCloseTo(measures[2].x);
    expect(second[0].x - first[3].x).toBeCloseTo(ENDING.END_GAP);
  });

  it('close at the end of the score', () => {
    renderEditor(scoreWithRepeats(3, [start(0), end(1)], [ending([1], 1), ending([2], 2)]));
    expect(points('Ending 2 at measure 3')).toHaveLength(4);
  });

  it('share one height, clear of the highest note under any of them', () => {
    const score = withMeasure(twoEndings(), 1, wholeNoteMeasure('high', 'E7'));
    const inkTop = CONFIG.baseY + calculateScoreLayout(score).vertical!.top;
    renderEditor(score);

    expect(lineY(/^Ending 1/)).toBe(lineY(/^Ending 2/));
    expect(hookY(/^Ending 1/)).toBe(inkTop - ENDING.GAP);
    expect(viewBox().top).toBeLessThan(lineY(/^Ending 1/));
  });

  it('stand above the chord symbols, whatever their size', () => {
    const score = { ...twoEndings(), chordTrack: [chord(0)] };
    const top = (size?: number) => calculateChordTextTop(CONFIG.baseY, CONFIG.baseY, size);
    const hookWith = (display: Partial<ChordDisplayConfig>): number => {
      const { unmount } = renderEditor(score, {
        chordDisplay: { ...DEFAULT_CHORD_DISPLAY, ...display },
      });
      const y = hookY(/^Ending 1/);
      unmount();
      return y;
    };
    expect(hookWith({})).toBe(top() - ENDING.GAP);
    expect(hookWith({ font: { size: 40 } })).toBe(top(40) - ENDING.GAP);
    expect(hookWith({ visible: false })).toBe(CONFIG.baseY - ENDING.GAP);
  });

  it('push the title up instead of meeting it', () => {
    const titleY = () => Number(screen.getByText('Repeats').getAttribute('y'));
    const { unmount } = renderEditor(scoreWithRepeats(4, [start(0), end(1)]));
    const without = titleY();
    unmount();
    renderEditor(twoEndings());
    expect(titleY()).toBeLessThan(without);
    expect(titleY()).toBeLessThan(lineY(/^Ending 1/));
  });

  it('are cut by a window of measures as by a system break', () => {
    const score = scoreWithRepeats(6, [start(0), end(4)], [ending([1], 1, 4), ending([2], 5)]);
    const { unmount } = renderEditor(score, { view: { measures: { start: 1, end: 3 } } });
    expect(points('Ending 1 at measures 2 to 3')).toHaveLength(3);
    expect(screen.getByText('1.')).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: /^Ending 2/ })).not.toBeInTheDocument();
    unmount();

    renderEditor(score, { view: { measures: { start: 3, end: 6 } } });
    expect(points('Ending 1 at measures 4 to 5')).toHaveLength(3);
    expect(screen.queryByText('1.')).not.toBeInTheDocument();
    expect(screen.getByText('2.')).toBeInTheDocument();
  });

  it('take no room in a window without an ending', () => {
    const score = twoEndings();
    const { endings: _endings, ...plain } = score;
    const view = { measures: { start: 0, end: 1 } };
    const { unmount } = renderEditor(plain, { view });
    const expected = viewBox();
    unmount();
    renderEditor(score, { view });
    expect(viewBox()).toEqual(expected);
  });

  it('stand above the first staff only', () => {
    const score = twoEndings();
    const bass = { ...score.staves[0], id: 'staff-2', clef: 'bass' as const };
    renderEditor({ ...score, staves: [score.staves[0], bass] });
    expect(screen.getAllByRole('img', { name: /^Ending/ })).toHaveLength(2);
    expect(hookY(/^Ending 1/)).toBeLessThan(CONFIG.baseY);
  });
});

describe('ending brackets in page view', () => {
  const COUNT = 24;
  const systemsOf = (score: Score) => calculatePageLayout(score, score.layout).pages[0].systems;
  /** An ending that begins on the second system and ends on the third. */
  const split = (staffSize = 100) => {
    const [, second, third] = systemsOf(inPageView(scoreWithRepeats(COUNT), staffSize));
    const first = second.measures.at(-1)!;
    const last = third.measures[0];
    const score = inPageView(
      scoreWithRepeats(COUNT, [start(0), end(last)], [ending([1], first, last)]),
      staffSize
    );
    return { score, first, last };
  };

  it('reserve headroom on their systems and leave the others alone', () => {
    const { score } = split();
    const { endings: _endings, ...plain } = score;
    const before = systemsOf(plain);
    const after = systemsOf(score);

    expect(after.map((system) => system.endingY !== undefined).slice(0, 4)).toEqual([
      false,
      true,
      true,
      false,
    ]);
    expect(after[0].paddingTop).toBe(before[0].paddingTop);
    expect(after[3].paddingTop).toBe(before[3].paddingTop);
    expect(after[1].paddingTop).toBeGreaterThanOrEqual(-after[1].endingY!);
    expect(before.every((system) => !('endingY' in system))).toBe(true);
  });

  it.each([100, 60])('are drawn on both sides of a system break at %i%%', (staffSize) => {
    const { score, first, last } = split(staffSize);
    const [, second, third] = systemsOf(score);
    renderEditor(score);

    const opened = points(`Ending 1 at measure ${first + 1}`);
    const closed = points(`Ending 1 at measure ${last + 1}`);
    const start = second.measurePositions.at(-1)!;
    expect(opened).toHaveLength(3);
    expect(opened[0].x).toBeCloseTo(start.x);
    expect(opened[2].x).toBeCloseTo(start.x + start.width);
    expect(opened[2].y).toBeCloseTo(second.y + second.endingY!);
    expect(closed).toHaveLength(3);
    expect(closed[0].x).toBeCloseTo(third.measurePositions[0].x);
    expect(closed[0].y).toBeCloseTo(third.y + third.endingY!);
    expect(screen.getAllByText('1.')).toHaveLength(1);
  });

  it('stand above the chord symbols of their system', () => {
    const score = twoEndings();
    const [plain] = systemsOf(inPageView(score));
    const [withChord] = systemsOf(inPageView({ ...score, chordTrack: [chord(0)] }));
    expect(plain.endingY).toBe(-ENDING.GAP - ENDING.HOOK_HEIGHT);
    expect(withChord.endingY).toBe(calculateChordTextTop(0, 0) - ENDING.GAP - ENDING.HOOK_HEIGHT);
    expect(withChord.paddingTop).toBeGreaterThanOrEqual(-withChord.endingY!);
  });
});
