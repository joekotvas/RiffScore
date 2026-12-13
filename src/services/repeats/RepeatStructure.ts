/**
 * RepeatStructure - Repeat signs and endings as data: read, edit, and keep in place.
 *
 * Signs and endings are anchored by measure index, like chord symbols, so every command that
 * adds or removes a measure passes them through the shift helpers here. All functions are pure
 * and return a new structure; `withRepeatStructure` puts one into a score.
 *
 * @tested src/__tests__/services/RepeatStructure.test.ts
 */

import { REPEAT_TIMES } from '@/constants';
import type { Ending, RepeatSign, Score } from '@/types';

/** The part of a score that says what is repeated. */
export type RepeatStructure = Pick<Score, 'repeatSigns' | 'endings'>;

const bySign = (a: RepeatSign, b: RepeatSign): number =>
  a.measureIndex - b.measureIndex || (a.type === b.type ? 0 : a.type === 'start' ? -1 : 1);

const byStart = (a: Ending, b: Ending): number => a.startMeasureIndex - b.startMeasureIndex;

/**
 * The score with this repeat structure, sorted. A field with nothing in it is left out, so a
 * score whose last sign was removed equals one that never had any.
 */
export const withRepeatStructure = (score: Score, structure: RepeatStructure): Score => {
  const { repeatSigns: _signs, endings: _endings, ...rest } = score;
  const { repeatSigns, endings } = structure;
  return {
    ...rest,
    ...(repeatSigns?.length ? { repeatSigns: [...repeatSigns].sort(bySign) } : {}),
    ...(endings?.length ? { endings: [...endings].sort(byStart) } : {}),
  };
};

// ============================================================================
// READ
// ============================================================================

/** The sign of this type on a measure, or undefined. */
export const findRepeatSign = (
  { repeatSigns }: RepeatStructure,
  type: RepeatSign['type'],
  measureIndex: number
): RepeatSign | undefined =>
  repeatSigns?.find((sign) => sign.type === type && sign.measureIndex === measureIndex);

/** The ending whose bracket covers a measure, or undefined. */
export const findEndingAt = (
  { endings }: RepeatStructure,
  measureIndex: number
): Ending | undefined =>
  endings?.find(
    (ending) => ending.startMeasureIndex <= measureIndex && measureIndex <= ending.endMeasureIndex
  );

/**
 * The endings in runs: those that follow each other without a gap close the same repeat
 * ("1." and "2."), so playback and editing treat them together. A number that comes again
 * belongs to the next repeat.
 */
export const getEndingGroups = ({ endings }: RepeatStructure): Ending[][] => {
  const groups: Ending[][] = [];
  [...(endings ?? [])].sort(byStart).forEach((ending) => {
    const group = groups.at(-1);
    if (
      group?.at(-1)?.endMeasureIndex === ending.startMeasureIndex - 1 &&
      !group.some(({ numbers }) => numbers.some((number) => ending.numbers.includes(number)))
    ) {
      group.push(ending);
    } else groups.push([ending]);
  });
  return groups;
};

/** The end signs under a run of endings. Without one the music never goes back from them. */
export const getEndSignsUnder = ({ repeatSigns }: RepeatStructure, group: Ending[]): RepeatSign[] =>
  (repeatSigns ?? []).filter(
    ({ type, measureIndex }) =>
      type === 'end' &&
      group.some(
        (ending) =>
          ending.startMeasureIndex <= measureIndex && measureIndex <= ending.endMeasureIndex
      )
  );

/** How often a section is played: what its sign says, and no less than its endings have numbers. */
export const countPasses = (sign: RepeatSign, group: Ending[] = []): number =>
  Math.max(sign.times ?? REPEAT_TIMES.DEFAULT, ...group.flatMap(({ numbers }) => numbers));

/**
 * Whether the bracket turns down at its right end. It does where the music goes back or stops:
 * at an end repeat and at the end of the score. Elsewhere the music runs on out of the ending
 * and the bracket stays open, as engraved.
 */
