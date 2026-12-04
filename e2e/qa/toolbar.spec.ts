import { test, expect, type Page } from '@playwright/test';

/**
 * At phone widths the toolbar rows wrap, so anything that spills past its own line lands on the
 * controls of the line above or below, and a group that cannot wrap runs off the toolbar. Every
 * project (desktop Chromium, Pixel 7, iPhone 13 WebKit) runs each width.
 */
const NARROW_WIDTHS = [320, 360, 390, 430];

/**
 * Opens the QA editor with one edit undone, so Undo and Redo are both enabled. A disabled
 * toolbar button is translucent, which makes it a stacking context that paints above whatever
 * overlaps it and hides the overlap from hit testing.
 */
async function openEditorWithHistory(page: Page) {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'RiffScore release QA' })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const editor = page.locator('[data-riffscore-id="qa"]');
  const pitch = editor.getByRole('status').filter({ hasText: 'Measure 1' });
  await page.getByRole('button', { name: 'Select first note', exact: true }).click();
  const canvas = editor.getByRole('application');
  await canvas.press('ArrowUp');
  await canvas.press('ArrowUp');
  await expect(pitch).toContainText('E4');
  await page.getByRole('button', { name: 'API undo', exact: true }).click();
  await expect(pitch).toContainText('D4');
  for (const name of ['Undo', 'Redo']) {
    const button = editor.getByRole('button', { name, exact: true });
    await expect(button).toBeEnabled();
    await expect(button).toHaveCSS('opacity', '1');
  }
  await editor.locator('.riff-Toolbar').scrollIntoViewIfNeeded();
  return { editor, pitch };
}

/**
 * Layout problems among the toolbar's controls:
 * - a control that reaches outside the toolbar, where the page edge can cut it off;
 * - a control that loses a hit test to an element outside itself, sampled on a grid over its
 *   box (the centre included) so a narrow overlap cannot slip between points.
 */
function toolbarLayoutProblems(page: Page) {
  return page.locator('[data-riffscore-id="qa"] .riff-Toolbar').evaluate((toolbar) => {
    const STEPS = 5;
    const INSET = 2;
    const TOLERANCE = 0.5;
    const describe = (el: Element | null) =>
      el
        ? `<${el.tagName.toLowerCase()} class="${el.getAttribute('class') ?? ''}">`
        : 'nothing (the point is outside the viewport)';
    const bounds = toolbar.getBoundingClientRect();
    return [...toolbar.querySelectorAll('button, input, select')].flatMap((control) => {
      const name =
        control.getAttribute('aria-label') ?? control.textContent?.trim() ?? describe(control);
      const box = control.getBoundingClientRect();
      const problems: string[] = [];
      if (
        box.left < bounds.left - TOLERANCE ||
        box.right > bounds.right + TOLERANCE ||
        box.top < bounds.top - TOLERANCE ||
        box.bottom > bounds.bottom + TOLERANCE
      ) {
        problems.push(
          `${name} extends outside the toolbar: x ${box.left.toFixed(1)}..${box.right.toFixed(1)}` +
            ` against the toolbar's ${bounds.left.toFixed(1)}..${bounds.right.toFixed(1)}`
        );
      }
      const covering = new Set<string>();
      for (let row = 0; row < STEPS; row++) {
        for (let column = 0; column < STEPS; column++) {
          const x = box.left + INSET + (column * (box.width - 2 * INSET)) / (STEPS - 1);
          const y = box.top + INSET + (row * (box.height - 2 * INSET)) / (STEPS - 1);
          const top = document.elementFromPoint(x, y);
          if (!top || !control.contains(top)) covering.add(describe(top));
        }
      }
      if (covering.size > 0) problems.push(`${name} is covered by ${[...covering].join(', ')}`);
      return problems;
    });
  });
}

for (const width of NARROW_WIDTHS) {
  test(`toolbar controls stay inside the toolbar and uncovered at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await openEditorWithHistory(page);
    expect(await toolbarLayoutProblems(page)).toEqual([]);
  });
}

test('Undo and Redo are each the top element at their centre and respond to a click', async ({
  page,
}) => {
  const { editor, pitch } = await openEditorWithHistory(page);
  for (const [name, expected] of [
    ['Redo', 'E4'],
    ['Undo', 'D4'],
  ]) {
    const button = editor.getByRole('button', { name, exact: true });
    const isTopAtCentre = await button.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      return top !== null && el.contains(top);
    });
    expect(isTopAtCentre, `${name} is the top element at its own centre`).toBe(true);
    await button.click();
    await expect(pitch).toContainText(expected);
  }
});
