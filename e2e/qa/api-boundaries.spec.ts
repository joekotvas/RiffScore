import { test, expect, type Page } from '@playwright/test';

/**
 * What a host can hand the API, against the built package in production React: a bad note value
 * and a malformed score are refused with the editor left standing, and a chord symbol on a beat
 * only the lower staff starts comes through ABC and MusicXML.
 */

/** Opens the QA editor and collects anything the page throws. */
async function openEditor(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'RiffScore release QA' })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const editor = page.locator('[data-riffscore-id="qa"]');
  return { editor, errors };
}

test('an unknown note value is refused and the score still exports', async ({ page }) => {
  const { editor, errors } = await openEditor(page);

  const outcome = await page.evaluate(() => {
    const api = window.riffScore.get('qa')!;
    api.reset('treble', 1).select(0).addNote('C4', 'banana');
    const refused = { ok: api.result.ok, code: api.result.code };
    const stored = api.getScore().staves[0].measures[0].events.length;
    api.addRest('16th').addNote('E4', 'sixtyfourth');
    const durations = api.getScore().staves[0].measures[0].events.map((e) => e.duration);
    const xml = api.export('musicxml');
    return {
      refused,
      stored,
      durations,
      exported: api.result.ok && xml.includes('<step>E</step>'),
    };
  });

  expect(outcome).toEqual({
    refused: { ok: false, code: 'INVALID_DURATION' },
    stored: 0,
    durations: ['sixteenth', 'sixtyfourth'],
    exported: true,
  });
  await expect(editor.getByRole('application')).toBeVisible();
  expect(errors).toEqual([]);
});

const MALFORMED: [string, unknown, string][] = [
  ['a staff with no measures', { staves: [{}] }, 'staves[0].measures must be an array'],
  [
    'a measure with no events',
    { staves: [{ id: 's', clef: 'treble', measures: [{ id: 'm', events: null }] }] },
    'staves[0].measures[0].events must be an array',
  ],
  [
    'an event with an unknown note value',
    {
      staves: [
        {
          id: 's',
          clef: 'treble',
          measures: [
            {
              id: 'm',
              events: [{ id: 'e', duration: 'banana', notes: [{ id: 'n', pitch: 'C4' }] }],
            },
          ],
        },
      ],
    },
    'staves[0].measures[0].events[0] duration "banana" is not a note value',
  ],
];

for (const [name, bad, reason] of MALFORMED) {
  test(`${name} is refused by loadScore and import, and the editor carries on`, async ({
    page,
  }) => {
    const { editor, errors } = await openEditor(page);
    const pitch = editor.getByRole('status').filter({ hasText: 'Measure 1' });

    const outcome = await page.evaluate((score) => {
      const api = window.riffScore.get('qa')!;
      const before = api.getScore();
      api.loadScore(score as never);
      const load = { ok: api.result.ok, code: api.result.code, message: api.result.message };
      const unchangedByLoad = api.getScore() === before;
      api.import('json', JSON.stringify(score));
      const imported = { ok: api.result.ok, code: api.result.code, message: api.result.message };
      return { load, unchangedByLoad, imported, unchangedByImport: api.getScore() === before };
    }, bad);

    expect(outcome).toEqual({
      load: { ok: false, code: 'INVALID_SCORE', message: `Cannot load score: ${reason}` },
      unchangedByLoad: true,
      imported: { ok: false, code: 'IMPORT_FAILED', message: `Import failed: ${reason}` },
      unchangedByImport: true,
    });

    // Still mounted, still editable, still undoable.
    await page.getByRole('button', { name: 'Select first note', exact: true }).click();
    const canvas = editor.getByRole('application');
    await canvas.press('ArrowUp');
    await expect(pitch).toContainText('D4');
    await page.getByRole('button', { name: 'API undo', exact: true }).click();
    await expect(pitch).toContainText('C4');
    expect(errors).toEqual([]);
  });
}

