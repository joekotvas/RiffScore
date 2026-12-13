import { useCallback } from 'react';
import {
  RemoveEndingCommand,
  RemoveRepeatSignCommand,
  SetEndingCommand,
  SetRepeatSignCommand,
} from '@/commands';
import { Command } from '@/commands/types';
import { REPEAT_TIMES } from '@/constants';
import { findEndingAt, findRepeatSign } from '@/services/repeats/RepeatStructure';
import { RepeatSign, Score, Selection } from '@/types';
import { getSelectedMeasures } from '@/utils/selection';
import type { ScoreRepeatsGroup } from './score/types';

/**
 * Repeats at the selection: what the selected measures carry, and the actions that change it.
 * A start repeat belongs on the first selected measure and an end repeat on the last. An ending
 * covers them all, unless they lie inside one already: then it is that one that changes.
 *
 * @param score - The score being edited
 * @param selection - Current selection; without one there is nothing to act on
 * @param dispatch - Command dispatcher
 *
 * @tested src/__tests__/hooks/useRepeatActions.test.ts
 */
export const useRepeatActions = (
  score: Score,
  selection: Selection,
  dispatch: (command: Command) => void
): ScoreRepeatsGroup => {
  const selected = getSelectedMeasures(selection);
  const first = selected?.first ?? -1;
  const last = selected?.last ?? -1;

  const hasStart = !!findRepeatSign(score, 'start', first);
  const endSign = findRepeatSign(score, 'end', last);
  const playCount = endSign ? (endSign.times ?? REPEAT_TIMES.DEFAULT) : null;
  const ending = findEndingAt(score, first);

  const toggle = useCallback(
    (type: RepeatSign['type'], measureIndex: number, isSet: boolean) => {
      if (measureIndex < 0) return;
      dispatch(
        isSet
          ? new RemoveRepeatSignCommand(type, measureIndex)
          : new SetRepeatSignCommand({ type, measureIndex })
      );
    },
    [dispatch]
  );

  return {
    canEdit: selected !== null,
    hasStart,
    playCount,
    endingNumbers: ending?.numbers ?? null,

    toggleStart: useCallback(() => toggle('start', first, hasStart), [toggle, first, hasStart]),

    toggleEnd: useCallback(
      () => toggle('end', last, playCount !== null),
      [toggle, last, playCount]
    ),

    setPlayCount: useCallback(
      (times: number) => {
        if (last < 0 || times === playCount) return;
        dispatch(new SetRepeatSignCommand({ type: 'end', measureIndex: last, times }));
      },
      [dispatch, last, playCount]
    ),

    setEnding: useCallback(
      (numbers: number[]) => {
        if (first < 0 || numbers.join() === ending?.numbers.join()) return;
        const range =
          ending && last <= ending.endMeasureIndex
            ? ending
            : { startMeasureIndex: first, endMeasureIndex: last };
        dispatch(new SetEndingCommand({ ...range, numbers }));
      },
      [dispatch, first, last, ending]
    ),

    removeEnding: useCallback(() => {
      if (ending) dispatch(new RemoveEndingCommand(first));
    }, [dispatch, first, ending]),
  };
};