export const isEndingClosed = (score: Score, ending: Ending): boolean =>
  !!findRepeatSign(score, 'end', ending.endMeasureIndex) ||
  ending.endMeasureIndex >= Math.max(...score.staves.map((staff) => staff.measures.length)) - 1;

// ============================================================================
// ENDING NUMBERS
// ============================================================================

/** The label an ending carries: `1.`, `1., 2.`, or `1.-3.` for three or more in a row. */
export const formatEndingNumbers = (numbers: number[]): string => {
  const runs: number[][] = [];
  numbers.forEach((number) => {
    const run = runs.at(-1);
    if (run?.at(-1) === number - 1) run.push(number);
    else runs.push([number]);
  });
  return runs
    .flatMap((run) =>
      run.length > 2 ? `${run[0]}.-${run[run.length - 1]}.` : run.map((number) => `${number}.`)
    )
    .join(', ');
};

/**
 * Read the numbers out of an ending as documents write it: `1`, `1,2`, `1, 2`, `1-3`, `1.`.
 * Ascending and without duplicates; null when there is no number a pass can have.
 */
export const parseEndingNumbers = (text: string): number[] | null => {
  const numbers = new Set<number>();
  for (const [, from, to] of text.matchAll(/(\d+)(?:\s*\.?\s*-\s*(\d+))?/g)) {
    const first = Math.max(1, Number(from));
    const last = Math.min(REPEAT_TIMES.MAX, Number(to ?? from));
    for (let number = first; number <= last; number++) numbers.add(number);
  }
  return numbers.size > 0 ? [...numbers].sort((a, b) => a - b) : null;
};

// ============================================================================
// EDIT
// ============================================================================

/**
 * The sign with this play count. The default is not written out, so a sign set to it equals one
 * that never had a count.
 */
const withTimes = ({ type, measureIndex }: RepeatSign, times?: number): RepeatSign => ({
  type,
  measureIndex,
  ...(times === undefined || times === REPEAT_TIMES.DEFAULT ? {} : { times }),
});

/** Put a sign on a measure, replacing the one of the same type there. */
export const setRepeatSign = (structure: RepeatStructure, sign: RepeatSign): RepeatStructure => ({
  repeatSigns: [
    ...(removeRepeatSign(structure, sign.type, sign.measureIndex).repeatSigns ?? []),
    withTimes(sign, sign.times),
  ],
  endings: structure.endings,
});

/** Take the sign of this type off a measure. */
export const removeRepeatSign = (
  { repeatSigns, endings }: RepeatStructure,
  type: RepeatSign['type'],
  measureIndex: number
): RepeatStructure => ({
  repeatSigns: repeatSigns?.filter(
    (sign) => sign.type !== type || sign.measureIndex !== measureIndex
  ),
  endings,
});

/** Put an ending over its measures, replacing every ending that has one of them. */
export const setEnding = (
  { repeatSigns, endings }: RepeatStructure,
  ending: Ending
): RepeatStructure => ({
  repeatSigns,
  endings: [
    ...(endings ?? []).filter(
      (other) =>
        other.endMeasureIndex < ending.startMeasureIndex ||
        other.startMeasureIndex > ending.endMeasureIndex
    ),
    ending,
  ],
});

/** Take away the ending that covers a measure. */
export const removeEndingAt = (
  structure: RepeatStructure,
  measureIndex: number
): RepeatStructure => {
  const found = findEndingAt(structure, measureIndex);
  return {
    repeatSigns: structure.repeatSigns,
    endings: structure.endings?.filter((ending) => ending !== found),
  };
};

// ============================================================================
// SECTIONS
// ============================================================================

/**
 * Where the music is cut by a repeat sign or the edge of an ending: the first measure of every
 * stretch between two cuts, closed by the measure count. `[0, count]` without repeats.
 */
export const getSectionBounds = (
  { repeatSigns, endings }: RepeatStructure,
  measureCount: number
): number[] => {
  const cuts = [
    ...(repeatSigns ?? []).map((sign) => sign.measureIndex + (sign.type === 'end' ? 1 : 0)),
    ...(endings ?? []).flatMap((ending) => [ending.startMeasureIndex, ending.endMeasureIndex + 1]),
  ].filter((cut) => cut > 0 && cut < measureCount);
  return [...new Set([0, ...cuts, measureCount])].sort((a, b) => a - b);
};

