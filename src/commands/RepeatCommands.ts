import { Command } from './types';
import { Ending, RepeatSign, Score } from '@/types';
import {
  RepeatStructure,
  removeEndingAt,
  removeRepeatSign,
  setEnding,
  setRepeatSign,
  withRepeatStructure,
} from '@/services/repeats/RepeatStructure';

/**
 * An edit of the repeat structure alone: undo puts the structure back as it was.
 *
 * @tested src/__tests__/commands/repeats.test.ts
 */
abstract class RepeatCommand implements Command {
  public abstract readonly type: string;
  private previous: RepeatStructure = {};

  protected abstract edit(structure: RepeatStructure): RepeatStructure;

  execute(score: Score): Score {
    this.previous = score;
    return withRepeatStructure(score, this.edit(score));
  }

  undo(score: Score): Score {
    return withRepeatStructure(score, this.previous);
  }
}

/** Put a repeat sign on a measure, or change the play count of the one there. */
export class SetRepeatSignCommand extends RepeatCommand {
  public readonly type = 'SET_REPEAT_SIGN';

  constructor(private sign: RepeatSign) {
    super();
  }

  protected edit(structure: RepeatStructure): RepeatStructure {
    return setRepeatSign(structure, this.sign);
  }
}

/** Take a repeat sign off a measure. */
export class RemoveRepeatSignCommand extends RepeatCommand {
  public readonly type = 'REMOVE_REPEAT_SIGN';

  constructor(
    private signType: RepeatSign['type'],
    private measureIndex: number
  ) {
    super();
  }

  protected edit(structure: RepeatStructure): RepeatStructure {
    return removeRepeatSign(structure, this.signType, this.measureIndex);
  }
}

/** Put an ending bracket over a run of measures, in place of any it overlaps. */
export class SetEndingCommand extends RepeatCommand {
  public readonly type = 'SET_ENDING';

  constructor(private ending: Ending) {
    super();
  }

  protected edit(structure: RepeatStructure): RepeatStructure {
    return setEnding(structure, this.ending);
  }
}

/** Remove the ending bracket that covers a measure. */
export class RemoveEndingCommand extends RepeatCommand {
  public readonly type = 'REMOVE_ENDING';

  constructor(private measureIndex: number) {
    super();
  }

  protected edit(structure: RepeatStructure): RepeatStructure {
    return removeEndingAt(structure, this.measureIndex);
  }
}
