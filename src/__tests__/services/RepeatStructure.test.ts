import fc from 'fast-check';
import { getPlaybackOrder } from '@/services/repeats/PlaybackOrder';
import {
  findEndingAt,
  findRepeatSign,
  formatEndingNumbers,
  getEndingGroups,
  isEndingClosed,
  parseEndingNumbers,
  removeEndingAt,
  removeRepeatSign,
  setEnding,
  setRepeatSign,
  shiftRepeatsForDeletedMeasure,
  shiftRepeatsForInsertedMeasure,
  withRepeatStructure,
} from '@/services/repeats/RepeatStructure';
import { REPEAT_TIMES } from '@/constants';
import type { Ending, RepeatSign, Score } from '@/types';
import { end, ending, scoreWithRepeats, start } from '../fixtures/repeats';

describe('withRepeatStructure', () => {
  test('keeps signs and endings in the order of the music, a start before an end', () => {
    const score = withRepeatStructure(scoreWithRepeats(4), {
      repeatSigns: [end(2), start(2), start(0)],
      endings: [ending([2], 3), ending([1], 2)],
    });
    expect(score.repeatSigns).toEqual([start(0), start(2), end(2)]);
    expect(score.endings).toEqual([ending([1], 2), ending([2], 3)]);
  });

  test('a score with nothing repeated has no repeat fields', () => {
    const score = scoreWithRepeats(2, [end(1)], [ending([1], 1)]);
    expect(withRepeatStructure(score, { repeatSigns: [], endings: undefined })).toEqual(
      scoreWithRepeats(2)
    );
  });
});

describe('reading the structure', () => {
  const score = scoreWithRepeats(
    7,
    [start(1), end(3, 3)],
    [ending([1, 2], 2, 3), ending([3], 4), ending([1], 6)]
  );

  test('finds the sign of one type on a measure', () => {
    expect(findRepeatSign(score, 'end', 3)).toEqual(end(3, 3));
    expect(findRepeatSign(score, 'start', 3)).toBeUndefined();
    expect(findRepeatSign({}, 'start', 1)).toBeUndefined();
  });

  test('finds the ending over any of its measures', () => {
    expect(findEndingAt(score, 2)).toEqual(ending([1, 2], 2, 3));
    expect(findEndingAt(score, 3)).toEqual(ending([1, 2], 2, 3));
    expect(findEndingAt(score, 5)).toBeUndefined();
    expect(findEndingAt({}, 2)).toBeUndefined();
  });

  test('groups endings that follow each other', () => {
    expect(getEndingGroups(score).map((group) => group.length)).toEqual([2, 1]);
    expect(getEndingGroups({})).toEqual([]);
  });

  test('a number that comes again belongs to the next repeat', () => {
    const endings = [ending([1], 1), ending([2], 2), ending([1], 3), ending([2], 4)];
    expect(getEndingGroups({ endings }).map((group) => group.length)).toEqual([2, 2]);
  });

  test('a bracket is closed at an end repeat and at the end of the score', () => {
    const [first, second, last] = score.endings!;
    expect(isEndingClosed(score, first)).toBe(true);
    expect(isEndingClosed(score, second)).toBe(false);
    expect(isEndingClosed(score, last)).toBe(true);
  });
});

describe('ending numbers', () => {
  test.each([
    [[1], '1.'],
    [[1, 2], '1., 2.'],
    [[1, 2, 3], '1.-3.'],
    [[1, 3, 4, 5, 7], '1., 3.-5., 7.'],
  ])('%j reads %s', (numbers, label) => {
    expect(formatEndingNumbers(numbers)).toBe(label);
  });

  test.each([
    ['1', [1]],
    ['1.', [1]],
    ['1, 2', [1, 2]],
    ['2,1,2', [1, 2]],
    ['1-3', [1, 2, 3]],
    ['1.-3.', [1, 2, 3]],
    ['1,3-4', [1, 3, 4]],
  ])('reads %s', (text, numbers) => {
    expect(parseEndingNumbers(text)).toEqual(numbers);
  });

  test.each(['', 'Fine', '0', '3-1', '9999999999'])('%j has no pass in it', (text) => {
    expect(parseEndingNumbers(text)).toBeNull();
  });

  test('a range does not run past the most passes there can be', () => {
    expect(parseEndingNumbers('1-999999999')).toHaveLength(REPEAT_TIMES.MAX);
  });
});

