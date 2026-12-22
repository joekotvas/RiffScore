import { act, renderHook } from '@testing-library/react';
import { CONFIG } from '@/config';
import { playNote } from '@/engines/toneEngine';
import { useScoreInteraction } from '@/hooks/interaction/useScoreInteraction';
import { createDefaultScore, createDefaultSelection } from '@/types';

jest.mock('@/engines/toneEngine', () => ({ playNote: jest.fn() }));

function setup(pitches: string[], key = 'C') {
  const score = createDefaultScore();
  score.staves[0].keySignature = key;
  score.staves[0].measures = [
    {
      id: 'm',
      events: [
        {
          id: 'e',
          duration: 'quarter',
          dotted: false,
          notes: pitches.map((pitch, i) => ({ id: String(i), pitch })),
        },
      ],
    },
  ];
  const props = {
    scoreRef: { current: score },
    selection: createDefaultSelection(),
    onSelectNote: jest.fn(),
    onUpdatePitch: jest.fn(),
  };
  const { result } = renderHook(() => useScoreInteraction(props));
  const start = () =>
    act(() =>
      result.current.handleDragStart({
        measureIndex: 0,
        eventId: 'e',
        noteId: '0',
        startPitch: pitches[0],
        startY: 120,
        selectAllInEvent: true,
      })
    );
  start();
  return { start, update: props.onUpdatePitch };
}

function move(...steps: number[]) {
  act(() => {
    for (const step of steps) {
      document.dispatchEvent(
        new MouseEvent('mousemove', { clientY: 120 - (step * CONFIG.lineHeight) / 2 })
      );
    }
  });
}

beforeEach(() => jest.clearAllMocks());

it('previews changes once per pitch, including a return to the original accidental', () => {
  const { update, start } = setup(['C#4']);
  move(0, 0.1);
  expect(playNote).not.toHaveBeenCalled();
  move(1, 1.1, 0, -1);
  expect(playNote).toHaveBeenCalledTimes(3);
  expect(playNote).toHaveBeenNthCalledWith(1, 'D4');
  expect(playNote).toHaveBeenNthCalledWith(2, 'C#4');
  expect(playNote).toHaveBeenNthCalledWith(3, 'B3');
  expect(update).toHaveBeenNthCalledWith(2, 0, 'e', '0', 'C#4');
  act(() => {
    document.dispatchEvent(new MouseEvent('mouseup'));
  });
  move(2);
  expect(playNote).toHaveBeenCalledTimes(3);
  start();
  move(-1);
  expect(playNote).toHaveBeenCalledTimes(4);
});

it('plays only the grabbed note of a chord in the staff key', () => {
  const { update } = setup(['E4', 'G4'], 'G');
  move(1);
  expect(update).toHaveBeenCalledTimes(2);
  expect(playNote).toHaveBeenCalledTimes(1);
  expect(playNote).toHaveBeenCalledWith('F#4');
});

it('does not replay a pitch clamped at the piano limit', () => {
  setup(['B7']);
  move(1, 2, 3);
  expect(playNote).toHaveBeenCalledTimes(1);
  expect(playNote).toHaveBeenCalledWith('C8');
});
