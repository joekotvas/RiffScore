export interface Note {
  pitch: string | null; // null for rest notes
  tied?: boolean;
  id: string;
  accidental?: string | null;
  isRest?: boolean; // True for rest notes
}

export interface ScoreEvent {
  id: string;
  duration: string;
  dotted: boolean;
  notes: Note[];
  isRest?: boolean;
  x?: number;
  quant?: number;
  chordLayout?: ChordLayout;
  tuplet?: {
    ratio: [number, number];
    groupSize: number;
    position: number;
    baseDuration?: string;
    id?: string;
  };
}

export interface ChordLayout {
  sortedNotes: Note[];
  direction: 'up' | 'down';
  noteOffsets: Record<string, number>;
  maxNoteShift: number;
  minNoteShift?: number;
  minY: number;
  maxY: number;
}

export interface MeasureLayout {
  hitZones: HitZone[];
  eventPositions: Record<string, number>;
  totalWidth: number;
  processedEvents: ScoreEvent[];
}

/** Room inside the edges of a measure that the signs on its bar lines take (0 without a sign). */
export interface MeasureInsets {
  start: number;
  end: number;
}

export interface HitZone {
  startX: number;
  endX: number;
  index: number;
  type: 'APPEND' | 'INSERT' | 'EVENT';
  eventId?: string;
}

export interface BeamGroup {
  ids: string[];
  startX: number;
  endX: number;
  startY: number;
  endY: number;
  direction: 'up' | 'down';
  type: string;
  segments: BeamSegment[];
}

export interface BeamSegment {
  /** 1 = primary eighth beam, 2 = sixteenth beam, etc. */
  level: number;
  startX: number;
  endX: number;
  startY: number;
  endY: number;
}

export interface TupletBracketGroup {
  /** Midpoint of a primary beam spanning exactly this complete tuplet, if present. */
  beamCenter?: { x: number; y: number };
  startX: number;
  endX: number;
  startY: number;
  endY: number;
  direction: 'up' | 'down';
  number: number;
}

/**
 * System preamble layout (clef, key signature, time signature).
 * The preamble appears at the start of each system before the measures.
 *
 * Note: Time signature only appears on the first system. Use
 * calculateSystemPreamble(keySignature, { isFirstSystem: false })
 * for subsequent systems to get a narrower preamble.
 */
export interface SystemPreamble {
  keySigStartX: number;
  keySigVisualWidth: number;
  /** X position of time signature (only valid when isFirstSystem=true) */
  timeSigStartX: number;
  /** X position where measures begin (after preamble) */
  measuresX: number;
  /** Whether this preamble includes time signature */
  hasTimeSignature: boolean;
}

// ========== SINGLE SOURCE OF TRUTH LAYOUT TYPES ==========

/**
 * Vertical bounds for layout elements.
 * Used by getY accessors to return top/bottom positions.
 */
export interface YBounds {
  top: number;
  bottom: number;
}

export interface NoteLayout {
  /** X position relative to measure origin */
  localX: number;
  y: number;
  noteId: string;
  eventId: string;
  measureIndex: number;
  staffIndex: number;
  pitch: string | null;
  hitZone: HitZone; // Specific hit zone for this note
}

export interface EventLayout {
  /** X position relative to measure origin */
  localX: number;
  y: number; // Base Y for the staff
  width: number;
  notes: Record<string, NoteLayout>; // noteId -> layout
  hitZones: HitZone[];
}

export interface MeasureLayoutV2 {
  x: number;
  y: number;
  width: number;
  events: Record<string, EventLayout>; // eventId -> layout
  /**
   * Cross-staff synchronized event X positions keyed by QUANT (measure-relative, unstretched).
   * This is the forced-position map the SSOT fed to calculateMeasureLayout; re-layouts that
   * must stay aligned across staves (page-view justification) pass it back as
   * forcedEventPositions. `legacyLayout.eventPositions` is keyed by event id and is NOT
   * accepted by the engine as a forced-position map.
   */
  syncedEventPositions: Record<number, number>;
  /** Room for repeat signs (unstretched); re-layouts pass it back with the synced positions. */
  insets?: MeasureInsets;
  beamGroups: BeamGroup[];
  tupletGroups: TupletBracketGroup[];
  // Keep compatibility with V1 layout for now?
  legacyLayout?: MeasureLayout;
}

import type { VerticalLayout } from './vertical';

export interface StaffLayout {
  y: number;
  index: number;
  measures: MeasureLayoutV2[];
}

export interface ScoreLayout {
  staves: StaffLayout[];
  /** Content-aware vertical layout of the staves (offsets relative to the first staff's top line). */
  vertical: VerticalLayout;
  // Flat maps for O(1) lookup during interaction
  // Key format: `${staffIndex}-${measureIndex}-${eventId}-${noteId}`
  notes: Record<string, NoteLayout>;
  // Key format: `${staffIndex}-${measureIndex}-${eventId}`
  events: Record<string, EventLayout>;

  /**
   * Get X coordinate for any quant position (measure-relative).
   * Single entry point for ALL positioned elements (chords, cursor, lyrics, dynamics).
   *
   * Usage:
   * ```typescript
   * <g transform={`translate(${layout.getX.measureOrigin({ measure }) ?? 0}, 0)`}>
   *   <Element x={layout.getX({ measure, quant }) ?? 0} />
   * </g>
   * ```
   */
  getX: {
    /** X position within a measure (measure-relative) */
    (params: { measure: number; quant: number }): number | null;

    /** Measure's origin X (for SVG transforms) */
    measureOrigin: (params: { measure: number }) => number | null;
  };

  /**
   * Get Y coordinates for vertical positioning.
   * Forward-flow design: positions derive from elements above.
   * @see docs/migration/y-positioning-spec.md
   */
  getY: {
    /** Content region bounds (contains all systems) */
    content: YBounds;

    /** System bounds. Returns null for invalid index. Currently only system(0) is valid. */
    system: (index: number) => YBounds | null;

    /** Staff bounds. Returns null for invalid index. */
    staff: (index: number) => YBounds | null;

    /**
     * Note extent for collision avoidance.
     * - No arg: returns system-wide extent (memoized)
     * - With quant: returns extent at that position, falls back to system-wide
     */
    notes: (quant?: number) => YBounds;

    /** Pitch Y position (clef-aware). Returns null for invalid staff index. */
    pitch: (pitch: string, staffIndex: number) => number | null;
  };
}