describe('editing the structure', () => {
  test('a sign replaces the one of its type on the measure', () => {
    const structure = setRepeatSign({ repeatSigns: [start(1), end(1)] }, end(1, 3));
    expect(structure.repeatSigns).toEqual([start(1), end(1, 3)]);
    expect(setRepeatSign({}, start(0)).repeatSigns).toEqual([start(0)]);
  });

  test('the default play count is not written out', () => {
    expect(setRepeatSign({ repeatSigns: [end(1, 3)] }, end(1, 2)).repeatSigns).toEqual([end(1)]);
  });

  test('a removed sign leaves the others', () => {
    expect(removeRepeatSign({ repeatSigns: [start(1), end(1)] }, 'end', 1).repeatSigns).toEqual([
      start(1),
    ]);
  });

  test('an ending replaces the ones it overlaps', () => {
    const endings = [ending([1], 0), ending([1], 2, 3), ending([2], 4)];
    expect(setEnding({ endings }, ending([1, 2], 3)).endings).toEqual([
      ending([1], 0),
      ending([2], 4),
      ending([1, 2], 3),
    ]);
    expect(setEnding({}, ending([1], 0)).endings).toEqual([ending([1], 0)]);
  });

  test('an ending is removed by any of its measures', () => {
    const endings = [ending([1], 2, 3), ending([2], 4)];
    expect(removeEndingAt({ endings }, 3).endings).toEqual([ending([2], 4)]);
    expect(removeEndingAt({ endings }, 0).endings).toEqual(endings);
  });
});

describe('shiftRepeatsForInsertedMeasure', () => {
  const structure = {
    repeatSigns: [start(1), end(3)],
    endings: [ending([1], 2, 3), ending([2], 4)],
  };

  test('before the start sign: the whole repeat moves', () => {
    expect(shiftRepeatsForInsertedMeasure(structure, 1)).toEqual({
      repeatSigns: [start(2), end(4)],
      endings: [ending([1], 3, 4), ending([2], 5)],
    });
  });

  test('inside an ending: the ending grows', () => {
    expect(shiftRepeatsForInsertedMeasure(structure, 3)).toEqual({
      repeatSigns: [start(1), end(4)],
      endings: [ending([1], 2, 4), ending([2], 5)],
    });
  });

  test('between two endings: the later one opens with the new measure', () => {
    expect(shiftRepeatsForInsertedMeasure(structure, 4)).toEqual({
      repeatSigns: [start(1), end(3)],
      endings: [ending([1], 2, 3), ending([2], 4, 5)],
    });
  });

  test('after the repeat: nothing moves', () => {
    expect(shiftRepeatsForInsertedMeasure(structure, 5)).toEqual(structure);
  });

  test('is a no-op for a score without repeats', () => {
    expect(shiftRepeatsForInsertedMeasure({}, 0)).toEqual({});
  });
});

