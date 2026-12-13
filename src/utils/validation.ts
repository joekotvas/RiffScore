import { Note } from 'tonal';
import { logger, LogLevel } from './debug';
import { getNoteDuration, calculateTotalQuants } from './core';
import { sumQuants, quantsEqual } from './tuplet';
import { getMeasureCapacity, NOTE_TYPES } from '@/constants';
import { Measure, Score, ScoreEvent } from '@/types';

/**
 * Checks if a pitch string is a valid scientific pitch notation (e.g., "C4", "Bb3").
 * Uses Tonal.js for robust validation.
 * @param pitch - The pitch string to validate
 * @returns True if valid scientific notation, false otherwise
 */
export const isValidPitch = (pitch: string | null): boolean => {
  if (pitch === null) return true; // explicitly valid for "no pitch" (rests/unpitched)
  if (!pitch || typeof pitch !== 'string') return false;

  const n = Note.get(pitch);
  // Ensure it's not empty and has an octave (scientific notation)
  return !n.empty && n.oct != null;
};

/**
 * Every spelling of a note value the API accepts, mapped to the canonical name stored in the
 * score. The canonical names are the keys of `NOTE_TYPES`; the rest are shorthand: letters
 * (`w` `h` `q`), note-number forms (`4n` `16n`) and the MusicXML ordinals (`16th` `32nd` `64th`).
 */
const DURATION_NAMES = new Map<string, string>([
  ['whole', 'whole'],
  ['w', 'whole'],
  ['1n', 'whole'],
  ['half', 'half'],
  ['h', 'half'],
  ['2n', 'half'],
  ['quarter', 'quarter'],
  ['q', 'quarter'],
  ['4n', 'quarter'],
  ['eighth', 'eighth'],
  ['8n', 'eighth'],
  ['8th', 'eighth'],
  ['sixteenth', 'sixteenth'],
  ['16n', 'sixteenth'],
  ['16th', 'sixteenth'],
  ['thirtysecond', 'thirtysecond'],
  ['32n', 'thirtysecond'],
  ['32nd', 'thirtysecond'],
  ['sixtyfourth', 'sixtyfourth'],
  ['64n', 'sixtyfourth'],
  ['64th', 'sixtyfourth'],
]);

/**
 * The canonical name of a note value (`'quarter'`, `'sixteenth'`, …), or null when `duration` is
 * not one the editor knows. Case and surrounding whitespace are ignored. This is the one
 * vocabulary shared by `addNote`, `addRest` and `setDuration`: a value it refuses must never
 * reach the score, where an unknown duration has no length and cannot be exported.
 */
export const parseDuration = (duration: unknown): string | null => {
  if (typeof duration !== 'string') return null;
  return DURATION_NAMES.get(duration.toLowerCase().trim()) ?? null;
};

/**
 * Clamps a BPM value to the allowed range (default 30-300).
 * Parses string inputs.
 */
export const clampBpm = (bpm: number | string, min = 30, max = 300): number => {
  const val = typeof bpm === 'string' ? parseFloat(bpm) : bpm;

  if (!Number.isFinite(val)) {
    logger.log(`Invalid BPM value "${bpm}", defaulting to 120`, undefined, LogLevel.WARN);
    return 120;
  }

  if (val < min) {
    logger.log(`BPM ${val} too low, clamped to ${min}`, undefined, LogLevel.WARN);
    return min;
  }
  if (val > max) {
    logger.log(`BPM ${val} too high, clamped to ${max}`, undefined, LogLevel.WARN);
    return max;
  }
  return val;
};

/**
 * Checks if a new event with the given duration can fit in the measure.
 * @param events - List of existing events in the measure
 * @param duration - Duration type of the new event
 * @param dotted - Whether the new event is dotted
 * @param maxQuants - Bar capacity in quants (from `getMeasureCapacity`); required so the
 *   check can never silently assume 4/4 (#242).
 * @returns True if it fits, False otherwise
 */
export const canAddEventToMeasure = (
  events: ScoreEvent[],
  duration: string,
  dotted: boolean,
  maxQuants: number
): boolean => {
  const currentTotal = calculateTotalQuants(events);
  const newDur = getNoteDuration(duration, dotted, undefined);
  return currentTotal + newDur <= maxQuants;
};

/**
 * Checks if modifying an event's duration would cause the measure to overflow.
 * @param events - List of events in the measure
 * @param eventId - ID of the event being modified
 * @param targetDuration - The new duration to check
 * @param maxQuants - Bar capacity in quants (from `getMeasureCapacity`); required (#242).
 * @returns True if valid, False otherwise
 */
