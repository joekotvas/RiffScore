import type { ChordSymbol, Score } from '@/types';
import { getChordVoicing } from './ChordService';
import { getPlaybackTiming } from './MeasureTiming';

/**
 * Chord playback event for scheduling.
 */
export interface ChordPlaybackEvent {
  time: number; // Start time in seconds
  duration: number; // Duration in seconds
  notes: string[]; // Voicing notes (e.g., ['C3', 'E3', 'G3'])
  symbol: string; // Original chord symbol
  velocity: number; // Velocity 0-1
}

// --- CHORD PLAYBACK HELPERS ---

/**
 * Creates chord playback events from a score's chord track, once for every pass of a repeat.
 * A chord sounds until the next one in its measure, or to the end of the measure.
 * @param score - The score containing chord symbols
 * @param bpm - Tempo in beats per minute
 * @param velocity - Velocity for chord playback (0-127)
 * @returns Array of ChordPlaybackEvent for scheduling
 */
export const createChordPlaybackEvents = (
  score: Score,
  bpm: number,
  velocity: number = 50
): ChordPlaybackEvent[] => {
  const chordTrack = score.chordTrack;
  if (!chordTrack || chordTrack.length === 0) return [];

  const events: ChordPlaybackEvent[] = [];
  const secondsPerBeat = 60 / bpm;
  const secondsPerQuant = secondsPerBeat / 16; // 16 quants per quarter note

  const chordsByMeasure = new Map<number, ChordSymbol[]>();
  chordTrack.forEach((chord) =>
    chordsByMeasure.set(chord.measure, [...(chordsByMeasure.get(chord.measure) ?? []), chord])
  );

  for (const { measureIndex, start, span } of getPlaybackTiming(score).measures) {
    (chordsByMeasure.get(measureIndex) ?? []).forEach((chord, i, chords) => {
      // Get voicing notes
      const notes = getChordVoicing(chord.symbol);
      const end = Math.min(span, chords[i + 1]?.quant ?? span);
      if (notes.length === 0 || end <= chord.quant) return;

      events.push({
        time: (start + chord.quant) * secondsPerQuant,
        duration: (end - chord.quant) * secondsPerQuant,
        notes,
        symbol: chord.symbol,
        velocity: velocity / 127, // Convert MIDI velocity to 0-1
      });
    });
  }

  return events;
};
