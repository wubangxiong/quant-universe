/**
 * Single lazily-built market dataset shared by the 3D engine and the React HUD.
 * Everything is deterministic (fixed seed) and explicitly simulated.
 */
import { generateMarket, type MarketData } from './market';

let cache: MarketData | null = null;

export function getMarket(): MarketData {
  if (!cache) cache = generateMarket();
  return cache;
}
