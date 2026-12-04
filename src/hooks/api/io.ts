import { MusicEditorAPI } from '@/api.types';
import { Score } from '@/types';
import { APIContext } from './types';
import { LoadScoreCommand } from '@/commands';
import { validateScore } from '@/utils/validation';
import { readExternalScore } from '@/utils/scoreStructure';
import { generateABC } from '@/exporters/abcExporter';
import { generateMusicXML } from '@/exporters/musicXmlExporter';
import { chordExportPlan } from '@/exporters/chordPlacement';
import { toDisplayMeasureNumber } from '@/utils/measureIndex';
import { IMPORT_FORMAT_LABELS, importScoreData } from '@/importers';
import { generateStaves } from '@/utils/generateScore';
import { refuse } from '@/refusals';

/**
 * IO method names provided by this factory
 */
type IOMethodNames = 'loadScore' | 'reset' | 'export' | 'import';

/**
 * Factory for creating I/O and Lifecycle API methods.
 * Handles score loading, exporting, and resetting.
 *
 * Uses ThisType<MusicEditorAPI> so `this` is correctly typed without explicit casts.
 *
 * @param ctx - Shared API context
 * @returns Partial API implementation for I/O
 */
export const createIOMethods = (
  ctx: APIContext
): Pick<MusicEditorAPI, IOMethodNames> & ThisType<MusicEditorAPI> => {
  const { scoreRef, setResult } = ctx;

  return {
    loadScore(newScore) {
      /** @tested src/__tests__/ScoreAPI.modification.test.tsx */
      const { dispatch } = ctx;

      // Refuse a score the editor cannot hold BEFORE anything is dispatched: a staff without
      // measures, a measure without events, an event with an unknown note value. Loaded, such a
      // score replaces the live one and then throws from layout or export (#209, Lane G).
      const read = readExternalScore(newScore);
      if (!read.ok) {
        setResult({
          ok: false,
          status: 'error',
          method: 'loadScore',
          message: `Cannot load score: ${read.error}`,
          code: 'INVALID_SCORE',
          details: { error: read.error },
        });
        return this;
      }

      dispatch(new LoadScoreCommand(newScore));
      // A wholesale replace invalidates any pending undo-restore stash — its coord belongs to the
      // old score, and a loaded score may reuse authored ids that would spuriously resolve (#257).
      ctx.selectionEngine.clearPendingRestore();

      // Surface content-validity problems (over-full / incomplete-tuplet bars, grand-staff parity)
      // as a NON-blocking warning: the score still loads (so it can be fixed) but the caller is told.
      const validation = validateScore(read.score);
      setResult(
        validation.valid
          ? {
              ok: true,
              status: 'info',
              method: 'loadScore',
              message: 'Score loaded',
              details: { title: newScore.title, measures: newScore.staves[0]?.measures.length },
            }
          : {
              ok: true,
              status: 'warning',
              method: 'loadScore',
              message: `Score loaded with ${validation.errors.length} validation issue(s)`,
              code: 'SCORE_VALIDATION_WARNINGS',
              details: { title: newScore.title, errors: validation.errors },
            }
      );
      return this;
    },

    reset(template = 'grand', measures = 4) {
      const { dispatch } = ctx;
      // Default key signature 'C' (implied)
      const staves = generateStaves(template, measures, 'C');

      // Create a fresh score with default values (including BPM)
      const newScore: Score = {
        ...scoreRef.current,
        staves,
        title: 'New Score',
        bpm: 120, // Reset BPM to default
        chordTrack: [], // fresh staves have no events — drop the old chords (#242)
      };

      dispatch(new LoadScoreCommand(newScore));
      ctx.selectionEngine.clearPendingRestore(); // wholesale replace invalidates the stash (#257)
      setResult({
        ok: true,
        status: 'info',
        method: 'reset',
        message: 'Score reset',
        details: { template, measures },
      });
      return this;
    },

    /**
     * @tested src/__tests__/ScoreAPI.import.test.tsx
     */
    import(format, content) {
      const { dispatch } = ctx;

      if (format !== 'abc' && format !== 'json' && format !== 'musicxml') {
        setResult({
          method: 'import',
          ...refuse('IMPORT_NOT_IMPLEMENTED', { messageCtx: { format } }),
        });
        return this;
      }

      // Text, or the bytes of a file in any realm; anything else is refused by the importer.
      const result = importScoreData(content, format);
      if (!result.ok) {
        // Nothing was loaded: the current score is untouched.
        setResult({
          method: 'import',
          ...refuse('IMPORT_FAILED', { messageCtx: { error: result.error } }),
          details: { format, warnings: result.warnings },
        });
        return this;
      }

      const { score, warnings } = result;
      dispatch(new LoadScoreCommand(score));
      ctx.selectionEngine.clearPendingRestore(); // wholesale replace invalidates the stash (#257)

      const details = {
        format,
        title: score.title,
        staves: score.staves.length,
        measures: score.staves[0]?.measures.length ?? 0,
        warnings,
      };
      const label = format === 'musicxml' ? IMPORT_FORMAT_LABELS.musicxml : format.toUpperCase();
      setResult(
        warnings.length === 0
          ? {
              ok: true,
              status: 'info',
              method: 'import',
              message: `Imported ${label}`,
              details,
            }
          : {
              ok: true,
              status: 'warning',
              method: 'import',
              message: `Imported ${label} with ${warnings.length} warning(s)`,
              code: 'IMPORT_WARNINGS',
              details,
            }
      );
      return this;
    },

    /**
     * @tested src/__tests__/ScoreAPI.feedback.test.tsx
     */
    export(format) {
      // Commands update the engine synchronously; the React mirror can still contain the
      // pre-edit score when export is chained after a mutation, import, or undo (#323).
      const score = ctx.getScore();
      let output = '';

      try {
        if (format === 'json') {
          output = JSON.stringify(score, null, 2);
        } else if (format === 'abc') {
          output = generateABC(score, score.bpm);
        } else if (format === 'musicxml') {
          output = generateMusicXML(score);
        } else {
          // A hard failure (the export did not happen), distinct from the lenient NOT_IMPLEMENTED
          // stubs — so it keeps error severity / ok:false.
          setResult({
            method: 'export',
            ...refuse('EXPORT_NOT_IMPLEMENTED', { messageCtx: { format } }),
          });
          return ''; // Fail-safe: return empty string
        }

        // A chord symbol on a beat where no staff starts a note or rest has nowhere to go in
        // ABC or MusicXML. The export still succeeds, but it says what it left out.
        const omitted = format === 'json' ? [] : chordExportPlan(score, format).unplaced;
        const warnings = omitted.map(
          (chord) =>
            `Chord symbol "${chord.symbol}" in bar ${toDisplayMeasureNumber(chord.measure)} is not on the start of a note or rest and was left out`
        );
        setResult(
          warnings.length === 0
            ? {
                ok: true,
                status: 'info',
                method: 'export',
                message: `Exported to ${format}`,
                details: { format, length: output.length },
              }
            : {
                method: 'export',
                ...refuse('EXPORT_WARNINGS', {
                  message: `Exported to ${format} with ${warnings.length} warning(s)`,
                  details: { format, length: output.length, warnings },
                }),
              }
        );

        return output;
      } catch (e) {
        setResult({
          ok: false,
          status: 'error',
          method: 'export',
          message: `Export failed: ${e instanceof Error ? e.message : String(e)}`,
          code: 'EXPORT_FAILED',
        });
        return ''; // Fail-safe: return empty string
      }
    },
  };
};
