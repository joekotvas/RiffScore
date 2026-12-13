/**
 * Export-time normalization (#242).
 *
 * The editor leaves a shift-left-deleted measure UNDER-FULL (its trailing space is implicit),
 * but MusicXML/ABC want a complete bar. This materializes the implicit trailing space as rests
 * FOR EXPORT ONLY — it returns a new event array and never mutates the stored model. A measure
 * marked as short is complete at the length of its music; full/partial-tuplet bars are left
 * untouched.
 *
 * Reserved tuplet slots need no handling here: they're already materialized `isRest` events that
 * count toward the measure's quants and export as rests, so a tuplet bar reads as full.
 *
 * @tested src/__tests__/exporters/exportNormalize.test.ts
 */
import { Measure, Score, ScoreEvent, ScoreMetadata } from '@/types';
import { DEFAULT_SCORE_METADATA } from '@/config';
import { getMeasureCapacity } from '@/constants';
import { getBarLengths } from '@/services/MeasureTiming';
import { sumQuants } from '@/utils/tuplet';
import { createRestsForRange } from '@/utils/entry/insertion';

/** The events of a measure with rests after them, up to `span` (the length its bar is written at). */
export const padMeasureForExport = (measure: Measure, span: number): ScoreEvent[] => {
  const events = measure.events;
  if (!Number.isFinite(span)) return events; // no meter — no length to fill
  // An empty bar — e.g. one the grand-staff parity padding adds after a reflow — must export as a
  // full-bar rest, not a content-free measure (which is invalid MusicXML/ABC). The renderer
  // materializes its own whole-bar rest, but exporters go through here, so do it here too.
  if (events.length === 0) return createRestsForRange(span);

  const { quants, partialTuplet } = sumQuants(events);
  if (partialTuplet) return events; // mid-edit / broken bar — don't fabricate rests

  const deficit = span - quants;
  if (deficit <= 0) return events; // full (or over) — nothing to pad

  return [...events, ...createRestsForRange(deficit)];
};

/**
 * The events written for each bar of `score`.
 *
 * Every staff of a bar lasts as long as the bar does, whether the meter says how long that is or,
 * for a short or unmetered bar, the longest staff. An ABC reader counts bars by what is in them,
 * so one written as nothing would pull every later bar of that voice, and every chord symbol in
 * it, one bar early. A pickup or unmetered bar every staff leaves empty is still nothing, in all
 * voices alike.
 */
export const exportBarEvents = (
  score: Score
): ((measure: Measure, measureIndex: number) => ScoreEvent[]) => {
  const isMetered = Number.isFinite(getMeasureCapacity(score.timeSignature || '4/4'));
  const bars = getBarLengths(score);
  return (measure, measureIndex) => {
    // Without a meter nothing says that a bar with notes in it is unfinished.
    if (!isMetered && measure.events.length > 0) return measure.events;
    const { span } = bars[measureIndex];
    // Rests are spelled on the 64th grid, so a length off it (a tuplet left unfinished in the
    // other staff) is rounded: a bar a shade short still keeps every later bar in its place,
    // and a bar left out does not.
    return span > 0 ? padMeasureForExport(measure, Math.max(1, Math.round(span))) : [];
  };
};

/**
 * The metadata an export header is written from. A title is always present: the score's own
 * metadata first, then the legacy top-level `title`, then the default.
 */
export const metadataForExport = (score: Score): ScoreMetadata => ({
  ...score.metadata,
  title: score.metadata?.title ?? score.title ?? DEFAULT_SCORE_METADATA.title,
});
