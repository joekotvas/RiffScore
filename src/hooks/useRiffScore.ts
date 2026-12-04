/**
 * useRiffScore Hook
 *
 * Config-aware wrapper around useScoreLogic that normalizes configuration
 * and derives initial score state from config options.
 */

import { useMemo, useState, useEffect, useSyncExternalStore } from 'react';
import { InteractionConfigStore } from '@/services/InteractionConfigStore';
import { RiffScoreConfig, DeepPartial, Score } from '@/types';
import { mergeRiffConfig } from '@/utils/mergeConfig';
import { generateStaves } from '@/utils/generateScore';
import { importScoreText } from '@/importers';
import { findScoreStructureProblem } from '@/utils/scoreStructure';
import { logger, LogLevel } from '@/utils/debug';

export interface UseRiffScoreResult {
  config: RiffScoreConfig;
  initialScore: Score;
  interaction: InteractionConfigStore;
}

/**
 * Hook that processes RiffScore configuration and derives initial score.
 *
 * Logic:
 * 1. Merge user config with defaults
 * 2. If config.score.abc or config.score.musicxml is provided, import it (Import Mode); on
 *    failure fall through
 * 3. If config.score.staves is provided, use it directly (Render Mode)
 * 4. Otherwise, generate staves from template (Generator Mode)
 * 5. In Render and Generator Mode, config.score.chordTrack travels with the staves
 */
export const useRiffScore = (userConfig: DeepPartial<RiffScoreConfig> = {}): UseRiffScoreResult => {
  // 1. Merge with defaults
  const baseConfig = useMemo(() => mergeRiffConfig(userConfig), [userConfig]);
  const [interaction] = useState(() => new InteractionConfigStore(baseConfig.interaction));
  useEffect(
    () => interaction.setBase(baseConfig.interaction),
    [interaction, baseConfig.interaction]
  );
  const interactionConfig = useSyncExternalStore(
    interaction.subscribe,
    interaction.getSnapshot,
    interaction.getSnapshot
  );
  const config = useMemo(
    () => ({ ...baseConfig, interaction: interactionConfig }),
    [baseConfig, interactionConfig]
  );

  // 2. Derive initial score. The memo keys on the seed values themselves, not the merged config
  //    object (rebuilt on every host render), so a multi-megabyte MusicXML seed is parsed once.
  const {
    abc,
    musicxml,
    staves,
    staff,
    measureCount,
    title,
    timeSignature,
    keySignature,
    bpm,
    chordTrack,
  } = config.score;
  const initialScore = useMemo((): Score => {
    // Import Mode: the tune carries its own title, key, meter and tempo.
    const seeds: [string, string | undefined, 'abc' | 'musicxml'][] = [
      ['ABC', abc, 'abc'],
      ['MusicXML', musicxml, 'musicxml'],
    ];
    for (const [label, text, format] of seeds) {
      if (!text) continue;
      const result = importScoreText(text, format);
      if (result.ok) {
        result.warnings.forEach((w) =>
          logger.log(`${label} import: ${w}`, undefined, LogLevel.WARN)
        );
        return result.score;
      }
      logger.log(`${label} import failed: ${result.error}`, undefined, LogLevel.WARN);
    }

    // The chord track is part of the document, like the staves: without it the seed score would
    // differ from the same score passed to api.loadScore(). Omitted (not `undefined`) when absent.
    const document = { title, timeSignature, keySignature, bpm, ...(chordTrack && { chordTrack }) };

    // Render Mode: Use explicit staves if provided
    if (staves && staves.length > 0) {
      const seeded = { ...document, staves };
      // A host's own JSON is checked like any other score from outside; one the editor cannot
      // hold would otherwise take the whole tree down on first render.
      const problem = findScoreStructureProblem(seeded);
      if (!problem) return seeded;
      logger.log(`config.score ignored: ${problem}`, undefined, LogLevel.WARN);
    }

    // Generator Mode: Generate staves from template
    const generatedStaves = generateStaves(staff ?? 'grand', measureCount ?? 2, keySignature);
    return { ...document, staves: generatedStaves };
  }, [
    abc,
    musicxml,
    staves,
    staff,
    measureCount,
    title,
    timeSignature,
    keySignature,
    bpm,
    chordTrack,
  ]);

  return { config, initialScore, interaction };
};
