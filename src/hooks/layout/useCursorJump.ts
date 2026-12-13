/**
 * useCursorJump.ts
 *
 * While the score plays, the cursor sweeps over each note with a CSS transition that lasts as long
 * as the note. Music that goes on somewhere else (back at a repeat, past an ending, on the next
 * system of a page) would drag it there across the staff. This hook sets it down at the start of
 * the note instead, and lets it sweep from there.
 *
 * @tested src/__tests__/hooks/layout/useCursorJump.test.tsx
 */
import { RefObject, useEffect, useLayoutEffect, useRef } from 'react';

/** How far apart two positions may be, in pixels, and still count as one. */
const SAME_POSITION = 0.5;

// React warns about layout effects in server rendering, where there is no cursor to move.
const useCursorLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

interface UseCursorJumpProps {
  cursorRef: RefObject<SVGGElement | null>; // The element that React moves to `x`
  step: string; // Names the note that sounds; a new value is a new note
  startX: number | null; // Where that note starts
  x: number | null; // Where the cursor goes while it sounds
  isPlaying: boolean;
}

/** Move the cursor without a transition to a note that does not start where the last one ended. */
export const useCursorJump = ({
  cursorRef,
  step,
  startX,
  x,
  isPlaying,
}: UseCursorJumpProps): void => {
  const previous = useRef({ step, x });

  useCursorLayoutEffect(() => {
    const { step: previousStep, x: previousX } = previous.current;
    previous.current = { step, x };

    const cursor = cursorRef.current;
    if (!isPlaying || !cursor || step === previousStep || startX === null) return;
    if (previousX !== null && Math.abs(startX - previousX) < SAME_POSITION) return;

    const { transform, transition } = cursor.style;
    cursor.style.transition = 'none';
    cursor.style.transform = `translateX(${startX}px)`;
    cursor.getBoundingClientRect(); // Applies both, so that the next change starts from here
    cursor.style.transition = transition;
    cursor.style.transform = transform;
  }, [cursorRef, step, startX, x, isPlaying]);
};