/**
 * The structure after its sections were re-barred one by one: every sign and ending keeps the
 * section it opens or closes. `before` and `after` are section bounds, index by index.
 */
export const moveToSections = (
  { repeatSigns, endings }: RepeatStructure,
  before: number[],
  after: number[]
): RepeatStructure => {
  const first = (measureIndex: number): number => after[before.indexOf(measureIndex)];
  const last = (measureIndex: number): number => after[before.indexOf(measureIndex + 1)] - 1;
  const measureCount = before[before.length - 1];
  return {
    repeatSigns: repeatSigns
      ?.filter((sign) => sign.measureIndex < measureCount)
      .map((sign) => ({
        ...sign,
        measureIndex: (sign.type === 'start' ? first : last)(sign.measureIndex),
      })),
    endings: endings
      ?.filter((ending) => ending.startMeasureIndex < measureCount)
      .map((ending) => ({
        ...ending,
        startMeasureIndex: first(ending.startMeasureIndex),
        endMeasureIndex: last(Math.min(ending.endMeasureIndex, measureCount - 1)),
      })),
  };
};

// ============================================================================
// MEASURES ADDED AND REMOVED
// ============================================================================

/**
 * Re-anchor the structure when a measure is INSERTED at `insertedIndex`. Signs and endings stay
 * on the music they were on, so a measure added before a `|:` or after a `:|` is outside the
 * repeat and one added between two measures of an ending is inside it. A measure added where
 * one ending follows another opens the later one: between them it would belong to no pass.
 */
export const shiftRepeatsForInsertedMeasure = (
  { repeatSigns, endings }: RepeatStructure,
  insertedIndex: number
): RepeatStructure => {
  const moved = (index: number): number => (index >= insertedIndex ? index + 1 : index);
  const afterEnding = endings?.some((ending) => ending.endMeasureIndex === insertedIndex - 1);
  return {
    repeatSigns: repeatSigns?.map((sign) => ({ ...sign, measureIndex: moved(sign.measureIndex) })),
    endings: endings?.map((ending) => ({
      ...ending,
      startMeasureIndex:
        afterEnding && ending.startMeasureIndex === insertedIndex
          ? insertedIndex
          : moved(ending.startMeasureIndex),
      endMeasureIndex: moved(ending.endMeasureIndex),
    })),
  };
};

/** Whether what opens at this measure is a section with an end sign and no start sign of its own. */
const opensUnsigned = ({ repeatSigns }: RepeatStructure, index: number): boolean =>
  [...(repeatSigns ?? [])].sort(bySign).find(({ measureIndex }) => measureIndex >= index)?.type ===
  'end';

/**
 * The structure without the ending that has only the measure at `deletedIndex`, and with the signs
 * and the numbers of the endings beside it set so that the passes stay what they were:
 *
 * - Without the endings of the first passes, "2." alone says nothing. The brackets go, and the
 *   section before them is a plain repeat.
 * - Without the ending of the last pass, that pass goes straight on after the section.
 * - In between, a pass without an ending cannot be written. It goes, and the numbers close up.
 */
