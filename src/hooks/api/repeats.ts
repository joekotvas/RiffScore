import { MusicEditorAPI } from '@/api.types';
import {
  RemoveEndingCommand,
  RemoveRepeatSignCommand,
  SetEndingCommand,
  SetRepeatSignCommand,
} from '@/commands';
import { REPEAT_TIMES } from '@/constants';
import { refuse } from '@/refusals';
import {
  findEndingAt,
  findRepeatSign,
  formatEndingNumbers,
} from '@/services/repeats/RepeatStructure';
import { Ending, RepeatSign } from '@/types';
import { findEndingsProblem, findRepeatSignsProblem } from '@/utils/scoreStructure';
import { getSelectedMeasures } from '@/utils/selection';
import { APIContext } from './types';

type RepeatMethodNames = 'setRepeatSign' | 'removeRepeatSign' | 'setEnding' | 'removeEnding';

/**
 * Factory for the API's repeat signs and endings.
 * Without a measure the methods act on the selected ones. A call that would change nothing
 * reports success and leaves the undo history alone.
 *
 * @param ctx - Shared API context
 * @returns Partial API implementation for repeats
 *
 * @tested src/__tests__/ScoreAPI.repeats.test.tsx
 */
export const createRepeatMethods = (
  ctx: APIContext
): Pick<MusicEditorAPI, RepeatMethodNames> & ThisType<MusicEditorAPI> => {
  const refuseMeasure = (method: RepeatMethodNames): void =>
    ctx.setResult({ method, ...refuse('INVALID_MEASURE_INDEX') });

  const refuseRepeat = (method: RepeatMethodNames, problem: string): void =>
    ctx.setResult({
      method,
      ...refuse('INVALID_REPEAT', { message: `Invalid repeat: ${problem}` }),
    });

  const done = (method: RepeatMethodNames, message: string, details: object): void =>
    ctx.setResult({ ok: true, status: 'info', method, message, details: { ...details } });

  const isMeasure = (index: number | undefined): index is number =>
    Number.isInteger(index) && index! >= 0 && index! < ctx.getScore().staves[0].measures.length;

  const selectedFor = (type: RepeatSign['type']): number | undefined =>
    getSelectedMeasures(ctx.getSelection())?.[type === 'start' ? 'first' : 'last'];

  return {
    setRepeatSign(type, measureIndex = selectedFor(type), times) {
      if (!isMeasure(measureIndex)) {
        refuseMeasure('setRepeatSign');
        return this;
      }
      const sign: RepeatSign = { type, measureIndex, ...(times === undefined ? {} : { times }) };
      const problem = findRepeatSignsProblem([sign]);
      if (problem) {
        refuseRepeat('setRepeatSign', problem);
        return this;
      }
      const current = findRepeatSign(ctx.getScore(), type, measureIndex);
      const count = (other: RepeatSign): number => other.times ?? REPEAT_TIMES.DEFAULT;
      if (!current || count(current) !== count(sign)) ctx.dispatch(new SetRepeatSignCommand(sign));
      done('setRepeatSign', `Repeat ${type} set on measure ${measureIndex + 1}`, sign);
      return this;
    },

    removeRepeatSign(type, measureIndex = selectedFor(type)) {
      // A loaded score can have a sign past its last measure, which must be removable too.
      const current =
        measureIndex !== undefined && findRepeatSign(ctx.getScore(), type, measureIndex);
      if (measureIndex === undefined || (!current && !isMeasure(measureIndex))) {
        refuseMeasure('removeRepeatSign');
        return this;
      }
      if (current) ctx.dispatch(new RemoveRepeatSignCommand(type, measureIndex));
      done('removeRepeatSign', `No repeat ${type} on measure ${measureIndex + 1}`, {
        type,
        measureIndex,
      });
      return this;
    },

    setEnding(numbers, startMeasureIndex, endMeasureIndex) {
      const selected = getSelectedMeasures(ctx.getSelection());
      const first = startMeasureIndex ?? selected?.first;
      const last = endMeasureIndex ?? startMeasureIndex ?? selected?.last;
      if (!isMeasure(first) || !isMeasure(last)) {
        refuseMeasure('setEnding');
        return this;
      }
      const ending: Ending = { numbers, startMeasureIndex: first, endMeasureIndex: last };
      const problem = findEndingsProblem([ending]);
      if (problem) {
        refuseRepeat('setEnding', problem);
        return this;
      }
      ending.numbers = [...new Set(numbers)].sort((a, b) => a - b);
      const current = findEndingAt(ctx.getScore(), first);
      if (
        current?.startMeasureIndex !== first ||
        current.endMeasureIndex !== last ||
        current.numbers.join() !== ending.numbers.join()
      ) {
        ctx.dispatch(new SetEndingCommand(ending));
      }
      done('setEnding', `Ending ${formatEndingNumbers(ending.numbers)} set`, ending);
      return this;
    },

    removeEnding(measureIndex = selectedFor('start')) {
      const current = measureIndex !== undefined && findEndingAt(ctx.getScore(), measureIndex);
      if (measureIndex === undefined || (!current && !isMeasure(measureIndex))) {
        refuseMeasure('removeEnding');
        return this;
      }
      if (current) ctx.dispatch(new RemoveEndingCommand(measureIndex));
      done('removeEnding', `No ending over measure ${measureIndex + 1}`, { measureIndex });
      return this;
    },
  };
};
