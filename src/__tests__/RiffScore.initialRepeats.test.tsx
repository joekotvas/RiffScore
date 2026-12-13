/**
 * Repeats as part of the initial score: `config.score` keeps them, as it keeps the chord track.
 */
import React from 'react';
import { render } from '@testing-library/react';
import { RiffScore } from '../RiffScore';
import { end, ending, scoreWithRepeats, start } from './fixtures/repeats';

const repeatSigns = [start(0), end(1, 3)];
const endings = [ending([1, 2], 1), ending([3], 2)];
const structureOf = (id: string) => {
  const { repeatSigns: signs, endings: brackets } = window.riffScore.get(id)!.getScore();
  return { signs, brackets };
};

test('config.score keeps its repeat signs and endings', () => {
  render(
    <RiffScore id="config-repeats" config={{ score: scoreWithRepeats(3, repeatSigns, endings) }} />
  );

  expect(structureOf('config-repeats')).toEqual({ signs: repeatSigns, brackets: endings });
});

test('config.score repeats also apply to generated staves', () => {
  render(
    <RiffScore
      id="generated-repeats"
      config={{ score: { staff: 'treble', measureCount: 3, repeatSigns, endings } }}
    />
  );

  expect(structureOf('generated-repeats')).toEqual({ signs: repeatSigns, brackets: endings });
});

test('unusable repeats are set aside and the rest of the score is kept', () => {
  render(
    <RiffScore
      id="bad-repeats"
      config={{ score: { ...scoreWithRepeats(3, repeatSigns), endings: [ending([], 1)] } }}
    />
  );

  expect(structureOf('bad-repeats')).toEqual({ signs: repeatSigns, brackets: undefined });
  expect(window.riffScore.get('bad-repeats')!.getScore().staves[0].measures).toHaveLength(3);
});
