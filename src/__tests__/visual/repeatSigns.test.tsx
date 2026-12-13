/**
 * Repeat signs as drawn: which parts stand on which bar line in scroll view, at a system break
 * in page view and at the edge of a window of measures, and the play count above the sign.
 * `repeatSpacing.test.ts` proves the room the layout keeps for them.
 */

/* eslint-disable testing-library/no-node-access, testing-library/no-container */
jest.mock('@/hooks/audio/useMIDI', () => ({
  useMIDI: () => ({ midiStatus: { connected: false, error: null } }),
}));

import { screen } from '@testing-library/react';
import { CONFIG, DEFAULT_LAYOUT_CONFIG } from '@/config';
import { REPEAT_SIGN } from '@/constants';
import { calculateScoreLayout } from '@/engines/layout/scoreLayout';
import { calculatePageLayout } from '@/services/PageLayoutService';
import type { Score, ScoreEvent } from '@/types';
import { end, ending, scoreWithRepeats, start } from '../fixtures/repeats';
import { composedPoint } from '../helpers/svgGeometry';
import { measureGroup, renderEditor } from '../helpers/visual';

const SPACE = CONFIG.lineHeight;

const inPageView = (score: Score): Score => ({
  ...score,
  layout: { ...DEFAULT_LAYOUT_CONFIG, viewMode: 'page', staffSize: 100 },
});

/** The parts of a sign from left to right, as offsets from the bar line in staff spaces. */
const signParts = (sign: Element, barX: number): string[] =>
  Array.from(sign.querySelectorAll('line, circle'))
    .map((part) => {
      const isDot = part.tagName.toLowerCase() === 'circle';
      const width = Number(part.getAttribute('stroke-width'));
      const line = width === REPEAT_SIGN.THICK_WIDTH ? 'thick' : 'thin';
      return {
        name: isDot ? 'dot' : line,
        x: Number(part.getAttribute(isDot ? 'cx' : 'x1')) - barX,
      };
    })
    .sort((a, b) => a.x - b.x)
    .map(({ name }) => name);

/** What stands on the left and on the right bar line of a measure. */
const signsOf = (measureIndex: number, staffIndex = 0) => {
  const group = measureGroup(measureIndex, staffIndex);
  const width = Number(
    screen.getByTestId(`measure-hit-area-${staffIndex}-${measureIndex}`).getAttribute('width')
  );
  const startSign = group.querySelector('.riff-RepeatBarLine--start');
  const endSign = group.querySelector('.riff-RepeatBarLine--end');
  return {
    start: startSign ? signParts(startSign, 0) : [],
    end: endSign ? signParts(endSign, width) : [],
  };
};

const counts = (container: HTMLElement): (string | null)[] =>
  Array.from(container.querySelectorAll('.riff-RepeatCount')).map((text) => text.textContent);