export const canModifyEventDuration = (
  events: ScoreEvent[],
  eventId: string,
  targetDuration: string,
  maxQuants: number,
  targetDotted?: boolean
): boolean => {
  const eventIndex = events.findIndex((e: ScoreEvent) => e.id === eventId);
  if (eventIndex === -1) return true; // Defensive: If event doesn't exist, we can't strict check

  const currentEvent = events[eventIndex];

  // A tuplet member's rhythm is container-fixed (#242 fixed-span): changing a single member's
  // duration/dot breaks the group's uniformity → a non-integral footprint → an `incomplete-tuplet`
  // invalid bar, even though the scalar total still fits. Reject the rhythm change (unmake the tuplet
  // first). A no-op (same duration + dot) is harmless and allowed.
  if (
    currentEvent.tuplet &&
    (targetDuration !== currentEvent.duration ||
      (targetDotted ?? currentEvent.dotted) !== !!currentEvent.dotted)
  ) {
    return false;
  }

  // Calculate total of ALL OTHER events
  const otherEventsQuants = events.reduce((acc: number, e: ScoreEvent, idx: number) => {
    if (idx === eventIndex) return acc;
    return acc + getNoteDuration(e.duration, e.dotted, e.tuplet);
  }, 0);

  // New duration for THIS event. Use the TARGET dotted state when the caller changes it in the same
  // operation (setDuration sets duration AND dotted together); otherwise keep the event's current
  // dotted (a plain duration change). Previously this always used currentEvent.dotted, so a
  // duration+dot change could be mis-judged.
  const dotted = targetDotted ?? currentEvent.dotted;
  const newEventQuants = getNoteDuration(targetDuration, dotted, currentEvent.tuplet);

  return otherEventsQuants + newEventQuants <= maxQuants;
};

/**
 * Checks if toggling an event's dotted status would cause the measure to overflow.
 * @param events - List of events in the measure
 * @param eventId - ID of the event being modified
 * @param maxQuants - Bar capacity in quants (from `getMeasureCapacity`); required (#242).
 * @returns True if valid, False otherwise
 */
export const canToggleEventDot = (
  events: ScoreEvent[],
  eventId: string,
  maxQuants: number
): boolean => {
  const eventIndex = events.findIndex((e: ScoreEvent) => e.id === eventId);
  if (eventIndex === -1) return true;

  const currentEvent = events[eventIndex];

  // A tuplet member's rhythm is container-fixed (#242) — toggling one member's dot breaks group
  // uniformity/integrality. Reject it (unmake the tuplet first).
  if (currentEvent.tuplet) return false;

  // Calculate total of ALL OTHER events
  const otherEventsQuants = events.reduce((acc: number, e: ScoreEvent, idx: number) => {
    if (idx === eventIndex) return acc;
    return acc + getNoteDuration(e.duration, e.dotted, e.tuplet);
  }, 0);

  // Calculate new duration for THIS event (with toggled dot)
  const newEventQuants = getNoteDuration(
    currentEvent.duration,
    !currentEvent.dotted,
    currentEvent.tuplet
  );

  return otherEventsQuants + newEventQuants <= maxQuants;
};

// --- Structural invariants (#242) ---

export interface MeasureValidation {
  valid: boolean;
  /** Why the measure is invalid (undefined when valid). */
  reason?: 'overfull' | 'incomplete-tuplet';
  /** Quants currently in the measure (complete tuplet groups counted atomically, so exact). */
  quants: number;
  /** Bar capacity the measure was checked against. */
  capacity: number;
}

/**
 * Measure-integrity invariant (#242): a measure must not exceed its bar capacity and must not
 * contain an incomplete tuplet group. Under-full measures are valid — the model renders the
 * unfilled remainder as an implicit rest (materializing trailing rests is Lane C). Uses atomic
 * tuplet accounting (`sumQuants`) so a legitimately full tuplet bar — e.g. an eighth septuplet
 * — reads as exactly capacity rather than a float-drifted near-miss.
 */
export const validateMeasure = (measure: Measure, capacity: number): MeasureValidation => {
  const { quants, partialTuplet } = sumQuants(measure.events);
  if (partialTuplet) return { valid: false, reason: 'incomplete-tuplet', quants, capacity };
  if (quants > capacity && !quantsEqual(quants, capacity)) {
    return { valid: false, reason: 'overfull', quants, capacity };
  }
  return { valid: true, quants, capacity };
};

export interface ScoreValidationError {
  staffIndex: number;
  /** Measure index, or -1 for a staff-level (grand-staff parity) error. */
  measureIndex: number;
  reason: string;
}

