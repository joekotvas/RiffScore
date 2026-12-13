/**
 * Repeat signs in the layout: the room they take inside a measure, and how high the marks that
 * belong to them stand above the staff.
 *
 * Heights are staff px at 100%, relative to the first staff's top line; negative is above.
 *
 * @tested src/__tests__/layout/repeatSpacing.test.ts
 */

import { REPEAT_SIGN, REPEAT_TIMES } from '@/constants';
import {
  findEndingAt,
  findRepeatSign,
  type RepeatStructure,
} from '@/services/repeats/RepeatStructure';
import type { BeamGroup, MeasureInsets, ScoreEvent, TupletBracketGroup } from './types';
import { calculateMeasureExtent } from './vertical';

/** The room the repeat signs on a measure's bar lines take inside it. */
export const getRepeatInsets = (
  structure: RepeatStructure,
  measureIndex: number
): MeasureInsets => ({
  start: findRepeatSign(structure, 'start', measureIndex) ? REPEAT_SIGN.EXTENT : 0,
  end: findRepeatSign(structure, 'end', measureIndex) ? REPEAT_SIGN.EXTENT : 0,
});

/**
 * The play count written above a measure's end repeat, or undefined when there is nothing to
 * write: twice is what the sign means, and an ending says its passes itself.
 */
export const getRepeatCount = (
  structure: RepeatStructure,
  measureIndex: number
): number | undefined => {
  const times = findRepeatSign(structure, 'end', measureIndex)?.times ?? REPEAT_TIMES.DEFAULT;
  return times > REPEAT_TIMES.DEFAULT && !findEndingAt(structure, measureIndex) ? times : undefined;
};

/** Baseline of the play count: above the staff and clear of the event beside the sign. */
export const calculateRepeatCountY = (
  processedEvents: ScoreEvent[],
  beamGroups: BeamGroup[],
  tupletGroups: TupletBracketGroup[]
): number => {
  // An empty measure is laid out with its placeholder rest, so there is always a last event.
  const last = processedEvents[processedEvents.length - 1];
  const brackets = last.tuplet ? tupletGroups.slice(-1) : [];
  return (
    calculateMeasureExtent({ processedEvents: [last] }, beamGroups, brackets).top -
    REPEAT_SIGN.COUNT_GAP
  );
};

/**
 * How high the marks of the repeats reach above these measures.
 *
 * @param structure - The repeats of the score
 * @param measures - The measures drawn on the system (or in the scroll view's window)
 * @param inkTop - Highest ink of the notes on the first staff
 * @returns `top`, never below `inkTop`
 */
export const calculateRepeatHeadroom = (
  structure: RepeatStructure,
  measures: readonly number[],
  inkTop: number
): { top: number } => {
  const isCounted = measures.some((index) => getRepeatCount(structure, index) !== undefined);
  return {
    top: isCounted ? inkTop - REPEAT_SIGN.COUNT_GAP - REPEAT_SIGN.COUNT_FONT_SIZE : inkTop,
  };
};
