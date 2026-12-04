import { MusicEditorAPI } from '@/api.types';
import { ReplaceMeasuresCommand } from '@/commands/ReplaceMeasuresCommand';
import { refuse, RefusalCode, RefuseOptions } from '@/refusals';
import { repairSelection } from '@/utils/selectionRepair';
import { validateMeasureReplacement } from '@/utils/validation';
import { APIContext } from './types';

/**
 * Factory for the API's whole-measure replacement: the validated, revision-checked way for music
 * prepared outside the editor to enter the score.
 *
 * @see docs/adr/021-revision-checked-measure-replacement.md
 * @tested src/__tests__/ScoreAPI.replaceMeasures.test.tsx
 */
export const createReplacementMethods = (
  ctx: APIContext
): Pick<MusicEditorAPI, 'replaceMeasures'> & ThisType<MusicEditorAPI> => ({
  replaceMeasures(change) {
    const refused = (code: RefusalCode, options?: RefuseOptions) => {
      ctx.setResult({ method: 'replaceMeasures', ...refuse(code, options) });
      return this;
    };

    const { staffIndex, measureIndex, measures, baseRevision } = change ?? {};
    const revision = ctx.getRevision();
    if (baseRevision !== undefined && baseRevision !== revision) {
      return refused('STALE_REVISION', { details: { baseRevision, revision } });
    }

    const score = ctx.getScore();
    const staff = Number.isInteger(staffIndex) ? score.staves[staffIndex] : undefined;
    if (!staff) return refused('INVALID_STAFF');

    const inRange =
      Array.isArray(measures) &&
      measures.length > 0 &&
      Number.isInteger(measureIndex) &&
      measureIndex >= 0 &&
      measureIndex + measures.length <= staff.measures.length;
    if (!inRange) {
      return refused('INVALID_MEASURE_INDEX', {
        message: 'The measures to replace are not all in the staff',
        details: { measureIndex, count: measures?.length, available: staff.measures.length },
      });
    }

    const errors = validateMeasureReplacement(score, staffIndex, measureIndex, measures);
    if (errors.length) return refused('INVALID_MEASURE_CONTENT', { details: { errors } });

    ctx.dispatch(new ReplaceMeasuresCommand(staffIndex, measureIndex, measures));
    if (ctx.getRevision() === revision) return refused('CHANGE_REFUSED');

    // Events in the replaced measures are gone; drop them from the selection in the same turn
    // rather than leaving a stale coordinate until the next render.
    const selection = ctx.getSelection();
    const repaired = repairSelection(selection, ctx.getScore());
    if (repaired !== selection) ctx.syncSelection(repaired);

    ctx.setResult({
      ok: true,
      status: 'info',
      method: 'replaceMeasures',
      message: `Replaced ${measures.length} measure${measures.length === 1 ? '' : 's'}`,
      details: { staffIndex, measureIndex, count: measures.length, revision: ctx.getRevision() },
    });
    return this;
  },
});
