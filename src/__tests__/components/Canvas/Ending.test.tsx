import { render, screen } from '@testing-library/react';
import { Ending } from '@/components/Canvas/Ending';
import { ENDING } from '@/constants';
import { ThemeProvider } from '@/context/ThemeContext';
import type { MeasurePosition } from '@/types';
import { ending } from '@/__tests__/fixtures/repeats';

/** Measures 100 wide, from this index on. */
const measuresFrom = (first: number, count: number): MeasurePosition[] =>
  Array.from({ length: count }, (_, i) => ({
    measureIndex: first + i,
    x: (first + i) * 100,
    width: 100,
  }));

const renderEnding = (numbers: number[], range: [number, number], measures: MeasurePosition[]) => {
  const draw = (isClosed: boolean) => (
    <ThemeProvider>
      <svg>
        <Ending
          ending={ending(numbers, ...range)}
          measures={measures}
          y={-40}
          isClosed={isClosed}
        />
      </svg>
    </ThemeProvider>
  );
  const { rerender } = render(draw(true));
  return { open: () => rerender(draw(false)) };
};

/** The points of the bracket, in order. */
const bracket = (): number[][] =>
  screen
    .getByRole('img')
    // eslint-disable-next-line testing-library/no-node-access -- the path has no role of its own
    .querySelector('.riff-Ending__bracket')!
    .getAttribute('d')!
    .split(/[ML]/)
    .filter(Boolean)
    .map((pair) => pair.trim().split(' ').map(Number));

describe('Ending', () => {
  const line = -40;
  const hook = line + ENDING.HOOK_HEIGHT;

  it('draws a hook at both ends of a closed ending, short of the bar line', () => {
    renderEnding([1], [2, 3], measuresFrom(2, 2));
    expect(bracket()).toEqual([
      [200, hook],
      [200, line],
      [400 - ENDING.END_GAP, line],
      [400 - ENDING.END_GAP, hook],
    ]);
  });

  it('leaves the right end of an open ending without a hook', () => {
    renderEnding([2], [2, 2], measuresFrom(2, 1)).open();
    expect(bracket()).toEqual([
      [200, hook],
      [200, line],
      [300 - ENDING.END_GAP, line],
    ]);
  });

  it('runs on to the edge where a system break cuts it, without a closing hook', () => {
    renderEnding([1], [2, 5], measuresFrom(2, 2));
    expect(bracket()).toEqual([
      [200, hook],
      [200, line],
      [400, line],
    ]);
    expect(screen.getByText('1.')).toBeInTheDocument();
  });

  it('comes in from the edge on the last system, without hook and label on the left', () => {
    renderEnding([1], [2, 5], measuresFrom(4, 2));
    expect(bracket()).toEqual([
      [400, line],
      [600 - ENDING.END_GAP, line],
      [600 - ENDING.END_GAP, hook],
    ]);
    expect(screen.queryByText('1.')).not.toBeInTheDocument();
  });

  it('writes its numbers inside the left end and names itself and its measures', () => {
    renderEnding([1, 2], [2, 3], measuresFrom(2, 2));
    const label = screen.getByText('1., 2.');
    expect(Number(label.getAttribute('x'))).toBeGreaterThan(200);
    expect(Number(label.getAttribute('y'))).toBeGreaterThan(line);
    expect(Number(label.getAttribute('y'))).toBeLessThan(hook);
    expect(screen.getByRole('img', { name: 'Ending 1, 2 at measures 3 to 4' })).toHaveAttribute(
      'pointer-events',
      'none'
    );
  });

  it('names a single measure as one', () => {
    renderEnding([3], [4, 4], measuresFrom(4, 1));
    expect(screen.getByRole('img', { name: 'Ending 3 at measure 5' })).toBeInTheDocument();
  });
});
