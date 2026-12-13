/**
 * Room for repeat signs: the width engine reserves it inside the measure, so everything that
 * reads the layout (chord X, hit zones, page justification) follows. The oracle is ink against
 * ink: no notehead, accidental, flag or dot comes closer to a sign than NOTE_SPACING.INK.GAP.
 */
import {
  calculateScoreLayout,
  calculateSynchronizedMeasureWidths,
} from '@/engines/layout/scoreLayout';
import { eventInkBounds } from '@/engines/layout/ink';
import { beamedEventIds } from '@/engines/layout/beaming';
import { calculateMeasureLayout, applyMeasureCentering } from '@/engines/layout/measure';
import {
  calculateRepeatCountY,
  calculateRepeatHeadroom,
  getRepeatCount,
  getRepeatInsets,
} from '@/engines/layout/repeats';
import { resolveMeasureAccidentals } from '@/utils/accidentalContext';
import { CONFIG } from '@/config';
import { ENDING, NOTE_SPACING, REPEAT_SIGN, WHOLE_REST_WIDTH } from '@/constants';
import { end, ending, scoreWithRepeats, start } from '@/__tests__/fixtures/repeats';
import type { RepeatSign, Score, ScoreEvent } from '@/types';

const { GAP } = NOTE_SPACING.INK;
const { EXTENT } = REPEAT_SIGN;
/** Distance a sign keeps from any ink, less what adding the same numbers in another order loses. */
const CLEAR = EXTENT + GAP - 1e-9;

const note = (
  id: string,
  duration: string,
  pitches: string[],
  extra: Partial<ScoreEvent> = {}
): ScoreEvent => ({
  id,
  duration,
  dotted: false,
  notes: pitches.map((pitch, i) => ({ id: `${id}-${i}`, pitch })),
  ...extra,
});
const wholeRest: ScoreEvent = {
  id: 'r',
  duration: 'whole',
  dotted: false,
  isRest: true,
  notes: [],
};

/** A three-measure score whose middle measure holds these events, one list per staff. */
const scoreAround = (staves: ScoreEvent[][], repeatSigns?: RepeatSign[]): Score => {
  const score = scoreWithRepeats(3, repeatSigns);
  const [staff] = score.staves;
  return {
    ...score,
    staves: staves.map((events, staffIndex) => ({
      ...staff,
      id: `staff-${staffIndex}`,
      clef: staffIndex === 0 ? 'treble' : 'bass',
      measures: staff.measures.map((measure, index) => ({
        id: `s${staffIndex}-${measure.id}`,
        events:
          index === 1
            ? events
            : measure.events.map((event) => ({ ...event, id: `s${staffIndex}-${event.id}` })),
      })),
    })),
  };
};

/** Left and right ink edge of every event of the middle measure, measure-relative. */
const inkEdges = (score: Score): { left: number; right: number; width: number } => {
  const layout = calculateScoreLayout(score);
  const edges = score.staves.flatMap((staff, staffIndex) => {
    const { events } = staff.measures[1];
    const glyphs = resolveMeasureAccidentals(events, score.keySignature);
    const beamed = beamedEventIds(events, score.timeSignature);
    return events.map((event) => {
      const x = layout.staves[staffIndex].measures[1].events[event.id].localX;
      const ink = eventInkBounds(event, staff.clef, glyphs, beamed.has(event.id));
      return { left: x + ink.left, right: x + ink.right };
    });
  });
  return {
    left: Math.min(...edges.map((edge) => edge.left)),
    right: Math.max(...edges.map((edge) => edge.right)),
    width: layout.staves[0].measures[1].width,
  };
};

