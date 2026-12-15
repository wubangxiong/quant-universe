import { useStore, type SceneKey } from '../store/useStore';
import { audio } from '../audio/AudioEngine';
import { getEvent } from '../data/events';
import { runScreen } from '../data/screener';
import type { Engine } from './context';

export function toggleFullscreen() {
  if (document.fullscreenElement) {
    void document.exitFullscreen();
  } else {
    void document.documentElement.requestFullscreen().catch(() => undefined);
  }
}

/** Bring the 3D stage in line with a store scene change (used by HUD + hotkeys). */
export function applyScene(engine: Engine, scene: SceneKey) {
  const st = useStore.getState();
  const { stage, market } = engine;

  if (scene === 'kline') {
    const stock = st.selected ?? market.sectors[0].leader;
    if (stock) {
      stage.showStock(stock);
      if (!st.selected) st.selectStock(stock);
    }
    stage.setScene('kline');
    return;
  }

  if (scene === 'scanner') {
    const outcome = st.screen ?? runScreen(market.stocks);
    if (!st.screen) st.setScreen(outcome);
    stage.setScene('scanner');
    stage.runScanner(outcome);
    return;
  }

  if (scene === 'timeline') {
    stage.setScene('timeline');
    stage.setTimelineProgress(st.tmProgress);
    return;
  }

  if (scene === 'event') {
    stage.setScene('event');
    stage.showEvent(getEvent(st.eventId));
    return;
  }

  stage.setScene(scene);
  if (scene === 'universe') {
    stage.clearSectorFocus();
    st.focusSector(null);
  }
}

export function toggleMovie(engine: Engine | null) {
  if (!engine) return;
  const st = useStore.getState();
  if (st.movie) {
    engine.director.stop();
    audio.play('ui');
  } else {
    audio.play('whoosh');
    engine.director.play(st.duration);
  }
}
