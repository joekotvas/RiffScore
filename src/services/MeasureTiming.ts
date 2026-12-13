import type { Measure, Score } from '@/types';
import { getMeasureCapacity } from '@/constants';
import { QUANT_EPSILON, sumQuants } from '@/utils/tuplet';
import { getPlaybackOrder, PlayedMeasure } from './repeats/PlaybackOrder';

/** Finite timeline grid, separate from the unlimited entry capacity of meter-free music. */
export interface MeasureTiming {
  spans: number[];
  starts: number[];
  total: number;
}

/**
 * Whether the music leaves a bar short of the meter. That is a property of the bar, not of one
 * staff: there is music in it, and no staff fills it. A tuplet that is not complete says nothing.
 */
export const isBarUnderFull = (bar: Measure[], capacity: number): boolean => {
  const lengths = bar.map(({ events }) => sumQuants(events));
  return (
    Number.isFinite(capacity) &&
    lengths.some(({ quants }) => quants > 0) &&
    lengths.every(
      ({ quants, partialTuplet }) => !partialTuplet && quants < capacity - QUANT_EPSILON
    )
  );
};

/** How long a bar is played and written, the same in every staff. */
export interface BarLength {
  /** Length of the bar in quants */
  span: number;

  /** The bar is meant to be shorter than the meter (a pickup, a part of a cut bar) */
  isShort: boolean;
}

/**
 * The length of every bar: what the meter says, or for a measure marked as short the length of the
 * longest staff. The mark on a measure that is full says nothing, and neither does one on a measure
 * without music: only the pickup may be empty. An unmetered bar lasts as long as its longest staff.
 */
export const getBarLengths = (score: Score): BarLength[] => {
  const capacity = getMeasureCapacity(score.timeSignature);
  const isMetered = Number.isFinite(capacity);
  const staves = score.staves ?? [];
  const count = Math.max(0, ...staves.map((staff) => staff.measures.length));
  return Array.from({ length: count }, (_, index) => {
    const measures = staves.flatMap((staff) => staff.measures[index] ?? []);
    const length = Math.max(0, ...measures.map(({ events }) => sumQuants(events).quants));
    const isShort =
      measures.some((measure) => measure.isPickup) &&
      length < capacity &&
      (index === 0 || (isMetered && length > 0));
    return { span: isShort || !isMetered ? length : capacity, isShort };
  });
};

/** Unmetered bars last as long as their longest staff; explicit barlines still synchronize staves. */
export const getMeasureTiming = (score: Score, includePickups = false): MeasureTiming => {
  const capacity = getMeasureCapacity(score.timeSignature);
  const spans = getBarLengths(score).map(({ span }) =>
    Number.isFinite(capacity) && !includePickups ? capacity : span
  );
  const starts: number[] = [];
  let total = 0;
  for (const span of spans) {
    starts.push(total);
    total += span;
  }
  return { spans, starts, total };
};

/** A measure of the performance, with its place in it. */
export interface PlayedMeasureTiming extends PlayedMeasure {
  /** Quants from the start of the performance */
  start: number;
  /** Length in quants; a pickup lasts as long as its music */
  span: number;
}

/** The performance on the time grid: every measure as often as its repeats have it played. */
export const getPlaybackTiming = (
  score: Score
): { measures: PlayedMeasureTiming[]; total: number } => {
  const { spans } = getMeasureTiming(score, true);
  let total = 0;
  const measures = getPlaybackOrder(score).map((played) => {
    const start = total;
    total += spans[played.measureIndex];
    return { ...played, start, span: spans[played.measureIndex] };
  });
  return { measures, total };
};

/** Resolve the requested musical position, including rests and chord-only passages.
 * Shared by UI and API playback so neither silently seeks ahead to the next melody note.
 * A measure that is not played on `pass` (a second ending on the first) is found on its own. */
export const getPlaybackOffset = (
  score: Score,
  bpm: number,
  measureIndex = 0,
  quant = 0,
  pass = 1
): number => {
  const { measures, total } = getPlaybackTiming(score);
  const index = Number.isFinite(measureIndex) ? Math.max(0, Math.floor(measureIndex)) : 0;
  const local = Number.isFinite(quant) ? Math.max(0, quant) : 0;
  const visits = measures.filter((played) => played.measureIndex === index);
  const played = visits.find((visit) => visit.pass === pass) ?? visits[0];
  const position = Math.min(total, (played?.start ?? total) + local);
  return position * (60 / (Number.isFinite(bpm) && bpm > 0 ? bpm : 120) / 16);
};
