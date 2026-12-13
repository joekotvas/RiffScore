/**
 * useRepeatActions: what the selected measures carry, and the commands behind the toolbar's
 * repeat controls.
 */
import { renderHook } from '@testing-library/react';
import { Command } from '@/commands/types';
import { useRepeatActions } from '@/hooks/useRepeatActions';
import type { ScoreRepeatsGroup } from '@/hooks/score/types';
import { createDefaultSelection, Score, Selection } from '@/types';
import { end, ending, scoreWithRepeats, start } from '../fixtures/repeats';

/** A selection of one note in each of these measures of `scoreWithRepeats`. */
const select = (...measures: number[]): Selection => {
  const selectedNotes = measures.map((measureIndex) => ({
    staffIndex: 0,
    measureIndex,
    eventId: `m${measureIndex}-e`,
    noteId: `m${measureIndex}-n`,
  }));
  return { ...createDefaultSelection(), ...selectedNotes[0], selectedNotes };
};

const setup = (score: Score, selection: Selection) => {
  let current = score;
  const dispatch = jest.fn((command: Command) => {
    current = command.execute(current);
  });
  const { result } = renderHook(() => useRepeatActions(score, selection, dispatch));
  return {
    repeats: result.current,
    dispatch,
    /** The structure after an action. */
    after: (action: (repeats: ScoreRepeatsGroup) => void) => {
      action(result.current);
      return { signs: current.repeatSigns, endings: current.endings };
    },
  };
};

describe('what the selection carries', () => {
  test('the start of its first measure, the end of its last, the ending of its first', () => {
    const score = scoreWithRepeats(4, [start(1), end(2, 3)], [ending([1, 2], 1, 2)]);

    expect(setup(score, select(2, 1)).repeats).toMatchObject({
      canEdit: true,
      hasStart: true,
      playCount: 3,
      endingNumbers: [1, 2],
    });
    expect(setup(score, select(3)).repeats).toMatchObject({
      canEdit: true,
      hasStart: false,
      playCount: null,
      endingNumbers: null,
    });
  });

  test('an end repeat without a count is played twice', () => {
    expect(setup(scoreWithRepeats(1, [end(0)]), select(0)).repeats.playCount).toBe(2);
  });

  test('a selected measure without a selected note counts', () => {
    const selection = { ...createDefaultSelection(), measureIndex: 1 };
    expect(setup(scoreWithRepeats(2, [start(1)]), selection).repeats.hasStart).toBe(true);
  });
});

describe('repeat signs', () => {
  test('go on the first and the last selected measure', () => {
    expect(setup(scoreWithRepeats(4), select(1, 2)).after((r) => r.toggleStart()).signs).toEqual([
      start(1),
    ]);
    expect(setup(scoreWithRepeats(4), select(1, 2)).after((r) => r.toggleEnd()).signs).toEqual([
      end(2),
    ]);
  });

  test('come off again', () => {
    const score = scoreWithRepeats(2, [start(0), end(1)]);
    expect(setup(score, select(0, 1)).after((r) => r.toggleStart()).signs).toEqual([end(1)]);
    expect(setup(score, select(0, 1)).after((r) => r.toggleEnd()).signs).toEqual([start(0)]);
  });

  test('a play count puts the end repeat there if there is none', () => {
    expect(setup(scoreWithRepeats(2), select(1)).after((r) => r.setPlayCount(3)).signs).toEqual([
      end(1, 3),
    ]);
  });
});

describe('endings', () => {
  test('cover the selected measures', () => {
    expect(setup(scoreWithRepeats(4), select(2, 3)).after((r) => r.setEnding([1])).endings).toEqual(
      [ending([1], 2, 3)]
    );
  });

  test('keep their measures when only the numbers change', () => {
    const score = scoreWithRepeats(4, [end(2)], [ending([1], 1, 3)]);
    expect(setup(score, select(2)).after((r) => r.setEnding([1, 2])).endings).toEqual([
      ending([1, 2], 1, 3),
    ]);
  });

  test('are laid anew when the selection reaches past them', () => {
    const score = scoreWithRepeats(4, [], [ending([1], 1, 2)]);
    expect(setup(score, select(2, 3)).after((r) => r.setEnding([2])).endings).toEqual([
      ending([2], 2, 3),
    ]);
  });

  test('are removed at the selection', () => {
    const score = scoreWithRepeats(4, [], [ending([1], 1, 2)]);
    expect(setup(score, select(2)).after((r) => r.removeEnding()).endings).toBeUndefined();
  });
});

describe('an action with nothing to do dispatches nothing', () => {
  test('without a selection', () => {
    const { repeats, dispatch } = setup(scoreWithRepeats(2, [end(1)]), createDefaultSelection());

    expect(repeats.canEdit).toBe(false);
    repeats.toggleStart();
    repeats.toggleEnd();
    repeats.setPlayCount(3);
    repeats.setEnding([1]);
    repeats.removeEnding();
    expect(dispatch).not.toHaveBeenCalled();
  });

  test('for the play count and the ending that are there', () => {
    const score = scoreWithRepeats(2, [end(0)], [ending([1], 0)]);
    const { repeats, dispatch } = setup(score, select(0));

    repeats.setPlayCount(2);
    repeats.setEnding([1]);
    expect(dispatch).not.toHaveBeenCalled();
  });
});
