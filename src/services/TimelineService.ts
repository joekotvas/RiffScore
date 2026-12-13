import { getPlaybackTiming } from './MeasureTiming';
import { getNoteDuration } from '@/utils/core';
import { findTieTarget } from '@/utils/ties';
import { getFrequency } from './MusicService';
import { getActiveStaff, Score, Staff, Measure, ScoreEvent, Note } from '@/types';

export interface TimelineEvent {
  time: number; // Start time in seconds
  duration: number; // Duration in seconds
  pitch: string; // Pitch notation ("C4", "F#5") for Tone.js
  frequency: number; // Frequency in Hz (legacy/backup)
  type: 'note'; // (Future: 'rest')
  measureIndex: number;
  pass: number; // Which time through a repeated section, from 1
  eventIndex: number; // Keep for legacy reference or fallback
  staffIndex: number;
  quant: number; // Relative quant from start of measure
}

/**
 * Creates a flattened timeline of audio events from the score, in the order it is played: the
 * music of a repeated section is there once for every pass.
 * Handles timing, ties, and frequency lookup.
 * Refactored to use "Flatten-then-Merge" strategy for cleaner tie resolution.
 *
 * @param score - The score object
 * @param bpm - Beats per minute
 * @returns Array of TimelineEvents sorted by time
 */
export const createTimeline = (score: Score, bpm: number): TimelineEvent[] => {
  const timeline: TimelineEvent[] = [];
  const secondsPerBeat = 60 / bpm;
  const secondsPerQuant = secondsPerBeat / 16;

  const staves = score.staves || [getActiveStaff(score)];
  if (staves.length === 0) return [];

  const { measures: played } = getPlaybackTiming(score);

  // Sub-interface for internal processing
  interface RawNoteEvent {
    time: number;
    duration: number;
    pitch: string;
    tied: boolean;
    playedIndex: number; // Position in the performance, not in the score
    eventIndex: number;
    quant: number;
    staffIndex: number;
  }

  // 2. Process each Staff independently
  staves.forEach((staff: Staff, staffIndex: number) => {
    const rawEvents: RawNoteEvent[] = [];

    // The staff as performed. Ties are resolved against this, not the written measures: a note
    // tied into a repeat's endings goes on into whichever ending the pass plays.
    const measures = played.map(
      ({ measureIndex }): Measure => staff.measures[measureIndex] ?? { id: '', events: [] }
    );

    // Flatten all notes in this staff
    measures.forEach((measure: Measure, playedIndex: number) => {
      const measureStartTime = played[playedIndex].start * secondsPerQuant;
      let currentMeasureQuant = 0;

      measure.events.forEach((event: ScoreEvent, eIndex: number) => {
        const eventDurQuants = getNoteDuration(event.duration, event.dotted, event.tuplet);

        // Rests occupy time but never sound: advance the grid without inspecting their
        // pitch-less notes, so only a genuinely pitch-less NOTE reaches the warning below.
        if (event.isRest) {
          currentMeasureQuant += eventDurQuants;
          return;
        }

        event.notes.forEach((note: Note) => {
          if (note.isRest) return;
          if (!note.pitch) {
            if (process.env.NODE_ENV !== 'production') {
              console.warn('TimelineService: Note without pitch detected', {
                measureIndex: played[playedIndex].measureIndex,
                eventIndex: eIndex,
                note,
              });
            }
            return;
          }
          rawEvents.push({
            time: measureStartTime + currentMeasureQuant * secondsPerQuant,
            duration: eventDurQuants * secondsPerQuant,
            pitch: note.pitch,
            tied: !!note.tied,
            playedIndex,
            eventIndex: eIndex,
            quant: currentMeasureQuant,
            staffIndex,
          });
        });

        currentMeasureQuant += eventDurQuants;
      });
    });

    // Sort by Pitch, then Time to group tie chains
    rawEvents.sort((a, b) => {
      if (a.pitch !== b.pitch) return a.pitch.localeCompare(b.pitch);
      return a.time - b.time;
    });

    // Merge Ties (Linear Pass) — route connectivity through the tie SSOT (`findTieTarget`) instead
    // of a float time-adjacency heuristic, so playback can never disagree with render/export/reflow
    // about what a tie connects to (#261). A tie merges only when the SSOT resolves the chain's TAIL
    // note to the literal coordinates of the next same-pitch event — a rest / reserved slot / wrong
    // pitch between them breaks the chain exactly as it does everywhere else.
    if (rawEvents.length > 0) {
      let current = rawEvents[0];
      // The last note absorbed into `current` — tie lookahead resolves from the chain's tail, not its
      // head, so multi-note chains (C tied→C tied→C) extend across every link.
      let tail = current;

      for (let i = 1; i < rawEvents.length; i++) {
        const next = rawEvents[i];

        const target = tail.tied
          ? findTieTarget(measures, {
              measureIndex: tail.playedIndex,
              eventIndex: tail.eventIndex,
              pitch: current.pitch,
            })
          : null;
        const isConnected =
          !!target &&
          next.pitch === current.pitch &&
          target.measureIndex === next.playedIndex &&
          target.eventIndex === next.eventIndex;

        if (isConnected) {
          // Merge: extend the sounding span to the tied-to note's true grid END, then advance the
          // tail so the chain can continue. Computing from `next.time + next.duration` (rather than
          // `+= next.duration`) keeps the merged note aligned to the global grid even when the tie
          // crosses a barline out of an under-full measure — there the events aren't time-contiguous,
          // so a naive sum would both swallow the gap and lose the tied-to note's real onset. For a
          // well-formed contiguous tie the two are identical.
          current.duration = next.time + next.duration - current.time;
          tail = next;
        } else {
          // Push finished event
          addEventToTimeline(current);
          current = next;
          tail = next;
        }
      }
      // Push final event
      addEventToTimeline(current);
    }
  });

  function addEventToTimeline(raw: RawNoteEvent) {
    const freq = getFrequency(raw.pitch);
    if (freq) {
      timeline.push({
        time: raw.time,
        duration: raw.duration,
        pitch: raw.pitch,
        frequency: freq,
        type: 'note',
        measureIndex: played[raw.playedIndex].measureIndex,
        pass: played[raw.playedIndex].pass,
        eventIndex: raw.eventIndex,
        staffIndex: raw.staffIndex,
        quant: raw.quant,
      });
    }
  }

  // Sort by time (interleave staves)
  return timeline.sort((a, b) => a.time - b.time);
};
