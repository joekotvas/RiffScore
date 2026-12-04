/**
 * Structural check for a score that arrives from outside the editor: `api.loadScore`, JSON
 * import, `config.score.staves`.
 *
 * This is about SHAPE, not music. A score whose arrays are missing, whose events carry a note
 * value the editor has never heard of, or whose tuplets are half-described cannot be held at
 * all: reading it throws, deep inside layout or an exporter, after it has already replaced the
 * live score. Such a score is refused whole, before migration and before any command runs.
 *
 * Musical problems in a well-formed score (an over-full bar, an incomplete tuplet, staves of
 * different lengths) are a different matter: the score loads so that it can be fixed, and
 * `validateScore` reports them as warnings.
 *
 * Deliberately NOT checked here: ids (a score without them draws, and has done so for hosts that
 * only display), and the values of key, meter and clef (unknown ones fall back to defaults).
 *
 * @tested src/__tests__/scoreStructure.test.ts
 */
import { Score, migrateScore } from '@/types';
import { findEventProblem, isBag, isCount } from './validation';

/** An optional field that, when present, must be of `type`. */
const optional = (
  bag: Record<string, unknown>,
  key: string,
  type: 'string' | 'number' | 'object'
): string | null => {
  const value = bag[key];
  if (value === undefined || value === null) return null;
  if (type === 'object') return isBag(value) ? null : `${key} must be an object`;
  if (type === 'number') {
    return typeof value === 'number' && Number.isFinite(value) ? null : `${key} must be a number`;
  }
  return typeof value === type ? null : `${key} must be a ${type}`;
};

/** A meter the editor can draw and count: `'none'`, or two positive whole numbers as `n/d`. */
const isMeter = (value: string): boolean => value === 'none' || /^[1-9]\d*\/[1-9]\d*$/.test(value);

const findChordTrackProblem = (chordTrack: unknown): string | null => {
  if (chordTrack === undefined || chordTrack === null) return null;
  if (!Array.isArray(chordTrack)) return 'chordTrack must be an array';
  for (let c = 0; c < chordTrack.length; c++) {
    const chord: unknown = chordTrack[c];
    const at = `chordTrack[${c}]`;
    if (!isBag(chord)) return `${at} must be an object`;
    if (typeof chord.symbol !== 'string') return `${at}.symbol must be a string`;
    if (typeof chord.quant !== 'number' || !Number.isFinite(chord.quant) || chord.quant < 0) {
      return `${at}.quant must be a number, zero or more`;
    }
    // A chord with no `measure` is the old score-wide format; migration places it.
    if (chord.measure !== undefined && !isCount(chord.measure)) {
      return `${at}.measure must be a whole number, zero or more`;
    }
  }
  return null;
};

/**
 * The first reason `score` is not a structurally sound score, with the path to it, or null.
 * Accepts anything: this is the function that decides whether the rest of the editor may
 * assume the shape in `Score`.
 */
export const findScoreStructureProblem = (score: unknown): string | null => {
  if (!isBag(score)) return 'the score must be an object';
  if (!Array.isArray(score.staves) || score.staves.length === 0) return 'missing or empty staves';

  const header =
    optional(score, 'title', 'string') ??
    optional(score, 'timeSignature', 'string') ??
    optional(score, 'keySignature', 'string') ??
    optional(score, 'bpm', 'number') ??
    optional(score, 'metadata', 'object') ??
    optional(score, 'layout', 'object');
  if (header) return header;
  if (typeof score.timeSignature === 'string' && !isMeter(score.timeSignature)) {
    return 'timeSignature must be a meter such as "4/4", or "none"';
  }
  if (isBag(score.metadata)) {
    const metadata = score.metadata;
    const field = ['title', 'composer', 'lyricist', 'copyright']
      .map((key) => optional(metadata, key, 'string'))
      .find(Boolean);
    if (field) return `metadata.${field}`;
  }

  for (let s = 0; s < score.staves.length; s++) {
    const staff: unknown = score.staves[s];
    const staffAt = `staves[${s}]`;
    if (!isBag(staff)) return `${staffAt} must be an object`;
    const staffHeader =
      optional(staff, 'clef', 'string') ?? optional(staff, 'keySignature', 'string');
    if (staffHeader) return `${staffAt}.${staffHeader}`;
    if (!Array.isArray(staff.measures)) return `${staffAt}.measures must be an array`;

    for (let m = 0; m < staff.measures.length; m++) {
      const measure: unknown = staff.measures[m];
      const measureAt = `${staffAt}.measures[${m}]`;
      if (!isBag(measure)) return `${measureAt} must be an object`;
      if (!Array.isArray(measure.events)) return `${measureAt}.events must be an array`;

      for (let e = 0; e < measure.events.length; e++) {
        const problem = findEventProblem(measure.events[e]);
        if (problem) return `${measureAt}.events[${e}] ${problem}`;
      }
    }
  }

  return findChordTrackProblem(score.chordTrack);
};

export type ExternalScore = { ok: true; score: Score } | { ok: false; error: string };

/**
 * Read a score handed in from outside. Returns it migrated to the current schema, or the reason
 * it cannot be held. Never throws, whatever it is given.
 */
export const readExternalScore = (input: unknown): ExternalScore => {
  const problem = findScoreStructureProblem(input);
  if (problem) return { ok: false, error: problem };
  try {
    const score = migrateScore(input);
    // Migration can bring other parts of the input into the staves (a legacy top-level
    // `measures`), so the result is checked as well.
    const migrated = findScoreStructureProblem(score);
    return migrated ? { ok: false, error: migrated } : { ok: true, score };
  } catch (e) {
    return {
      ok: false,
      error: `could not be read (${e instanceof Error ? e.message : String(e)})`,
    };
  }
};