describe('repeat signs', () => {
  it('draws thick, thin, dots before the repeated music and the mirror image after it', () => {
    renderEditor(scoreWithRepeats(4, [start(1), end(2)]));

    expect(signsOf(0)).toEqual({ start: [], end: [] });
    expect(signsOf(1)).toEqual({ start: ['thick', 'thin', 'dot', 'dot'], end: [] });
    expect(signsOf(2)).toEqual({ start: [], end: ['dot', 'dot', 'thin', 'thick'] });
  });

  it('puts the dots in the two middle spaces', () => {
    renderEditor(scoreWithRepeats(1, [start(0), end(0)]));

    const dots = Array.from(measureGroup(0).querySelectorAll('.riff-RepeatBarLine circle'));
    const heights = dots.map((dot) => (Number(dot.getAttribute('cy')) - CONFIG.baseY) / SPACE);
    expect(heights).toEqual([1.5, 2.5, 1.5, 2.5]);
  });

  it('takes the place of the plain and of the final bar line', () => {
    const barLines = (measureIndex: number) =>
      Array.from(measureGroup(measureIndex).children).filter(
        (child) =>
          child.tagName.toLowerCase() === 'line' ||
          (child.tagName.toLowerCase() === 'g' && child.children.length === 2)
      );
    const { unmount } = renderEditor(scoreWithRepeats(3));
    expect(barLines(0)).toHaveLength(1);
    expect(barLines(2)).toHaveLength(1);
    unmount();

    renderEditor(scoreWithRepeats(3, [end(0), end(2)]));
    expect(barLines(0)).toHaveLength(0);
    expect(barLines(1)).toHaveLength(1);
    expect(barLines(2)).toHaveLength(0);
  });

  it('joins an end and a start on one bar line into one sign with one thick line', () => {
    renderEditor(scoreWithRepeats(2, [start(0), end(0), start(1), end(1)]));

    expect(signsOf(0).end).toEqual(['dot', 'dot', 'thin', 'thick']);
    expect(signsOf(1).start).toEqual(['thin', 'dot', 'dot']);
  });

  it('does not let the staff lines of the next measure cross the thick line', () => {
    renderEditor(scoreWithRepeats(3, [end(0)]));
    const staffLineStart = (measureIndex: number) =>
      Number(measureGroup(measureIndex).querySelector('.staff-lines line')!.getAttribute('x1'));

    expect(staffLineStart(1)).toBe(REPEAT_SIGN.THICK_WIDTH / 2);
    expect(staffLineStart(2)).toBe(0);
  });

  it('draws the signs on every staff of a grand staff, and the count above the first only', () => {
    const score = scoreWithRepeats(2, [start(1), end(1, 3)]);
    const bass = { ...score.staves[0], id: 'staff-2', clef: 'bass' as const };
    const { container } = renderEditor({ ...score, staves: [score.staves[0], bass] });

    expect(signsOf(1, 1)).toEqual(signsOf(1, 0));
    expect(signsOf(1, 1).end).toHaveLength(4);
    expect(counts(container)).toEqual(['3×']);
  });

  it('lets a click on the sign reach the measure under it', () => {
    renderEditor(scoreWithRepeats(1, [start(0), end(0)]));
    const signs = measureGroup(0).querySelectorAll('.riff-RepeatBarLine');
    expect(signs).toHaveLength(2);
    signs.forEach((sign) => expect(sign).toHaveAttribute('pointer-events', 'none'));
  });

  it('leaves out the signs and the count with the bar lines', () => {
    const { container } = renderEditor(scoreWithRepeats(2, [start(0), end(0, 3)]), {
      engraving: { showBarlines: false },
    });
    expect(container.querySelector('.riff-RepeatBarLine')).toBeNull();
    expect(counts(container)).toEqual([]);
    expect(measureGroup(1).querySelector('.staff-lines line')).toHaveAttribute('x1', '0');
  });

  it('gives each side of a system break its own whole sign', () => {
    const count = 24;
    const plain = inPageView(scoreWithRepeats(count));
    const breakAfter = calculatePageLayout(plain, plain.layout).pages[0].systems[0].measures.at(
      -1
    )!;
    const score = inPageView(scoreWithRepeats(count, [end(breakAfter), start(breakAfter + 1)]));
    const [first, second] = calculatePageLayout(score, score.layout).pages[0].systems;
    expect(first.measures.at(-1)).toBe(breakAfter);
    expect(second.measures[0]).toBe(breakAfter + 1);

    renderEditor(score);
    expect(signsOf(breakAfter).end).toEqual(['dot', 'dot', 'thin', 'thick']);
    expect(signsOf(breakAfter + 1).start).toEqual(['thick', 'thin', 'dot', 'dot']);
  });

  it('draws the whole start sign where a window of measures cuts a joined one', () => {
    const score = scoreWithRepeats(4, [end(1), start(2)]);
    renderEditor(score, { view: { measures: { start: 2, end: 4 } } });
    expect(signsOf(2).start).toEqual(['thick', 'thin', 'dot', 'dot']);
  });
});

describe('play count', () => {
  it('is written above the end repeat from three times on, unless an ending says it', () => {
    const { container } = renderEditor(
      scoreWithRepeats(
        4,
        [end(0), end(1, 3), start(2), end(2, 3)],
        [ending([1, 2], 2), ending([3], 3)]
      )
    );
    expect(counts(container)).toEqual(['3×']);
    expect(measureGroup(1).querySelector('.riff-RepeatCount')).toHaveAttribute(
      'text-anchor',
      'end'
    );
  });

  /** A measure whose last note stands far above the staff, with a counted repeat. */
  const highScore = (): Score => {
    const score = scoreWithRepeats(2, [end(0, 3)]);
    const high: ScoreEvent = {
      id: 'high',
      duration: 'whole',
      dotted: false,
      notes: [{ id: 'high-n', pitch: 'E7' }],
    };
    score.staves[0].measures[0] = { id: 'm0', events: [high] };
    return score;
  };
  const countTop = (): number => {
    const text = measureGroup(0).querySelector('.riff-RepeatCount')!;
    const y = Number(text.getAttribute('y')) - REPEAT_SIGN.COUNT_FONT_SIZE;
    return composedPoint(text, { x: 0, y }).y;
  };

  it('stands inside the canvas above a very high note in scroll view', () => {
    const score = highScore();
    renderEditor(score, { showScoreTitle: false });
    const canvasTop = Number(
      measureGroup(0).closest('svg')!.getAttribute('viewBox')!.split(' ')[1]
    );
    expect(countTop()).toBeGreaterThan(canvasTop);
    expect(countTop()).toBeLessThan(
      CONFIG.baseY + calculateScoreLayout(score).vertical!.top - REPEAT_SIGN.COUNT_FONT_SIZE
    );
  });

  it('stands inside the slot of its system in page view', () => {
    const score = inPageView(highScore());
    const system = calculatePageLayout(score, score.layout).pages[0].systems[0];
    renderEditor(score);
    expect(countTop()).toBeGreaterThanOrEqual(system.y - system.paddingTop! - 1e-6);
  });
});
