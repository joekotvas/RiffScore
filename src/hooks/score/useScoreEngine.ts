import { useState, useEffect, useCallback, useSyncExternalStore } from 'react';
import { ScoreEngine } from '@/engines/ScoreEngine';
import { Score, ChordRecognitionConfig } from '@/types';

export const useScoreEngine = (initialScore?: Score, recognition?: ChordRecognitionConfig) => {
  // Use useState with lazy initializer to create engine instance only once
  const [engine] = useState(() => new ScoreEngine(initialScore, recognition));

  // Read the engine's state as an external store rather than mirroring it into React state from
  // a passive effect: a mutation made before that effect subscribes (e.g. api.loadScore() from
  // an apiRef callback during the first commit) would otherwise never reach the screen.
  const subscribe = useCallback(
    (onStoreChange: () => void) => engine.subscribe(onStoreChange),
    [engine]
  );
  const getSnapshot = useCallback((): Score => engine.getState(), [engine]);
  const score = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  useEffect(() => {
    engine.setChordRecognition(recognition);
  }, [engine, recognition]);

  return {
    score,
    engine,
  };
};
