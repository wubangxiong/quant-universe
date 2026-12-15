import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { Stage } from '../engine/Stage';
import { MovieDirector } from '../animation/movie';
import { getMarket } from '../data/dataset';
import { useStore } from '../store/useStore';
import type { Engine } from './context';

const RATIO_AR: Record<string, number> = {
  '16:9': 16 / 9,
  '9:16': 9 / 16,
  '1:1': 1,
};

interface StageViewProps {
  onReady: (engine: Engine) => void;
  children?: ReactNode;
}

/**
 * Owns the single WebGL stage. Everything the HUD needs flows through the
 * Zustand store, so the 3D engine and React tree stay in sync without prop
 * drilling into the render loop.
 */
export function StageView({ onReady, children }: StageViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const universeLayerRef = useRef<HTMLDivElement>(null);
  const eventLayerRef = useRef<HTMLDivElement>(null);
  const readyRef = useRef(onReady);
  readyRef.current = onReady;
  const ratio = useStore((s) => s.ratio);

  useEffect(() => {
    const container = containerRef.current;
    const universeLayer = universeLayerRef.current;
    const eventLayer = eventLayerRef.current;
    if (!container || !universeLayer || !eventLayer) return;

    const market = getMarket();
    const stage = new Stage(container, universeLayer, eventLayer, market, {
      onSelectStock: (stock) => useStore.getState().selectStock(stock),
      onOpenKline: (stock) => {
        const st = useStore.getState();
        st.selectStock(stock);
        stage.showStock(stock);
        stage.setScene('kline');
        st.setScene('kline');
      },
      onSectorClick: (key) => {
        const st = useStore.getState();
        const next = st.sectorFocus === key ? null : key;
        st.focusSector(next);
        stage.focusSector(next);
      },
      onKlineInfo: (info) => useStore.getState().setKlineInfo(info),
      onTmProgress: (p, year) => useStore.getState().setTm(p, year),
    });

    const director = new MovieDirector(stage, market);
    stage.setQuality(useStore.getState().quality);
    stage.start();
    readyRef.current({ stage, director, market });

    const ro = new ResizeObserver(() => {
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w > 1 && h > 1) stage.resize(w, h);
    });
    ro.observe(container);

    return () => {
      ro.disconnect();
      stage.dispose();
    };
  }, []);

  return (
    <div className="stage-shell">
      <div
        className="stage-frame"
        style={{ '--ar': RATIO_AR[ratio] ?? 16 / 9 } as CSSProperties}
      >
        <div ref={containerRef} className="stage-container">
          <div ref={universeLayerRef} className="label-layer" />
          <div ref={eventLayerRef} className="label-layer" />
        </div>
        {children}
      </div>
    </div>
  );
}
