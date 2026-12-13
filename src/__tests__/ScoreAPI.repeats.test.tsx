/**
 * ScoreAPI Repeats Tests
 *
 * setRepeatSign, removeRepeatSign, setEnding, removeEnding: what they do to the score, what they
 * default to, and what they refuse.
 *
 * @see createRepeatMethods
 */

import { act, render } from '@testing-library/react';
import { RiffScore } from '../RiffScore';
import type { MusicEditorAPI } from '../api.types';
import type { Ending, RepeatSign } from '../types';
import { end, ending, scoreWithRepeats, start } from './fixtures/repeats';

/** An editor on five whole-note measures, `m0` to `m4`. */
const openScore = (repeatSigns?: RepeatSign[], endings?: Ending[]): MusicEditorAPI => {
  render(<RiffScore id="repeats" config={{ score: scoreWithRepeats(5, repeatSigns, endings) }} />);
  return window.riffScore.get('repeats')!;
};

describe('setRepeatSign', () => {
  test('puts a sign on the named measure, undoably', () => {
    const api = openScore();

    act(() => {
      api.setRepeatSign('start', 1).setRepeatSign('end', 3, 3);
    });
    expect(api.getScore().repeatSigns).toEqual([start(1), end(3, 3)]);
    expect(api.result).toMatchObject({ ok: true, method: 'setRepeatSign' });

    act(() => {
      api.undo().undo();
    });
    expect(api.getScore().repeatSigns).toBeUndefined();
  });

  test('acts on the selected measures: a start on the first, an end on the last', () => {
    const api = openScore();

    act(() => {
      api.select(1).selectRangeTo(3, 0, 0).setRepeatSign('start').setRepeatSign('end');
    });
    expect(api.getScore().repeatSigns).toEqual([start(1), end(3)]);
  });

  test('changes the play count of the sign that is there', () => {
    const api = openScore([end(1)]);

    act(() => {
      api.setRepeatSign('end', 1, 4);
    });
    expect(api.getScore().repeatSigns).toEqual([end(1, 4)]);
  });

  test('changes nothing when the sign is already there', () => {
    const api = openScore([start(0), end(1)]);
    const before = api.getRevision();

    act(() => {
      api.setRepeatSign('start', 0).setRepeatSign('end', 1, 2);
    });
    expect(api.ok).toBe(true);
    expect(api.getRevision()).toBe(before);
  });

  test.each([
    ['a measure past the end', 5],
    ['a negative measure', -1],
    ['a fraction', 0.5],
  ])('refuses %s', (_name, measureIndex) => {
    const api = openScore();

    act(() => {
      api.setRepeatSign('end', measureIndex);
    });
    expect(api.result).toMatchObject({ ok: false, code: 'INVALID_MEASURE_INDEX' });
    expect(api.getScore().repeatSigns).toBeUndefined();
  });

  test.each([1, 0, 2.5, 100, NaN])('refuses a play count of %s', (times) => {
    const api = openScore();

    act(() => {
      api.setRepeatSign('end', 1, times);
    });
    expect(api.result).toMatchObject({ ok: false, code: 'INVALID_REPEAT' });
    expect(api.result?.message).toContain('times must be a whole number from 2 to 99');
    expect(api.getScore().repeatSigns).toBeUndefined();
  });

  test('refuses a play count on a start sign', () => {
    const api = openScore();

    act(() => {
      api.setRepeatSign('start', 1, 3);
    });
    expect(api.result).toMatchObject({ ok: false, code: 'INVALID_REPEAT' });
    expect(api.getScore().repeatSigns).toBeUndefined();
  });

  test('refuses a sign that is neither start nor end', () => {
    const api = openScore();

    act(() => {
      api.setRepeatSign('segno' as 'start', 1);
    });
    expect(api.result).toMatchObject({ ok: false, code: 'INVALID_REPEAT' });
  });
});

describe('removeRepeatSign', () => {
  test('takes the sign off the named or the selected measure', () => {
    const api = openScore([start(1), end(1), end(3)]);

    act(() => {
      api.removeRepeatSign('end', 1);
    });
    expect(api.getScore().repeatSigns).toEqual([start(1), end(3)]);

    act(() => {
      api.select(3).removeRepeatSign('end');
    });
    expect(api.getScore().repeatSigns).toEqual([start(1)]);
  });

  test('changes nothing on a measure without the sign', () => {
    const api = openScore([start(1)]);
    const before = api.getRevision();

    act(() => {
      api.removeRepeatSign('end', 1);
    });
    expect(api.ok).toBe(true);
    expect(api.getRevision()).toBe(before);
  });

  test('takes off a sign that was loaded past the last measure', () => {
    const api = openScore([end(1), end(9)]);

    act(() => {
      api.removeRepeatSign('end', 9);
    });
    expect(api.ok).toBe(true);
    expect(api.getScore().repeatSigns).toEqual([end(1)]);
  });

  test('refuses a measure that does not exist', () => {
    const api = openScore();

    act(() => {
      api.removeRepeatSign('end', 9);
    });
    expect(api.result).toMatchObject({ ok: false, code: 'INVALID_MEASURE_INDEX' });
  });
});

