/**
 * Ending - The bracket over the measures of one ending ("1.", "2."), or over the part of them that
 * stands on one system.
 *
 * Where a system break (or the edge of a window of measures) cuts an ending, the bracket runs on
 * to the edge: the hook and the label stand where it begins, the closing hook where it ends.
 *
 * @tested src/__tests__/components/Canvas/Ending.test.tsx
 */

import React from 'react';
import { ENDING } from '@/constants';
import { useTheme } from '@/context/ThemeContext';
import { formatEndingNumbers } from '@/services/repeats/RepeatStructure';
import type { Ending as EndingType, MeasurePosition } from '@/types';
import { toDisplayMeasureNumber } from '@/utils/measureIndex';
import './styles/Ending.css';

export interface EndingProps {
  ending: EndingType;
  measures: MeasurePosition[]; // The measures of the ending on this system, left to right
  y: number; // Height of the bracket line
  isClosed: boolean; // The bracket turns down at its right end
}

/** Renders an ending bracket with its numbers inside the left end. */
export const Ending: React.FC<EndingProps> = ({ ending, measures, y, isClosed }) => {
  const { theme } = useTheme();

  const first = measures[0];
  const last = measures[measures.length - 1];
  const isBegun = first.measureIndex === ending.startMeasureIndex;
  const isEnded = last.measureIndex === ending.endMeasureIndex;

  const startX = first.x;
  const endX = last.x + last.width - (isEnded ? ENDING.END_GAP : 0);
  const hookY = y + ENDING.HOOK_HEIGHT;
  const path = [
    isBegun ? `M ${startX} ${hookY} L ${startX} ${y}` : `M ${startX} ${y}`,
    `L ${endX} ${y}`,
    ...(isEnded && isClosed ? [`L ${endX} ${hookY}`] : []),
  ].join(' ');

  const from = toDisplayMeasureNumber(first.measureIndex);
  const to = toDisplayMeasureNumber(last.measureIndex);
  const place = from === to ? `measure ${from}` : `measures ${from} to ${to}`;

  return (
    <g
      className="riff-Ending"
      role="img"
      aria-label={`Ending ${ending.numbers.join(', ')} at ${place}`}
      pointerEvents="none"
    >
      <path
        className="riff-Ending__bracket"
        d={path}
        stroke={theme.score.note}
        strokeWidth={ENDING.LINE_WIDTH}
        fill="none"
      />
      {isBegun && (
        <text
          className="riff-Ending__label"
          x={startX + ENDING.LABEL_OFFSET_X}
          y={y + ENDING.LABEL_OFFSET_Y}
          fontSize={ENDING.LABEL_FONT_SIZE}
          fill={theme.score.note}
        >
          {formatEndingNumbers(ending.numbers)}
        </text>
      )}
    </g>
  );
};

export default Ending;