describe('room for repeat signs', () => {
  const quarters = ['C4', 'D4', 'E4', 'F4'].map((pitch, i) => note(`q${i}`, 'quarter', [pitch]));

  test('a measure without a sign reserves nothing', () => {
    expect(getRepeatInsets(scoreWithRepeats(3), 1)).toEqual({ start: 0, end: 0 });
    expect(getRepeatInsets(scoreWithRepeats(3, [start(0), end(2)]), 1)).toEqual({
      start: 0,
      end: 0,
    });
  });

  test('each sign widens its own measure by its extent; the others keep their width', () => {
    const plain = calculateSynchronizedMeasureWidths(scoreAround([quarters]));
    const opened = calculateSynchronizedMeasureWidths(scoreAround([quarters], [start(1)]));
    const closed = calculateSynchronizedMeasureWidths(scoreAround([quarters], [start(1), end(1)]));
    expect(opened).toEqual([plain[0], plain[1] + EXTENT, plain[2]]);
    expect(closed).toEqual([plain[0], plain[1] + 2 * EXTENT, plain[2]]);
  });

  test('a start repeat moves the notes, an end repeat does not', () => {
    const xs = (signs?: RepeatSign[]): number[] =>
      quarters.map(
        (event) =>
          calculateScoreLayout(scoreAround([quarters], signs)).staves[0].measures[1].events[
            event.id
          ].localX
      );
    expect(xs([end(1)])).toEqual(xs());
    expect(xs([start(1)])).toEqual(xs().map((x) => x + EXTENT));
  });

  test.each<[string, ScoreEvent[]]>([
    ['a plain note', [note('a', 'whole', ['G4'])]],
    ['an accidental', [note('a', 'whole', ['F#4'])]],
    ['a double flat', [note('a', 'whole', ['Bbb4'])]],
    [
      'a parenthesized double flat',
      [
        {
          ...note('a', 'whole', []),
          notes: [{ id: 'a-0', pitch: 'Bbb4', accidentalDisplay: 'courtesy' }],
        },
      ],
    ],
    ['a cluster with accidentals and a down stem', [note('a', 'half', ['C#5', 'D#5', 'E#5'])]],
    ['a flagged eighth', [note('a', 'quarter', ['E4']), note('b', 'eighth', ['E4'])]],
    ['a dotted note', [note('a', 'quarter', ['E4'], { dotted: true })]],
    ['a dotted sixty-fourth cluster', [note('a', 'sixtyfourth', ['E4', 'F4'], { dotted: true })]],
    ['a short rest', [{ ...wholeRest, duration: 'sixtyfourth' }]],
    [
      'a triplet',
      ['E#4', 'F#4', 'G#4'].map((pitch, position) =>
        note(`t${position}`, 'sixteenth', [pitch], {
          tuplet: { ratio: [3, 2], groupSize: 3, position },
        })
      ),
    ],
  ])('no sign touches %s, on either side', (_name, events) => {
    // First and last in the measure, with enough between that no minimum width helps.
    const last = events.map((event) => ({ ...event, id: `last-${event.id}` }));
    const filled = [...events, note('fill', 'whole', ['C5']), ...last];
    const { left, right, width } = inkEdges(scoreAround([filled], [start(1), end(1)]));
    expect(left).toBeGreaterThanOrEqual(CLEAR);
    expect(right).toBeLessThanOrEqual(width - CLEAR);
  });

  test('on a grand staff the staff that needs the most room decides for both', () => {
    const score = scoreAround(
      [[note('a', 'whole', ['G4'])], [note('b', 'whole', ['Bbb2'])]],
      [start(1), end(1)]
    );
    const { left, right, width } = inkEdges(score);
    expect(left).toBeGreaterThanOrEqual(CLEAR);
    expect(right).toBeLessThanOrEqual(width - CLEAR);
  });
});

describe('empty and whole-bar-rest measures between signs', () => {
  const centre = (score: Score): number => {
    const { legacyLayout } = calculateScoreLayout(score).staves[0].measures[1];
    return legacyLayout!.processedEvents[0].x! + WHOLE_REST_WIDTH / 2;
  };
  const width = (score: Score): number => calculateScoreLayout(score).staves[0].measures[1].width;

  test.each<[string, ScoreEvent[]]>([
    ['an empty measure', []],
    ['a whole-bar rest', [wholeRest]],
  ])('%s keeps its rest in the middle of the room between the signs', (_name, events) => {
    const plain = scoreAround([events]);
    expect(centre(plain)).toBe(width(plain) / 2);
    const both = scoreAround([events], [start(1), end(1)]);
    expect(width(both)).toBe(width(plain) + 2 * EXTENT);
    expect(centre(both)).toBe(width(both) / 2);
    const opened = scoreAround([events], [start(1)]);
    expect(centre(opened)).toBe((EXTENT + width(opened)) / 2);
    const closed = scoreAround([events], [end(1)]);
    expect(centre(closed)).toBe((width(closed) - EXTENT) / 2);
  });

  test('the entry zones begin after the sign, without a gap', () => {
    const insets = { start: EXTENT, end: EXTENT };
    const first = CONFIG.measurePaddingLeft + EXTENT;
    const layout = (events: ScoreEvent[]) =>
      calculateMeasureLayout(
        events,
        undefined,
        'treble',
        false,
        { 0: first },
        1,
        'C',
        undefined,
        '4/4',
        undefined,
        insets
      );
    expect(layout([]).hitZones[0].startX).toBe(first);
    const [insert, event] = layout([note('a', 'quarter', ['G4'])]).hitZones;
    expect(insert).toMatchObject({ type: 'INSERT', startX: 0 });
    expect(event.startX).toBe(insert.endX);
  });

  test('re-centring in a forced width leaves the rest between the signs', () => {
    const [rest] = applyMeasureCentering([wholeRest], 300, { start: 20, end: 10 });
    expect(rest.x).toBe(155 - WHOLE_REST_WIDTH / 2);
  });

  test('positions without a note are spread over the room between the signs', () => {
    const x = (score: Score, quant: number): number | null =>
      calculateScoreLayout(score).getX({ measure: 1, quant });
    const plain = scoreAround([[]]);
    const both = scoreAround([[]], [start(1), end(1)]);
    expect(x(both, 0)).toBe(x(plain, 0)! + EXTENT);
    expect(x(both, 64)).toBe(x(plain, 64)! + EXTENT);
  });

  test('a stretched layout stretches the room with the notes', () => {
    const score = scoreAround([[]], [start(1), end(1)]);
    const natural = calculateSynchronizedMeasureWidths(score).reduce((sum, w) => sum + w, 0);
    const layout = calculateScoreLayout(score, { measureWidth: natural * 2 });
    expect(layout.getX({ measure: 1, quant: 0 })).toBe(CONFIG.measurePaddingLeft + 2 * EXTENT);
  });
});

