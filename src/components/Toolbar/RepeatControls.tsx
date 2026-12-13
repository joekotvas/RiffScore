/**
 * RepeatControls
 *
 * Toolbar group for repeats on the selected measures: the two repeat signs, and a menu for the
 * play count and the endings.
 */
import React, { useRef, useState } from 'react';
import { ListOrdered } from 'lucide-react';
import ToolbarButton from './ToolbarButton';
import RepeatOverlay from './Menus/RepeatOverlay';
import { CONFIG } from '@/config';
import type { ScoreRepeatsGroup } from '@/hooks/score/types';

const ICON_SIZE = CONFIG.toolbar.iconSize;

/**
 * Repeat Sign Icon - thick and thin barline with two dots
 * Drawn as a start repeat; an end repeat is its mirror image.
 */
const RepeatSignIcon: React.FC<{ type: 'start' | 'end' }> = ({ type }) => (
  <svg width={ICON_SIZE} height={ICON_SIZE} viewBox={`0 0 ${ICON_SIZE} ${ICON_SIZE}`} fill="none">
    <g transform={type === 'end' ? `translate(${ICON_SIZE} 0) scale(-1 1)` : undefined}>
      {/* Thick barline */}
      <line x1={5} y1={4} x2={5} y2={16} stroke="currentColor" strokeWidth={2.5} />
      {/* Thin barline */}
      <line x1={9} y1={4} x2={9} y2={16} stroke="currentColor" strokeWidth={1} />
      {/* Dots */}
      <circle cx={13} cy={8} r={1.5} fill="currentColor" />
      <circle cx={13} cy={12} r={1.5} fill="currentColor" />
    </g>
  </svg>
);

interface RepeatControlsProps {
  repeats: ScoreRepeatsGroup; // Repeats at the selection, and the actions on them
  variant?: 'default' | 'ghost'; // Visual style variant
}

/**
 * RepeatControls
 *
 * Toggles the start and end repeat of the selected measures and opens the menu for the rest.
 *
 * @tested src/__tests__/components/Toolbar/RepeatControls.test.tsx
 */
const RepeatControls: React.FC<RepeatControlsProps> = ({ repeats, variant }) => {
  const [isOpen, setIsOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  return (
    <div className="riff-ControlGroup">
      <ToolbarButton
        onClick={repeats.toggleStart}
        isActive={repeats.hasStart}
        disabled={!repeats.canEdit}
        label="Start Repeat"
        icon={<RepeatSignIcon type="start" />}
        preventFocus={true}
        variant={variant}
      />
      <ToolbarButton
        onClick={repeats.toggleEnd}
        isActive={repeats.playCount !== null}
        disabled={!repeats.canEdit}
        label="End Repeat"
        icon={<RepeatSignIcon type="end" />}
        preventFocus={true}
        variant={variant}
      />
      <ToolbarButton
        ref={menuButtonRef}
        onClick={() => setIsOpen(!isOpen)}
        isActive={isOpen || repeats.endingNumbers !== null}
        disabled={!repeats.canEdit}
        label="Repeat Options"
        icon={<ListOrdered size={18} />}
        variant={variant}
      />
      {isOpen && (
        <RepeatOverlay
          repeats={repeats}
          onClose={() => setIsOpen(false)}
          triggerRef={menuButtonRef as React.RefObject<HTMLElement>}
        />
      )}
    </div>
  );
};

export default RepeatControls;
