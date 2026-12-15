import { createContext, useContext } from 'react';
import type { Stage } from '../engine/Stage';
import type { MovieDirector } from '../animation/movie';
import type { MarketData } from '../data/market';

export interface Engine {
  stage: Stage;
  director: MovieDirector;
  market: MarketData;
}

export const EngineCtx = createContext<Engine | null>(null);

export function useEngine(): Engine {
  const e = useContext(EngineCtx);
  if (!e) throw new Error('Quant Universe engine is not ready yet');
  return e;
}
