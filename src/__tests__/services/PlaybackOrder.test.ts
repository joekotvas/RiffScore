import { getPlaybackOrder } from '@/services/repeats/PlaybackOrder';
import type { Ending, RepeatSign } from '@/types';
import { end, ending, scoreWithRepeats, start } from '../fixtures/repeats';

/** The played measures, as indices. */
const played = (count: number, signs?: RepeatSign[], endings?: Ending[]): number[] =>
  getPlaybackOrder(scoreWithRepeats(count, signs, endings)).map(({ measureIndex }) => measureIndex);

describe('getPlaybackOrder', () => {
  test('a score without repeats is played as written', () => {
    expect(played(3)).toEqual([0, 1, 2]);
    expect(played(0)).toEqual([]);
  });

  test('a repeated section is played twice', () => {
    expect(played(4, [start(1), end(2)])).toEqual([0, 1, 2, 1, 2, 3]);
  });

  test('a play count is honoured', () => {
    expect(played(3, [start(1), end(1, 3)])).toEqual([0, 1, 1, 1, 2]);
  });

  test('an end sign without a start goes back to the beginning, then to the last end', () => {
    expect(played(4, [end(1), end(3)])).toEqual([0, 1, 0, 1, 2, 3, 2, 3]);
  });

  test('two repeated parts that meet on one bar line', () => {
    expect(played(4, [start(0), end(1), start(2), end(3, 3)])).toEqual([
      0, 1, 0, 1, 2, 3, 2, 3, 2, 3,
    ]);
  });

  test('a first and a second ending', () => {
    expect(played(5, [start(1), end(2)], [ending([1], 2), ending([2], 3)])).toEqual([
      0, 1, 2, 1, 3, 4,
    ]);
  });

  test('one ending for two passes and another for the third', () => {
    const order = getPlaybackOrder(
      scoreWithRepeats(6, [start(1), end(3, 3)], [ending([1, 2], 2, 3), ending([3], 4)])
    );
    expect(order.map(({ measureIndex }) => measureIndex)).toEqual([0, 1, 2, 3, 1, 2, 3, 1, 4, 5]);
    expect(order.map(({ pass }) => pass)).toEqual([1, 1, 1, 1, 2, 2, 2, 3, 3, 1]);
  });

  test('the numbers of the endings set the count when the sign gives none', () => {
    expect(played(5, [end(1), end(2)], [ending([1], 1), ending([2], 2), ending([3], 3)])).toEqual([
      0, 1, 0, 2, 0, 3, 4,
    ]);
  });

  test('a first ending with nothing marked as the second', () => {
    expect(played(4, [end(2)], [ending([1], 2)])).toEqual([0, 1, 2, 0, 1, 3]);
  });

  test('a last ending that is itself repeated does not start the count again', () => {
    expect(played(4, [end(1), end(2)], [ending([1], 1), ending([2], 2)])).toEqual([0, 1, 0, 2, 3]);
  });

  test('brackets over music that never goes back leave nothing out', () => {
    expect(played(4, [], [ending([1], 1), ending([2], 2)])).toEqual([0, 1, 2, 3]);
    expect(played(3, [end(1)], [ending([2], 2)])).toEqual([0, 1, 0, 1, 2]);
  });

  test('a start sign inside a section opens a new one', () => {
    expect(played(4, [start(0), start(1), end(2), end(3)])).toEqual([0, 1, 2, 1, 2, 3, 3]);
  });

  test('a start sign inside an ending repeats that ending on its own', () => {
    expect(
      played(4, [start(0), end(1), start(2), end(2)], [ending([1], 1), ending([2], 2)])
    ).toEqual([0, 1, 0, 2, 2, 3]);
    expect(
      played(5, [start(0), end(1), start(3), end(3, 3)], [ending([1], 1), ending([2], 2, 4)])
    ).toEqual([0, 1, 0, 2, 3, 3, 3, 4]);
  });

  test('an ending that reaches past the last measure ends with it', () => {
    expect(played(4, [start(0), end(1)], [ending([1], 1), ending([2], 2, 9)])).toEqual([
      0, 1, 0, 2, 3,
    ]);
  });

  test('signs past the end of the score are never reached', () => {
    expect(played(2, [start(5), end(7)], [ending([1], 6)])).toEqual([0, 1]);
  });

  test('the longest staff sets the number of measures', () => {
    const score = scoreWithRepeats(1);
    score.staves.push({ ...scoreWithRepeats(2).staves[0], id: 'staff-2' });
    expect(getPlaybackOrder(score)).toHaveLength(2);
  });
});
