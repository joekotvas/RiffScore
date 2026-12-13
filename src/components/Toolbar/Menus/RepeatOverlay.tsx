import React from 'react';
import { REPEAT_MENU } from '@/constants';
import type { ScoreRepeatsGroup } from '@/hooks/score/types';
import { formatEndingNumbers } from '@/services/repeats/RepeatStructure';
import DropdownOverlay, { DropdownItem } from './DropdownOverlay';

import './styles/RepeatOverlay.css';

interface RepeatOverlayProps {
  repeats: ScoreRepeatsGroup; // Repeats at the selection, and the actions on them
  onClose: () => void;
  triggerRef: React.RefObject<HTMLElement>;
}

/**
 * Menu for the ending over the selected measures and for how often their repeat is played.
 *
 * @tested src/__tests__/components/Toolbar/RepeatControls.test.tsx
 */
const RepeatOverlay: React.FC<RepeatOverlayProps> = ({ repeats, onClose, triggerRef }) => {
  const choose = (action: () => void) => () => {
    action();
    onClose();
  };

  return (
    <DropdownOverlay onClose={onClose} triggerRef={triggerRef} width={176}>
      <div className="riff-DropdownHeader">
        <h3 className="riff-DropdownHeader__title">Ending</h3>
      </div>
      <div className="riff-RepeatOverlay__list">
        {REPEAT_MENU.ENDINGS.map((numbers) => (
          <DropdownItem
            key={numbers.join()}
            onClick={choose(() => repeats.setEnding(numbers))}
            isSelected={repeats.endingNumbers?.join() === numbers.join()}
          >
            {formatEndingNumbers(numbers)}
          </DropdownItem>
        ))}
        {repeats.endingNumbers && (
          <DropdownItem onClick={choose(repeats.removeEnding)}>Remove Ending</DropdownItem>
        )}
      </div>
      <div className="riff-DropdownHeader">
        <h3 className="riff-DropdownHeader__title">End Repeat</h3>
      </div>
      <div className="riff-RepeatOverlay__list">
        {REPEAT_MENU.TIMES.map((times) => (
          <DropdownItem
            key={times}
            onClick={choose(() => repeats.setPlayCount(times))}
            isSelected={repeats.playCount === times}
          >
            {`Play ${times} Times`}
          </DropdownItem>
        ))}
      </div>
    </DropdownOverlay>
  );
};

export default RepeatOverlay;
