import { Measure, Score } from '@/types';
import { Command } from './types';

/**
 * Replaces a run of whole measures on one staff, one for one, as a single undoable step.
 *
 * This is how music prepared outside the editor (a generated accompaniment, a transformed
 * passage) enters the score: the command owns a private copy of the incoming measures and the
 * measures it displaced, so undo and redo restore exactly those results without consulting
 * whatever produced them. Other staves, the chord track and the measure count are untouched.
 *
 * The command only applies a range that exists; checking the content is the caller's job
 * (see `validateMeasureReplacement`, used by `api.replaceMeasures`).
 *
 * @tested src/__tests__/ReplaceMeasuresCommand.test.ts
 */
export class ReplaceMeasuresCommand implements Command {
  public readonly type = 'REPLACE_MEASURES';
  private readonly measures: Measure[];
  private replaced: Measure[] = [];

  constructor(
    private staffIndex: number,
    private measureIndex: number,
    measures: Measure[]
  ) {
    this.measures = JSON.parse(JSON.stringify(measures));
  }

  execute(score: Score): Score {
    const measures = score.staves[this.staffIndex]?.measures;
    const end = this.measureIndex + this.measures.length;
    if (!measures || !this.measures.length || this.measureIndex < 0 || end > measures.length) {
      return score;
    }
    this.replaced = measures.slice(this.measureIndex, end);
    return this.put(score, this.measures);
  }

  undo(score: Score): Score {
    return this.replaced.length ? this.put(score, this.replaced) : score;
  }

  private put(score: Score, measures: Measure[]): Score {
    return {
      ...score,
      staves: score.staves.map((staff, index) => {
        if (index !== this.staffIndex) return staff;
        const next = [...staff.measures];
        next.splice(this.measureIndex, measures.length, ...measures);
        return { ...staff, measures: next };
      }),
    };
  }
}
