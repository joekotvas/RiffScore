/**
 * Repeat controls in the toolbar, used as a person uses them: select measures, press, look at
 * the score.
 */
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RiffScore } from '@/RiffScore';
import type { MusicEditorAPI } from '@/api.types';
import { end, ending, scoreWithRepeats, start } from '../../fixtures/repeats';

const button = (name: string): HTMLElement => screen.getByRole('button', { name });
const menuItem = (name: string): HTMLElement => screen.getByRole('menuitem', { name });

/** Four whole-note measures with measures 1 and 2 selected. */
const openWithSelection = (score = scoreWithRepeats(4)): MusicEditorAPI => {
  render(<RiffScore id="repeat-controls" config={{ score }} />);
  const api = window.riffScore.get('repeat-controls')!;
  act(() => {
    api.select(1).selectRangeTo(2, 0, 0);
  });
  return api;
};

test('there is nothing to repeat without a selection', () => {
  render(<RiffScore id="repeat-controls" config={{ score: scoreWithRepeats(4) }} />);
  act(() => {
    window.riffScore.get('repeat-controls')!.deselectAll();
  });

  for (const name of ['Start Repeat', 'End Repeat', 'Repeat Options']) {
    expect(button(name)).toBeDisabled();
  }
});

test('the two signs go on and off around the selected measures', async () => {
  const user = userEvent.setup();
  const api = openWithSelection();

  await user.click(button('Start Repeat'));
  await user.click(button('End Repeat'));
  expect(api.getScore().repeatSigns).toEqual([start(1), end(2)]);

  await user.click(button('Start Repeat'));
  expect(api.getScore().repeatSigns).toEqual([end(2)]);
});

test('the menu sets the ending and the play count, and closes', async () => {
  const user = userEvent.setup();
  const api = openWithSelection();

  await user.click(button('Repeat Options'));
  expect(screen.queryByRole('menuitem', { name: 'Remove Ending' })).not.toBeInTheDocument();
  await user.click(menuItem('1., 2.'));
  expect(screen.queryByRole('menu')).not.toBeInTheDocument();

  await user.click(button('Repeat Options'));
  await user.click(menuItem('Play 3 Times'));
  expect(api.getScore()).toMatchObject({
    repeatSigns: [end(2, 3)],
    endings: [ending([1, 2], 1, 2)],
  });
});

test('the menu removes the ending', async () => {
  const user = userEvent.setup();
  const api = openWithSelection(scoreWithRepeats(4, [end(2)], [ending([1], 1, 2)]));

  await user.click(button('Repeat Options'));
  await user.click(menuItem('Remove Ending'));
  expect(api.getScore().endings).toBeUndefined();
});

test('the menu closes with Escape and changes nothing', async () => {
  const user = userEvent.setup();
  const api = openWithSelection();

  await user.click(button('Repeat Options'));
  await waitFor(() => expect(menuItem('1.')).toHaveFocus());
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  expect(api.getScore().endings).toBeUndefined();
});
