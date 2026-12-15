import { useCallback, useState } from 'react';
import { StageView } from './components/StageView';
import { Hud } from './components/Hud';
import { EngineCtx, type Engine } from './components/context';

export default function App() {
  const [engine, setEngine] = useState<Engine | null>(null);
  const handleReady = useCallback((e: Engine) => setEngine(e), []);

  return (
    <EngineCtx.Provider value={engine}>
      <StageView onReady={handleReady}>{engine && <Hud />}</StageView>
    </EngineCtx.Provider>
  );
}