const removeEmptiedEnding = (structure: RepeatStructure, deletedIndex: number): RepeatStructure => {
  const emptied = structure.endings?.find(
    ({ startMeasureIndex, endMeasureIndex }) =>
      startMeasureIndex === deletedIndex && endMeasureIndex === deletedIndex
  );
  if (!emptied) return structure;

  const without = removeEndingAt(structure, deletedIndex);
  const group = getEndingGroups(structure).find((endings) => endings.includes(emptied))!;
  const signs = getEndSignsUnder(structure, group);
  if (signs.length === 0) return without;

  const passes = Math.max(...signs.map((sign) => countPasses(sign, group)));
  const others = group.filter((ending) => ending !== emptied);
  const isOther = (index: number): boolean => others.includes(findEndingAt(structure, index)!);

  if (
    emptied.numbers.includes(1) &&
    others.every(({ numbers }) => numbers.length === 1 && numbers[0] === passes)
  ) {
    // Without the brackets a section after them that has no start sign would open under them.
    const next = group[group.length - 1].endMeasureIndex + 1;
    const needsStart = others.length > 0 && opensUnsigned(structure, next);
    return {
      repeatSigns: [
        ...structure
          .repeatSigns!.filter((sign) => sign.type === 'start' || !isOther(sign.measureIndex))
          .map((sign) => (signs.includes(sign) ? withTimes(sign, passes) : sign)),
        ...(needsStart ? [{ type: 'start' as const, measureIndex: next }] : []),
      ],
      endings: structure.endings?.filter((ending) => !group.includes(ending)),
    };
  }

  const numbersLeft = others.flatMap(({ numbers }) => numbers);
  const isLast = emptied.numbers.every((number) => number > Math.max(...numbersLeft));
  const closeUp = (number: number): number =>
    number - emptied.numbers.filter((removed) => removed < number).length;
  return {
    repeatSigns: without.repeatSigns
      ?.filter((sign) => sign.type === 'start' || sign.measureIndex !== deletedIndex)
      .map((sign) =>
        sign.type === 'end' && isOther(sign.measureIndex)
          ? withTimes(sign, isLast ? passes : passes - emptied.numbers.length)
          : sign
      ),
    endings: isLast
      ? without.endings
      : without.endings?.map((ending) =>
          others.includes(ending) ? { ...ending, numbers: ending.numbers.map(closeUp) } : ending
        ),
  };
};

/**
 * Re-anchor the structure when the measure at `deletedIndex` is REMOVED. What is left is played as
 * before: a `|:` passes to the next measure and a `:|`, with its count, to the one before. Only
 * when the measure was the whole repeated section do its signs go with it. An ending shrinks, and
 * goes with its last measure (see {@link removeEmptiedEnding}).
 *
 * @param measureCount - Number of measures before the removal
 */
export const shiftRepeatsForDeletedMeasure = (
  structure: RepeatStructure,
  deletedIndex: number,
  measureCount: number
): RepeatStructure => {
  const left = removeEmptiedEnding(structure, deletedIndex);
  const previous = deletedIndex - 1;
  const next = deletedIndex + 1;
  const has = (type: RepeatSign['type'], index: number): boolean =>
    !!findRepeatSign(left, type, index);
  const isClosedBefore =
    deletedIndex === 0 ||
    has('end', previous) ||
    getEndingGroups(left).some(
      (group) =>
        group.at(-1)!.endMeasureIndex === previous && getEndSignsUnder(left, group).length > 0
    );

  /** Where the sign stands afterwards, or null when it goes with the measure. */
  const newIndex = ({ type, measureIndex }: RepeatSign): number | null => {
    if (measureIndex !== deletedIndex) {
      return measureIndex > deletedIndex ? measureIndex - 1 : measureIndex;
    }
    if (type === 'end') return isClosedBefore || has('start', deletedIndex) ? null : previous;
    if (next >= measureCount || has('start', next)) return null;
    // The whole section goes, but one after it that opened where this one closed needs the sign.
    const isSpare = has('end', deletedIndex) && (isClosedBefore || !opensUnsigned(left, next));
    return isSpare ? null : deletedIndex;
  };

  return {
    repeatSigns: left.repeatSigns?.flatMap((sign) => {
      const measureIndex = newIndex(sign);
      return measureIndex === null ? [] : [{ ...sign, measureIndex }];
    }),
    endings: left.endings?.map((ending) => ({
      ...ending,
      startMeasureIndex:
        ending.startMeasureIndex > deletedIndex
          ? ending.startMeasureIndex - 1
          : ending.startMeasureIndex,
      endMeasureIndex:
        ending.endMeasureIndex >= deletedIndex
          ? ending.endMeasureIndex - 1
          : ending.endMeasureIndex,
    })),
  };
};
