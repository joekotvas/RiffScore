/**
 * Repeat signs and endings as the importers meet them: bar line by bar line, part by part.
 *
 * ABC and MusicXML both hang repeats on bar lines, and write them again in every voice or part. A
 * {@link RepeatTrack} takes down what one of those says; {@link mergeRepeatTracks} makes one
 * structure of them. Bar line `n` stands in front of measure `n`: a `|:` on it opens measure `n`
 * and a `:|` closes measure `n - 1`, whichever of the two the document writes it with.
 *
 * @tested src/__tests__/importers/repeatTrack.test.ts
 */

import { REPEAT_TIMES } from '@/constants';
import type { RepeatStructure } from '@/services/repeats/RepeatStructure';
import type { Ending, RepeatSign } from '@/types';
import { isValidMeasureIndex, toDisplayMeasureNumber } from '@/utils/measureIndex';
import type { Warnings } from './importUtils';

/** Reported under the key `endings`. */
export const ENDINGS_WARNING = 'Repeat endings that could not be read were ignored';

/** The repeats one voice or part writes. */
export class RepeatTrack {
  readonly signs: RepeatSign[] = [];
  readonly endings: Ending[] = [];
  /** The ending whose right end is still to come; its numbers are null if they are unreadable. */
  private open: { numbers: number[] | null; startMeasureIndex: number } | null = null;

  /** `|:` */
  startRepeat(barLine: number): void {
    this.signs.push({ type: 'start', measureIndex: barLine });
  }

  /** `:|`, where `times` counts every time the section is played: once is no repeat. */
  endRepeat(barLine: number, times: number = REPEAT_TIMES.DEFAULT): void {
    if (times < REPEAT_TIMES.DEFAULT) return;
    const isDefault = times === REPEAT_TIMES.DEFAULT;
    this.signs.push({
      type: 'end',
      measureIndex: barLine - 1,
      ...(isDefault ? {} : { times: Math.min(times, REPEAT_TIMES.MAX) }),
    });
  }

  /** The left end of an ending, which is also the right end of one that is still open. */
  openEnding(barLine: number, numbers: number[] | null): void {
    this.finish(barLine);
    this.open = { numbers, startMeasureIndex: barLine };
  }

  /**
   * A bar line that ends an ending, unless it is the one the ending starts on.
   *
   * @returns Whether there was an ending to end
   */
  closeEnding(barLine: number): boolean {
    if (!this.open || barLine <= this.open.startMeasureIndex) return false;
    this.finish(barLine);
    return true;
  }

  /** End what is open, wherever it started: the next ending begins here, or the music is over. */
  finish(barLine: number): void {
    if (this.open?.numbers) {
      const { numbers, startMeasureIndex } = this.open;
      this.endings.push({ numbers, startMeasureIndex, endMeasureIndex: barLine - 1 });
    }
    this.open = null;
  }
}

/**
 * The repeats of a score from those of its parts. What several parts say counts once; where they
 * disagree, the first one is right.
 *
 * @param barCount - Number of measures in the finished score
 */
export const mergeRepeatTracks = (
  tracks: RepeatTrack[],
  barCount: number,
  warnings: Warnings
): RepeatStructure => {
  const signs = new Map<string, RepeatSign>();
  for (const sign of tracks.flatMap((track) => track.signs)) {
    const slot = `${sign.type}:${sign.measureIndex}`;
    if (!isValidMeasureIndex(sign.measureIndex, barCount)) {
      warnings.add('repeats', 'Repeat signs without a bar to repeat were ignored');
    } else if (!signs.has(slot)) signs.set(slot, sign);
  }

  tracks.forEach((track) => track.finish(barCount));
  const endings: Ending[] = [];
  const written = tracks
    .flatMap((track) => track.endings)
    .sort((a, b) => a.startMeasureIndex - b.startMeasureIndex);
  for (const ending of written) {
    const { numbers, startMeasureIndex, endMeasureIndex } = ending;
    const last = endings.at(-1);
    if (startMeasureIndex <= endMeasureIndex && startMeasureIndex > (last?.endMeasureIndex ?? -1)) {
      endings.push(ending);
    } else if (
      startMeasureIndex !== last?.startMeasureIndex ||
      numbers.join() !== last.numbers.join()
    ) {
      const where = `bar ${toDisplayMeasureNumber(startMeasureIndex)}`;
      warnings.add('endings', ENDINGS_WARNING, where);
    }
  }
  return { repeatSigns: [...signs.values()], endings };
};
