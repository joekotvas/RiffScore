import { ReplaceMeasuresCommand } from '../commands/ReplaceMeasuresCommand';
import { ScoreEngine } from '../engines/ScoreEngine';
import { createDefaultScore, Measure } from '../types';
import { validateMeasureReplacement } from '../utils/validation';

const bar = (id: string, pitch: string | null = 'C3'): Measure => ({
  id,
  events: [
    {
      id: `${id}-e`,
      duration: 'whole',
      dotted: false,
      ...(pitch ? {} : { isRest: true }),
      notes: [{ id: `${id}-e-n`, pitch, ...(pitch ? {} : { isRest: true }) }],
    },
  ],
});

describe('ReplaceMeasuresCommand', () => {
  test('replaces only the named measures of the named staff', () => {
    const score = createDefaultScore();
    const next = new ReplaceMeasuresCommand(1, 1, [bar('m2-bass')]).execute(score);

    expect(next.staves[1].measures.map((m) => m.events.length)).toEqual([0, 1]);
    expect(next.staves[0]).toBe(score.staves[0]);
    expect(next.staves[1].measures[0]).toBe(score.staves[1].measures[0]);
    expect(score.staves[1].measures[1].events).toEqual([]);
  });

  test('undo puts back the very measures it displaced, and redo the ones it added', () => {
    const score = createDefaultScore();
    const command = new ReplaceMeasuresCommand(1, 0, [bar('m1-bass'), bar('m2-bass')]);

    const replaced = command.execute(score);
    const undone = command.undo(replaced);
    expect(undone.staves[1].measures).toEqual(score.staves[1].measures);
    expect(undone.staves[1].measures[0]).toBe(score.staves[1].measures[0]);
    expect(command.execute(undone)).toEqual(replaced);
  });

  test('keeps its own copy of the incoming measures', () => {
    const incoming = [bar('m1-bass')];
    const command = new ReplaceMeasuresCommand(1, 0, incoming);
    incoming[0].events[0].notes[0].pitch = 'G9';

    const next = command.execute(createDefaultScore());
    expect(next.staves[1].measures[0].events[0].notes[0].pitch).toBe('C3');
  });

  test.each([
    ['a staff that does not exist', 5, 0, 1],
    ['a range past the end', 1, 1, 2],
    ['a negative start', 1, -1, 1],
    ['no measures', 1, 0, 0],
  ])('leaves the score alone for %s', (_name, staff, start, count) => {
    const score = createDefaultScore();
    const measures = Array.from({ length: count }, (_, n) => bar(`new-${n}`));
    const command = new ReplaceMeasuresCommand(staff, start, measures);

    expect(command.execute(score)).toBe(score);
    expect(command.undo(score)).toBe(score);
  });
});

describe('ScoreEngine revision', () => {
  test('advances with every committed change, including undo and redo', () => {
    const engine = new ScoreEngine(createDefaultScore());
    expect(engine.getRevision()).toBe(0);

    engine.dispatch(new ReplaceMeasuresCommand(1, 0, [bar('m1-bass')]));
    expect(engine.getRevision()).toBe(1);
    engine.undo();
    expect(engine.getRevision()).toBe(2);
    engine.redo();
    expect(engine.getRevision()).toBe(3);
    engine.setState(createDefaultScore());
    expect(engine.getRevision()).toBe(4);
  });

  test('stays put when nothing was committed', () => {
    const engine = new ScoreEngine(createDefaultScore());
    engine.dispatch(new ReplaceMeasuresCommand(9, 0, [bar('m1-bass')]));
    engine.undo();
    engine.redo();
    engine.setState(engine.getState());
    expect(engine.getRevision()).toBe(0);
  });

  test('does not go back when a guarded action is rolled back', () => {
    const engine = new ScoreEngine(createDefaultScore());
    const before = engine.getState();
    let seen = 0;
    const { accepted } = engine.withMutationGuard(
      () => ++seen === 1, // allow the first change, refuse the second
      () => {
        engine.dispatch(new ReplaceMeasuresCommand(1, 0, [bar('m1-bass')]));
        engine.dispatch(new ReplaceMeasuresCommand(1, 1, [bar('m2-bass')]));
      }
    );

    expect(accepted).toBe(false);
    expect(engine.getState()).toBe(before);
    expect(engine.getHistory()).toEqual([]);
    expect(engine.getRevision()).toBe(1);
  });
});

describe('validateMeasureReplacement', () => {
  const check = (measures: Measure[], at = 0) =>
    validateMeasureReplacement(createDefaultScore(), 1, at, measures).map((e) => e.reason);

  test('accepts well-formed measures, including rests and empty bars', () => {
    expect(check([bar('m1-bass'), bar('m2-bass', null)])).toEqual([]);
    expect(check([{ id: 'm1-bass', events: [] }])).toEqual([]);
  });

  test('reports the measure index of each problem', () => {
    const errors = validateMeasureReplacement(createDefaultScore(), 1, 1, [
      { ...bar('m2-bass'), isPickup: true },
    ]);
    expect(errors).toEqual([{ staffIndex: 1, measureIndex: 1, reason: 'changes the pickup flag' }]);
  });

  test('rejects malformed, over-full and colliding content', () => {
    const overfull = bar('m1-bass');
    overfull.events.push({ ...overfull.events[0], id: 'extra' });
    expect(check([overfull])).toEqual(['overfull (128/64 quants)']);

    const pitch = bar('m1-bass', 'H4');
    expect(check([pitch])).toEqual(['note "m1-bass-e-n" has invalid pitch "H4"']);

    const duration = bar('m1-bass');
    duration.events[0].duration = 'constructor';
    expect(check([duration])).toEqual(['event "m1-bass-e" has unknown duration "constructor"']);

    expect(check([{ id: 'm1-bass' } as Measure])).toEqual([
      'a measure needs an id and an events array',
    ]);
    expect(check([bar('m2-bass')])).toEqual(['measure id "m2-bass" is already in use']);

    const twice = [bar('m1-bass'), { ...bar('m2-bass'), events: bar('m1-bass').events }];
    expect(check(twice)).toEqual(['event id "m1-bass-e" is already in use']);
  });
});