for (const format of ['abc', 'musicxml'] as const) {
  test(`a chord on a beat only the lower staff starts survives ${format}`, async ({ page }) => {
    const { editor, errors } = await openEditor(page);

    const outcome = await page.evaluate((fmt) => {
      const api = window.riffScore.get('qa')!;
      api
        .reset('grand', 1)
        .select(0, 0)
        .addNote('C5', 'whole')
        .select(0, 1)
        .addNote('C3', 'quarter')
        .addNote('D3', 'quarter')
        .addChord({ measure: 0, quant: 16 }, 'G7');
      const text = api.export(fmt);
      const exported = { ok: api.result.ok, status: api.result.status };
      api.reset('treble', 1).import(fmt, text);
      return {
        exported,
        imported: { ok: api.result.ok, status: api.result.status },
        chords: (api.getScore().chordTrack ?? []).map((c) => [c.measure, c.quant, c.symbol]),
      };
    }, format);

    expect(outcome).toEqual({
      exported: { ok: true, status: 'info' },
      imported: { ok: true, status: 'info' },
      chords: [[0, 16, 'G7']],
    });
    await expect(editor.locator('.riff-ChordSymbol')).toHaveText(['G7']);
    expect(errors).toEqual([]);
  });
}

test('page view opens a partial layout and staves of different lengths; a value entered across the barline keeps its length', async ({
  page,
}) => {
  const { editor, errors } = await openEditor(page);

  const loaded = await page.evaluate(() => {
    const api = window.riffScore.get('qa')!;
    const note = (id: string, duration: string, pitch: string) => ({
      id,
      duration,
      dotted: false,
      notes: [{ id: `${id}n`, pitch }],
    });
    const bar = (id: string, pitch: string) => ({ id, events: [note(`${id}e`, 'whole', pitch)] });
    api.loadScore({
      title: 'Uneven',
      timeSignature: '4/4',
      keySignature: 'C',
      bpm: 100,
      staves: [
        {
          id: 'u',
          clef: 'treble',
          keySignature: 'C',
          measures: [bar('u1', 'C5'), bar('u2', 'D5')],
        },
        { id: 'l', clef: 'bass', keySignature: 'C', measures: [bar('l1', 'C3')] },
      ],
      // Only the view is named: the rest of the layout comes from the defaults.
      layout: { viewMode: 'page' },
    } as never);
    return { ok: api.result.ok, code: api.result.code, view: api.getViewMode() };
  });

  // The page is drawn, with both bars of the upper staff and the one bar the lower staff has,
  // before anything else is asked of the editor.
  expect(loaded).toEqual({ ok: true, code: 'SCORE_VALIDATION_WARNINGS', view: 'page' });
  await expect(editor.locator('[data-page-index="0"]')).toBeVisible();
  await expect(editor.locator('[data-page-size="letter"]')).toBeVisible();
  await expect(editor.locator('[data-note-hit-area]')).toHaveCount(3);
  expect(errors).toEqual([]);

  const outcome = await page.evaluate(() => {
    const api = window.riffScore.get('qa')!;
    // A whole note entered three eighths before the barline: 24 quants here, 40 in the next bar.
    api.setViewMode('scroll').reset('treble', 2).select(0);
    api.addRest('half').addRest('eighth').addNote('C4', 'whole');
    const bars = api
      .getScore()
      .staves[0].measures.map((m) => m.events.map((e) => `${e.duration}${e.dotted ? '.' : ''}`));

    // The third event is the note; taking its notes away would leave nothing to draw.
    api.select(0, 0, 2).updateEvent({ notes: [] });
    const hatch = { ok: api.result.ok, code: api.result.code };
    return { bars, hatch };
  });

  expect(outcome).toEqual({
    bars: [
      ['half', 'eighth', 'quarter.'],
      ['half', 'eighth'],
    ],
    hatch: { ok: false, code: 'INVALID_EVENT' },
  });
  await expect(editor.getByRole('application')).toBeVisible();
  expect(errors).toEqual([]);
});
