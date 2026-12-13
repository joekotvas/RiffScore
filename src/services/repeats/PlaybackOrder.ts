/**
 * PlaybackOrder - The order in which the measures of a score are played.
 *
 * A score is written once and played along its repeats. Everything that deals in time (the note
 * timeline, chord playback, seeking) asks here for the played sequence instead of walking the
 * measures itself, so signs read the same everywhere. D.C., D.S. and coda jumps, when the model
 * has them, belong here too.
 *
 * @tested src/__tests__/services/PlaybackOrder.test.ts
 */

import type { Ending, Score } from '@/types';
import { countPasses, findRepeatSign, getEndSignsUnder, getEndingGroups } from './RepeatStructure';

/** One measure of the performance. */
export interface PlayedMeasure {
  /** Which written measure this is (0-based) */
  measureIndex: number;

  /** Which time through its section, from 1 */
  pass: number;
}

/** Endings that close one repeat, and the measures they stand over. */
interface EndingGroup {
  start: number;
  end: number;
  endings: Ending[];
}

/** The groups of endings. Passes are told apart only where the music does go back. */
const getRepeatedEndings = (score: Score, count: number): EndingGroup[] =>
  getEndingGroups(score)
    .filter((endings) => getEndSignsUnder(score, endings).length > 0)
    .map((endings) => ({
      start: endings[0].startMeasureIndex,
      end: Math.min(endings[endings.length - 1].endMeasureIndex, count - 1),
      endings,
    }));

/** Walks through the measures along the repeat signs and these endings. */
const followSigns = (score: Score, count: number, groups: EndingGroup[]): PlayedMeasure[] => {
  const order: PlayedMeasure[] = [];

  let sectionStart = 0;
  let pass = 1;
  const openSection = (index: number): void => {
    sectionStart = index;
    pass = 1;
  };

  // Ends: between two steps back either the pass rises, up to the section's count, or a section
  // further on opens.
  let index = 0;
  while (index < count) {
    // The brackets count for the section that runs into them, not for one that opens under them.
    const at = index;
    const group = groups.find(
      ({ start, end }) => start <= at && at <= end && sectionStart <= start
    );
    const ending = group?.endings.find(({ startMeasureIndex }) => startMeasureIndex === at);
    if (group && ending && !ending.numbers.includes(pass)) {
      index = ending.endMeasureIndex + 1;
      if (index > group.end) openSection(index);
      continue;
    }
    if (index !== sectionStart && findRepeatSign(score, 'start', index)) {
      openSection(index);
      continue;
    }

    order.push({ measureIndex: index, pass });

    const sign = findRepeatSign(score, 'end', index);
    if (sign && pass < countPasses(sign, group?.endings)) {
      pass++;
      index = sectionStart;
      continue;
    }

    index++;
    // The endings of one repeat are gone through together; the next section starts after them.
    if (group ? index > group.end : sign) openSection(index);
  }
  return order;
};

/**
 * The measures in the order they are played, each pass of a repeat written out.
 *
 * - A section starts at its `start` sign; without one, after the previous `end` sign or at the
 *   beginning. Repeats do not nest: a `start` inside a section opens a new one.
 * - It is played `times` times, and at least as often as its endings have numbers: a file with
 *   endings "1, 2" and "3" means three passes whether or not its sign says so.
 * - An ending is played on its passes and skipped on the others. One with a `start` sign of its own
 *   is then repeated by itself.
 * - No measure is left out. Endings that would leave one out (a "2." with no "1." before it, a
 *   "1." that does not go back) are played as if they had no brackets.
 */
export const getPlaybackOrder = (score: Score): PlayedMeasure[] => {
  const count = Math.max(0, ...score.staves.map((staff) => staff.measures.length));
  const playAlong = (groups: EndingGroup[]): PlayedMeasure[] => {
    const order = followSigns(score, count, groups);
    const played = [...new Set(order.map(({ measureIndex }) => measureIndex))];
    const complete = groups.filter(
      ({ start, end }) =>
        played.filter((index) => start <= index && index <= end).length === end - start + 1
    );
    return complete.length === groups.length ? order : playAlong(complete);
  };
  return playAlong(getRepeatedEndings(score, count));
};
