/**
 * The playback cursor at the places where the music does not go on to the right.
 */
import { useRef } from 'react';
import { render, screen } from '@testing-library/react';
import { useCursorJump } from '@/hooks/layout/useCursorJump';

interface CursorProps {
  step: string;
  startX: number | null;
  x: number | null;
  isPlaying?: boolean;
}

const Cursor = ({ isPlaying = true, ...position }: CursorProps) => {
  const cursorRef = useRef<SVGGElement>(null);
  useCursorJump({ cursorRef, isPlaying, ...position });
  return (
    <svg>
      {position.x !== null && (
        <g
          ref={cursorRef}
          data-testid="cursor"
          style={{ transform: `translateX(${position.x}px)`, transition: 'transform 1s linear' }}
        />
      )}
    </svg>
  );
};

/** Show these positions one after the other, and return where the cursor was set down. */
const jumpsOver = (positions: CursorProps[]): string[] => {
  const jumps: string[] = [];
  const spy = jest.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: SVGGElement
  ) {
    jumps.push(`${this.style.transform} ${this.style.transition}`);
    return new DOMRect();
  });
  const { rerender } = render(<Cursor {...positions[0]} />);
  positions.slice(1).forEach((position) => rerender(<Cursor {...position} />));
  spy.mockRestore();
  return jumps;
};

const FIRST = { step: '0:0:1', startX: 0, x: 40 };
const SECOND = { step: '0:16:1', startX: 40, x: 100 };

test('the cursor sweeps on where the next note follows', () => {
  expect(jumpsOver([FIRST, SECOND])).toEqual([]);
});

test('at a repeat it is set down at the first note, and sweeps from there', () => {
  expect(jumpsOver([FIRST, SECOND, { ...FIRST, step: '0:0:2' }])).toEqual(['translateX(0px) none']);
  expect(screen.getByTestId('cursor')).toHaveStyle({
    transform: 'translateX(40px)',
    transition: 'transform 1s linear',
  });
});

test('one note that is repeated starts again', () => {
  expect(jumpsOver([FIRST, { ...FIRST, step: '0:0:2' }])).toHaveLength(1);
});

test('it does not sweep over an ending that is skipped', () => {
  const afterEnding = { step: '2:0:2', startX: 160, x: 200 };
  expect(jumpsOver([SECOND, afterEnding])).toEqual(['translateX(160px) none']);
});

test('a new layout under the same note is no jump', () => {
  expect(jumpsOver([FIRST, { ...FIRST, startX: 10, x: 80 }])).toEqual([]);
});

test('without playback, or without a place on the page, nothing is moved', () => {
  expect(jumpsOver([SECOND, { ...FIRST, isPlaying: false }])).toEqual([]);
  expect(jumpsOver([SECOND, { step: '1:0:1', startX: null, x: null }])).toEqual([]);
});
