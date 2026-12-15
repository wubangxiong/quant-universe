/**
 * Sector definitions. `tone` is used for particle tinting of sector labels / beams,
 * while individual particle colour is driven by price change (A-share convention:
 * red = up, green = down).
 */

export interface SectorDef {
  key: string;
  name: string;
  en: string;
  count: number;
  /** sector-level long term drift bias */
  bias: number;
  /** sector volatility multiplier */
  vol: number;
  /** vertical placement bias in the universe (higher = more "sky") */
  lift: number;
  tone: string;
}

export const SECTORS: SectorDef[] = [
  { key: 'semi', name: '半导体', en: 'SEMICONDUCTOR', count: 320, bias: 0.0011, vol: 1.55, lift: 1.0, tone: '#00E5FF' },
  { key: 'ai', name: '人工智能', en: 'ARTIFICIAL INTEL', count: 300, bias: 0.0014, vol: 1.7, lift: 1.45, tone: '#7C5CFF' },
  { key: 'robot', name: '机器人', en: 'ROBOTICS', count: 210, bias: 0.0012, vol: 1.5, lift: 1.15, tone: '#00FFB2' },
  { key: 'energy', name: '新能源', en: 'NEW ENERGY', count: 330, bias: 0.0004, vol: 1.35, lift: 0.55, tone: '#00E68A' },
  { key: 'space', name: '商业航天', en: 'AEROSPACE', count: 140, bias: 0.0016, vol: 1.85, lift: 1.7, tone: '#A855F7' },
  { key: 'consumer', name: '消费', en: 'CONSUMER', count: 300, bias: 0.0002, vol: 1.0, lift: -0.5, tone: '#FFD166' },
  { key: 'pharma', name: '医药生物', en: 'BIOTECH', count: 280, bias: 0.0001, vol: 1.2, lift: 0.5, tone: '#4ADE80' },
  { key: 'finance', name: '金融', en: 'FINANCIALS', count: 210, bias: -0.0001, vol: 0.75, lift: -0.85, tone: '#38BDF8' },
  { key: 'defense', name: '国防军工', en: 'DEFENSE', count: 160, bias: 0.0008, vol: 1.45, lift: 1.25, tone: '#FF7A45' },
  { key: 'metal', name: '有色金属', en: 'NON-FERROUS', count: 170, bias: 0.0005, vol: 1.3, lift: -0.7, tone: '#FFB020' },
  { key: 'auto', name: '汽车零部件', en: 'AUTO PARTS', count: 250, bias: 0.0006, vol: 1.25, lift: -0.1, tone: '#22D3EE' },
  { key: 'media', name: '传媒', en: 'MEDIA', count: 130, bias: 0.0003, vol: 1.4, lift: 0.0, tone: '#F472B6' },
];

export const SECTOR_MAP: Record<string, SectorDef> = SECTORS.reduce((acc, s) => {
  acc[s.key] = s;
  return acc;
}, {} as Record<string, SectorDef>);

/**
 * Cross sector correlation matrix (illustrative structure derived from typical
 * historical co-movement patterns). Rows/cols follow SECTORS order.
 * Used ONLY to drive connective light beams — never presented as capital flow.
 */
export const CORRELATION: number[][] = [
  // semi   ai   robot energy space cons pharm fin def  metal auto media
  [1.0, 0.82, 0.71, 0.54, 0.47, 0.31, 0.28, 0.36, 0.44, 0.52, 0.66, 0.5],
  [0.82, 1.0, 0.77, 0.49, 0.52, 0.3, 0.26, 0.33, 0.42, 0.4, 0.63, 0.58],
  [0.71, 0.77, 1.0, 0.44, 0.4, 0.25, 0.22, 0.28, 0.4, 0.37, 0.7, 0.38],
  [0.54, 0.49, 0.44, 1.0, 0.35, 0.4, 0.3, 0.34, 0.3, 0.68, 0.72, 0.27],
  [0.47, 0.52, 0.4, 0.35, 1.0, 0.2, 0.18, 0.3, 0.62, 0.31, 0.36, 0.24],
  [0.31, 0.3, 0.25, 0.4, 0.2, 1.0, 0.46, 0.42, 0.18, 0.26, 0.34, 0.5],
  [0.28, 0.26, 0.22, 0.3, 0.18, 0.46, 1.0, 0.3, 0.14, 0.2, 0.24, 0.3],
  [0.36, 0.33, 0.28, 0.34, 0.3, 0.42, 0.3, 1.0, 0.26, 0.44, 0.36, 0.33],
  [0.44, 0.42, 0.4, 0.3, 0.62, 0.18, 0.14, 0.26, 1.0, 0.3, 0.32, 0.2],
  [0.52, 0.4, 0.37, 0.68, 0.31, 0.26, 0.2, 0.44, 0.3, 1.0, 0.58, 0.22],
  [0.66, 0.63, 0.7, 0.72, 0.36, 0.34, 0.24, 0.36, 0.32, 0.58, 1.0, 0.3],
  [0.5, 0.58, 0.38, 0.27, 0.24, 0.5, 0.3, 0.33, 0.2, 0.22, 0.3, 1.0],
];