export interface ScoreValidation {
  valid: boolean;
  errors: ScoreValidationError[];
}

/**
 * Validates structural invariants across a whole score (#242): every measure satisfies
 * {@link validateMeasure}, and all staves share the same measure count (grand-staff parity).
 * Returns every violation instead of throwing, so callers can report or repair (fail-soft).
 */
export const validateScore = (score: Score): ScoreValidation => {
  const errors: ScoreValidationError[] = [];
  const capacity = getMeasureCapacity(score.timeSignature);

  const expectedCount = score.staves[0]?.measures.length ?? 0;
  score.staves.forEach((staff, staffIndex) => {
    if (staff.measures.length !== expectedCount) {
      errors.push({
        staffIndex,
        measureIndex: -1,
        reason: `staff has ${staff.measures.length} measures, expected ${expectedCount} (grand-staff parity)`,
      });
    }
    staff.measures.forEach((measure, measureIndex) => {
      const result = validateMeasure(measure, capacity);
      if (!result.valid) {
        errors.push({
          staffIndex,
          measureIndex,
          reason: `${result.reason} (${result.quants}/${result.capacity} quants)`,
        });
      }
      // A pitch that names no note is held (it is drawn and exported as a stand-in), but said.
      const unreadable = measure.events
        .flatMap((event) => event.notes)
        .find((note) => typeof note.pitch === 'string' && !isValidPitch(note.pitch));
      if (unreadable) {
        errors.push({
          staffIndex,
          measureIndex,
          reason: `pitch ${show(unreadable.pitch)} is not a note such as "C4"`,
        });
      }
    });
  });

  // A sign or an ending past the last measure is held but means nothing, and where two endings
  // overlap only the first is played. Neither belongs to one staff: reported on the top one.
  const report = (measureIndex: number, reason: string): number =>
    errors.push({ staffIndex: 0, measureIndex, reason });
  score.repeatSigns?.forEach(({ type, measureIndex }) => {
    if (measureIndex >= expectedCount) report(measureIndex, `${type} repeat past the last measure`);
  });
  const endings = [...(score.endings ?? [])].sort(
    (a, b) => a.startMeasureIndex - b.startMeasureIndex
  );
  endings.forEach(({ startMeasureIndex, endMeasureIndex }, i) => {
    if (endMeasureIndex >= expectedCount) {
      report(endMeasureIndex, 'ending reaches past the last measure');
    }
    if (i > 0 && startMeasureIndex <= endings[i - 1].endMeasureIndex) {
      report(startMeasureIndex, 'ending overlaps the one before it');
    }
  });

  return { valid: errors.length === 0, errors };
};

// --- Shape of content supplied from outside the editor ---

type Bag = Record<string, unknown>;

/** A plain object: not null, not an array. */
export const isBag = (value: unknown): value is Bag =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** A whole number, zero or more. */
export const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0;

const isKnownDuration = (value: unknown): value is string =>
  typeof value === 'string' && Object.prototype.hasOwnProperty.call(NOTE_TYPES, value);

/** How a value reads in a message: short, and safe for anything a host might pass. */
export const show = (value: unknown): string => {
  if (typeof value === 'string') return `"${value.length > 40 ? `${value.slice(0, 40)}…` : value}"`;
  if (value === null || value === undefined) return String(value);
  if (Array.isArray(value)) return 'an array';
  if (typeof value === 'object') return 'an object';
  return String(value);
};

const findTupletProblem = (tuplet: unknown): string | null => {
  if (!isBag(tuplet)) return 'tuplet must be an object';
  const { ratio, groupSize, position, baseDuration } = tuplet;
  // Indexed, not `every`: an array with a hole in it must not pass.
  const whole = (n: unknown) => isCount(n) && n > 0;
  if (!Array.isArray(ratio) || ratio.length !== 2 || !whole(ratio[0]) || !whole(ratio[1])) {
    return 'tuplet.ratio must be two positive whole numbers';
  }
  if (!isCount(groupSize) || groupSize < 1)
    return 'tuplet.groupSize must be a positive whole number';
  if (!isCount(position) || position >= groupSize) {
    return 'tuplet.position must be a whole number below tuplet.groupSize';
  }
  if (baseDuration !== undefined && !isKnownDuration(baseDuration)) {
    return `tuplet.baseDuration ${show(baseDuration)} is not a note value`;
  }
  return null;
};

/**
 * The first reason `event` cannot be read as a note, chord or rest, or null. Says nothing about
 * ids; callers that need them check separately.
 */