describe('setEnding', () => {
  test('puts a bracket over the named measures', () => {
    const api = openScore();

    act(() => {
      api.setEnding([2, 1, 2], 1, 2).setEnding([3], 3);
    });
    expect(api.getScore().endings).toEqual([ending([1, 2], 1, 2), ending([3], 3)]);
  });

  test('covers the selected measures', () => {
    const api = openScore();

    act(() => {
      api.select(2).selectRangeTo(3, 0, 0).setEnding([1]);
    });
    expect(api.getScore().endings).toEqual([ending([1], 2, 3)]);
  });

  test('changes nothing when the ending is already there', () => {
    const api = openScore(undefined, [ending([1, 2], 1, 2)]);
    const before = api.getRevision();

    act(() => {
      api.setEnding([2, 1], 1, 2);
    });
    expect(api.ok).toBe(true);
    expect(api.getRevision()).toBe(before);
  });

  test.each([
    ['other numbers', [3], 1, 2],
    ['an earlier start', [1, 2], 0, 2],
    ['an earlier end', [1, 2], 1, 1],
  ])('replaces the ending by one with %s', (_name, numbers, first, last) => {
    const api = openScore(undefined, [ending([1, 2], 1, 2)]);

    act(() => {
      api.setEnding(numbers, first, last);
    });
    expect(api.getScore().endings).toEqual([ending(numbers, first, last)]);
  });

  test('refuses numbers no pass can have, and an end before the start', () => {
    const api = openScore();

    for (const numbers of [[], [0], [1.5], [100]]) {
      act(() => {
        api.setEnding(numbers, 1);
      });
      expect(api.result).toMatchObject({ ok: false, code: 'INVALID_REPEAT' });
    }
    act(() => {
      api.setEnding([1], 3, 2);
    });
    expect(api.result).toMatchObject({ ok: false, code: 'INVALID_REPEAT' });
    expect(api.getScore().endings).toBeUndefined();
  });

  test('refuses measures that do not exist', () => {
    const api = openScore();

    act(() => {
      api.setEnding([1], 3, 5);
    });
    expect(api.result).toMatchObject({ ok: false, code: 'INVALID_MEASURE_INDEX' });
  });
});

describe('removeEnding', () => {
  test('removes the ending that covers the named or the selected measure', () => {
    const api = openScore(undefined, [ending([1], 1, 2), ending([2], 3)]);

    act(() => {
      api.removeEnding(2);
    });
    expect(api.getScore().endings).toEqual([ending([2], 3)]);

    act(() => {
      api.select(3).removeEnding();
    });
    expect(api.getScore().endings).toBeUndefined();
  });

  test('changes nothing where there is no ending', () => {
    const api = openScore();
    const before = api.getRevision();

    act(() => {
      api.removeEnding(0);
    });
    expect(api.ok).toBe(true);
    expect(api.getRevision()).toBe(before);
  });

  test('removes an ending that was loaded past the last measure', () => {
    const api = openScore(undefined, [ending([1], 1), ending([2], 8)]);

    act(() => {
      api.removeEnding(8);
    });
    expect(api.ok).toBe(true);
    expect(api.getScore().endings).toEqual([ending([1], 1)]);
  });

  test('refuses a measure that does not exist', () => {
    const api = openScore();

    act(() => {
      api.removeEnding(9);
    });
    expect(api.result).toMatchObject({ ok: false, code: 'INVALID_MEASURE_INDEX' });
  });
});

test('without a measure and without a selection every method is refused', () => {
  const api = openScore([end(1)], [ending([1], 1)]);
  const before = api.getRevision();
  act(() => {
    api.deselectAll();
  });

  for (const call of [
    () => api.setRepeatSign('end'),
    () => api.removeRepeatSign('end'),
    () => api.setEnding([1]),
    () => api.removeEnding(),
  ]) {
    act(() => {
      call();
    });
    expect(api.result).toMatchObject({ ok: false, code: 'INVALID_MEASURE_INDEX' });
  }
  expect(api.getRevision()).toBe(before);
});