describe('the play count of an end repeat', () => {
  test('it is written from three times on, and where no ending says it already', () => {
    const score = scoreWithRepeats(
      4,
      [end(0), end(1, 2), end(2, 3), end(3, 4)],
      [ending([1, 2, 3], 3)]
    );
    expect([0, 1, 2, 3].map((index) => getRepeatCount(score, index))).toEqual([
      undefined,
      undefined,
      3,
      undefined,
    ]);
  });

  test('it stands over the staff, and over the last event when that reaches higher', () => {
    const y = (events: ScoreEvent[]): number => {
      const { legacyLayout, beamGroups, tupletGroups } = calculateScoreLayout(
        scoreAround([events], [end(1, 3)])
      ).staves[0].measures[1];
      return calculateRepeatCountY(legacyLayout!.processedEvents, beamGroups, tupletGroups);
    };
    const inStaff = -REPEAT_SIGN.COUNT_GAP;
    expect(y([])).toBe(inStaff);
    expect(y([note('a', 'half', ['C5']), note('b', 'half', ['C5'])])).toBe(inStaff);
    // A high note at the start of the measure is not under the count.
    expect(y([note('a', 'half', ['E6']), note('b', 'half', ['C5'])])).toBe(inStaff);
    expect(y([note('a', 'half', ['C5']), note('b', 'half', ['E6'])])).toBeLessThan(inStaff);
    // Nor is a tuplet bracket over the staff, unless it ends at the sign.
    const triplet = [0, 1, 2].map((position) =>
      note(`t${position}`, 'quarter', ['A4'], { tuplet: { ratio: [3, 2], groupSize: 3, position } })
    );
    const inTriplet = y([note('a', 'half', ['C5']), ...triplet]);
    expect(y([...triplet, note('a', 'half', ['C5'])])).toBe(inStaff);
    expect(inTriplet).toBeLessThan(y([note('a', 'half', ['C5']), note('b', 'quarter', ['A4'])]));
  });

  test('it needs headroom only where it is written', () => {
    const score = scoreWithRepeats(3, [end(1, 3)]);
    expect(calculateRepeatHeadroom(score, [0], -20)).toEqual({ top: -20 });
    expect(calculateRepeatHeadroom(score, [0, 1], -20)).toEqual({
      top: -20 - REPEAT_SIGN.COUNT_GAP - REPEAT_SIGN.COUNT_FONT_SIZE,
    });
  });
});

describe('the headroom of an ending', () => {
  const score = scoreWithRepeats(4, [end(0, 3), end(2)], [ending([1], 2), ending([2], 3)]);
  const line = (clear: number) => clear - ENDING.GAP - ENDING.HOOK_HEIGHT;

  test('it stands above the notes and above the chord symbols', () => {
    expect(calculateRepeatHeadroom(score, [1, 2], -20).endingY).toBe(line(-20));
    expect(calculateRepeatHeadroom(score, [1, 2], -20, -50).endingY).toBe(line(-50));
    expect(calculateRepeatHeadroom(score, [1, 2], -60, -50).endingY).toBe(line(-60));
  });

  test('a play count on the same system does not lift it: an ending covers none', () => {
    const { top, endingY } = calculateRepeatHeadroom(score, [0, 1, 2, 3], -20);
    expect(endingY).toBe(line(-20));
    expect(top).toBe(line(-20) - ENDING.LINE_WIDTH / 2);
  });

  test('measures without an ending have none', () => {
    expect(calculateRepeatHeadroom(score, [1], -20, -50)).toEqual({ top: -20 });
  });
});