export const findEventProblem = (event: unknown): string | null => {
  if (!isBag(event)) return 'must be an object';
  if (!isKnownDuration(event.duration))
    return `duration ${show(event.duration)} is not a note value`;
  if (!Array.isArray(event.notes)) return 'notes must be an array';
  if (event.notes.length === 0 && !event.isRest) return 'has no notes and is not a rest';
  for (let n = 0; n < event.notes.length; n++) {
    const note: unknown = event.notes[n];
    if (!isBag(note)) return `notes[${n}] must be an object`;
    // A rest carries no pitch; some hosts leave the field off altogether.
    const pitchless =
      note.pitch === null || (note.pitch === undefined && (note.isRest || event.isRest));
    // Any string is held: one that names no note is drawn and exported as a stand-in, and
    // `validateScore` reports it. A pitch of another type cannot be read at all.
    if (!pitchless && typeof note.pitch !== 'string') {
      return `notes[${n}].pitch must be a string such as "C4"`;
    }
  }
  if (event.tuplet !== undefined && event.tuplet !== null) return findTupletProblem(event.tuplet);
  return null;
};

// --- Replacement content (measures supplied from outside the editor) ---

/** The first reason `measure` is not well-formed notation, or null. Trusts nothing about its shape. */
const findMeasureProblem = (measure: Measure, capacity: number): string | null => {
  if (!measure || typeof measure.id !== 'string' || !measure.id || !Array.isArray(measure.events)) {
    return 'a measure needs an id and an events array';
  }
  for (const event of measure.events) {
    if (!event || typeof event.id !== 'string' || !event.id) return 'an event has no id';
    if (!Object.prototype.hasOwnProperty.call(NOTE_TYPES, event.duration)) {
      return `event "${event.id}" has unknown duration "${event.duration}"`;
    }
    if (!Array.isArray(event.notes) || (event.notes.length === 0 && !event.isRest)) {
      return `event "${event.id}" has no notes`;
    }
    const noteIds = new Set<string>();
    for (const note of event.notes) {
      if (!note || typeof note.id !== 'string' || !note.id) {
        return `event "${event.id}" has a note with no id`;
      }
      if (noteIds.has(note.id)) return `event "${event.id}" repeats note id "${note.id}"`;
      noteIds.add(note.id);
      if (!isValidPitch(note.pitch)) return `note "${note.id}" has invalid pitch "${note.pitch}"`;
    }
    const shape = findEventProblem(event);
    if (shape) return `event "${event.id}" ${shape}`;
  }
  const result = validateMeasure(measure, capacity);
  return result.valid ? null : `${result.reason} (${result.quants}/${result.capacity} quants)`;
};

/**
 * Checks measures offered as a one-for-one replacement for `measures.length` measures of one staff,
 * starting at `measureIndex` (the caller has already checked that range exists). Every measure must
 * be well-formed, fit the bar, keep the pickup flag of the measure it replaces, and use ids that do
 * not collide: measure ids within the staff, event ids across the whole score. Returns every
 * violation, so a caller can report them all and commit nothing.
 */
export const validateMeasureReplacement = (
  score: Score,
  staffIndex: number,
  measureIndex: number,
  measures: Measure[]
): ScoreValidationError[] => {
  const errors: ScoreValidationError[] = [];
  const capacity = getMeasureCapacity(score.timeSignature);
  const targets = score.staves[staffIndex].measures;
  const end = measureIndex + measures.length;

  const measureIds = new Set<string>();
  targets.forEach((measure, index) => {
    if (index < measureIndex || index >= end) measureIds.add(measure.id);
  });
  const eventIds = new Set<string>();
  score.staves.forEach((staff, index) =>
    staff.measures.forEach((measure, at) => {
      if (index === staffIndex && at >= measureIndex && at < end) return;
      measure.events.forEach((event) => eventIds.add(event.id));
    })
  );

  measures.forEach((measure, offset) => {
    const at = measureIndex + offset;
    const report = (reason: string) => errors.push({ staffIndex, measureIndex: at, reason });

    const problem = findMeasureProblem(measure, capacity);
    if (problem) return report(problem);

    if (!!measure.isPickup !== !!targets[at].isPickup) report('changes the pickup flag');
    if (measureIds.has(measure.id)) report(`measure id "${measure.id}" is already in use`);
    measureIds.add(measure.id);
    measure.events.forEach((event) => {
      if (eventIds.has(event.id)) report(`event id "${event.id}" is already in use`);
      eventIds.add(event.id);
    });
  });

  return errors;
};
