/**
 * Export-time normalization (#242).
 *
 * The editor leaves a shift-left-deleted measure UNDER-FULL (its trailing space is implicit),
 * but MusicXML/ABC want a complete bar. This materializes the implicit trailing space as rests
 * FOR EXPORT ONLY — it returns a new event array and never mutates the stored model. Pickup and
 * empty (whole-rest) measures, and full/partial-tuplet bars, are left untouched.
 *
 * Reserved tuplet slots need no handling here: they're already materialized `isRest` events that
 * count toward the measure's quants and export as rests, so a tuplet bar reads as full.
 */
import { Measure, Score, ScoreEvent, ScoreMetadata } from '@/types';
import { DEFAULT_SCORE_METADATA } from '@/config';
import { getMeasureCapacity } from '@/constants';
import { sumQuants } from '@/utils/tuplet';
import { createRestsForRange } from '@/utils/entry/insertion';

export const padMeasureForExport = (measure: Measure, capacity: number): ScoreEvent[] => {
  const events = measure.events;
  if (measure.isPickup || !Number.isFinite(capacity)) return events; // genuinely short — leave as-is
  // An empty (non-pickup) bar — e.g. one the grand-staff parity padding adds after a reflow — must
  // export as a full-bar rest, not a content-free measure (which is invalid MusicXML/ABC). The
  // renderer materializes its own whole-bar rest, but exporters go through here, so do it here too.
  if (events.length === 0) return createRestsForRange(capacity);

  const { quants, partialTuplet } = sumQuants(events);
  if (partialTuplet) return events; // mid-edit / broken bar — don't fabricate rests

  const deficit = capacity - quants;
  if (deficit <= 0) return events; // full (or over) — nothing to pad

  return [...events, ...createRestsForRange(deficit)];
};

/**
 * The events ABC writes for each bar of `score`.
 *
 * A pickup or unmetered bar has no fixed length, so one that a staff leaves empty is not padded:
 * it would be written as nothing at all. An ABC reader counts bars by what is in them, so every
 * later bar of that voice, and every chord symbol in it, would land one bar early. Such a bar is
 * filled with rests for as long as the bar lasts in the other staves. A bar every staff leaves
 * empty is still written as nothing, in all voices alike.
 */
export const abcBarEvents = (
  score: Score
): ((measure: Measure, measureIndex: number) => ScoreEvent[]) => {
  const capacity = getMeasureCapacity(score.timeSignature || '4/4');
  const staves = score.staves ?? [];
  return (measure, measureIndex) => {
    const events = padMeasureForExport(measure, capacity);
    if (events.length > 0) return events;
    const span = Math.max(
      0,
      ...staves.map((staff) => {
        const { quants, partialTuplet } = sumQuants(staff.measures[measureIndex]?.events ?? []);
        return partialTuplet ? 0 : quants;
      })
    );
    const whole = Math.round(span);
    // Rests are spelled on the 64th grid; a length off it is left to the bar's own content.
    return whole > 0 && Math.abs(whole - span) < 1e-6 ? createRestsForRange(whole) : [];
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