describe('shiftRepeatsForDeletedMeasure', () => {
  test('before the repeat: the whole repeat moves', () => {
    expect(
      shiftRepeatsForDeletedMeasure(
        { repeatSigns: [start(1), end(2)], endings: [ending([1], 2)] },
        0,
        4
      )
    ).toEqual({ repeatSigns: [start(0), end(1)], endings: [ending([1], 1)] });
  });

  test('the signs on a deleted measure pass to its neighbours inside the repeat', () => {
    const structure = { repeatSigns: [start(1), end(3, 3)] };
    expect(shiftRepeatsForDeletedMeasure(structure, 1, 5).repeatSigns).toEqual([
      start(1),
      end(2, 3),
    ]);
    expect(shiftRepeatsForDeletedMeasure(structure, 3, 5).repeatSigns).toEqual([
      start(1),
      end(2, 3),
    ]);
  });

  test('the signs go with the last measure of the section', () => {
    expect(
      shiftRepeatsForDeletedMeasure({ repeatSigns: [start(1), end(1)] }, 1, 3).repeatSigns
    ).toEqual([]);
    expect(shiftRepeatsForDeletedMeasure({ repeatSigns: [end(0)] }, 0, 3).repeatSigns).toEqual([]);
    expect(
      shiftRepeatsForDeletedMeasure({ repeatSigns: [end(0, 3), end(1)] }, 1, 3).repeatSigns
    ).toEqual([end(0, 3)]);
  });

  test('a start sign with no measure left to open, or one that has its own, goes', () => {
    expect(shiftRepeatsForDeletedMeasure({ repeatSigns: [start(2)] }, 2, 3).repeatSigns).toEqual(
      []
    );
    expect(
      shiftRepeatsForDeletedMeasure({ repeatSigns: [start(0), start(1)] }, 0, 3).repeatSigns
    ).toEqual([start(0)]);
  });

  test('an ending shrinks from either side', () => {
    const structure = { endings: [ending([1], 1, 3), ending([2], 4)] };
    const shrunk = [ending([1], 1, 2), ending([2], 3)];
    expect(shiftRepeatsForDeletedMeasure(structure, 1, 6).endings).toEqual(shrunk);
    expect(shiftRepeatsForDeletedMeasure(structure, 3, 6).endings).toEqual(shrunk);
  });

  test('without its first ending a repeat becomes a plain one', () => {
    expect(
      shiftRepeatsForDeletedMeasure(
        {
          repeatSigns: [start(0), end(1, 3)],
          endings: [ending([1, 2], 1), ending([3], 2), ending([1], 5)],
        },
        1,
        6
      )
    ).toEqual({ repeatSigns: [start(0), end(0, 3)], endings: [ending([1], 4)] });
  });

  test('without its last ending a repeat keeps the first', () => {
    expect(
      shiftRepeatsForDeletedMeasure(
        { repeatSigns: [end(1)], endings: [ending([1], 1), ending([2], 2)] },
        2,
        4
      )
    ).toEqual({ repeatSigns: [end(1)], endings: [ending([1], 1)] });
  });

  test('a section that opened where the deleted one closed gets its start sign', () => {
    const structure = { repeatSigns: [start(1), end(1), end(3)] };
    expect(shiftRepeatsForDeletedMeasure(structure, 1, 5).repeatSigns).toEqual([start(1), end(2)]);
    expect(
      shiftRepeatsForDeletedMeasure({ repeatSigns: [end(0), ...structure.repeatSigns] }, 1, 5)
        .repeatSigns
    ).toEqual([end(0), end(2)]);
  });

  test('the end sign of a measure that was played alone does not reach into the repeat before', () => {
    const structure = {
      repeatSigns: [end(1), end(3, 3)],
      endings: [ending([1], 1), ending([2], 2)],
    };
    expect(shiftRepeatsForDeletedMeasure(structure, 3, 5).repeatSigns).toEqual([end(1)]);
  });

  test('of three endings the two that are left are numbered without a gap', () => {
    const structure = {
      repeatSigns: [start(0), end(1), end(2, 3)],
      endings: [ending([1], 1), ending([2], 2), ending([3], 3)],
    };
    expect(shiftRepeatsForDeletedMeasure(structure, 1, 5)).toEqual({
      repeatSigns: [start(0), end(1)],
      endings: [ending([1], 1), ending([2], 2)],
    });
    expect(shiftRepeatsForDeletedMeasure(structure, 2, 5)).toEqual({
      repeatSigns: [start(0), end(1)],
      endings: [ending([1], 1), ending([2], 2)],
    });
  });

  test('brackets over music that never goes back are only shortened', () => {
    const endings = [ending([1], 1), ending([2], 2)];
    expect(shiftRepeatsForDeletedMeasure({ endings }, 1, 4)).toEqual({ endings: [ending([2], 1)] });
  });

  test('is a no-op for a score without repeats', () => {
    expect(shiftRepeatsForDeletedMeasure({}, 0, 2)).toEqual({});
  });

  test('changes the performance by the deleted measure and nothing else', () => {
    /** One part of a song: what goes before its endings, the passes of these, and its signs. */
    const part = fc.record({
      body: fc.integer({ min: 1, max: 2 }),
      endings: fc.constantFrom<number[][]>([], [[1]], [[1], [2]], [[1, 2], [3]]),
      endingLength: fc.integer({ min: 1, max: 2 }),
      isRepeated: fc.boolean(),
      hasStart: fc.boolean(),
      hasCount: fc.boolean(),
      closesLast: fc.boolean(),
    });

    fc.assert(
      fc.property(fc.array(part, { minLength: 1, maxLength: 3 }), fc.nat(), (parts, pick) => {
        const repeatSigns: RepeatSign[] = [];
        const endings: Ending[] = [];
        let count = 0;
        let isClosed = true; // a part can do without its `|:` only where the one before it closed
        for (const { body, endingLength, hasCount, ...shape } of parts) {
          const isRepeated = shape.isRepeated || shape.endings.length > 0;
          if (isRepeated && (shape.hasStart || !isClosed)) repeatSigns.push(start(count));
          count += body;
          const passes = Math.max(2, ...shape.endings.flat());
          const times = hasCount ? passes : undefined;
          if (isRepeated && shape.endings.length === 0) repeatSigns.push(end(count - 1, times));
          shape.endings.forEach((numbers, index) => {
            endings.push(ending(numbers, count, count + endingLength - 1));
            count += endingLength;
            const isLast = index > 0 && index === shape.endings.length - 1;
            if (!isLast || shape.closesLast) repeatSigns.push(end(count - 1, times));
          });
          isClosed = isRepeated;
        }

        const deleted = pick % count;
        const before = scoreWithRepeats(count, repeatSigns, endings);
        const after = withRepeatStructure(
          scoreWithRepeats(count - 1),
          shiftRepeatsForDeletedMeasure(before, deleted, count)
        );
        const order = (score: Score): number[] =>
          getPlaybackOrder(score).map(({ measureIndex }) => measureIndex);
        expect(order(after).map((index) => (index >= deleted ? index + 1 : index))).toEqual(
          order(before).filter((index) => index !== deleted)
        );
      }),
      { numRuns: 2000 }
    );
  });
});
