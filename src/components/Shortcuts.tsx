import { useEffect } from 'react';
import { useEngine } from './context';
import { useStore, SCENE_META, type Quality, type Ratio } from '../store/useStore';
import { audio } from '../audio/AudioEngine';
import { toggleFullscreen, toggleMovie } from './actions';

const RATIO_ORDER: Ratio[] = ['16:9', '9:16', '1:1'];
const QUALITY_ORDER: Quality[] = ['low', 'medium', 'high', 'cinema'];

function isTyping(e: KeyboardEvent): boolean {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
}

/**
 * Global keyboard layer. Space = movie, F = fullscreen, H = hide UI,
 * R = ratio, V = quality, 1–6 = scenes, Esc = unwind.
 */
export function Shortcuts() {
  const engine = useEngine();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e)) return;
      if (document.body.classList.contains('qx-modal-open')) return;
      const st = useStore.getState();
      if (!st.entered) return;

      if (e.code === 'Space') {
        e.preventDefault();
        if (st.verdict) return;
        if (st.movie) {
          st.togglePauseMovie();
          audio.play('ui');
        } else {
          toggleMovie(engine);
        }
        return;
      }

      if (st.verdict) {
        if (e.key.toLowerCase() === 'escape') {
          st.closeVerdict();
          audio.play('ui');
        }
        return;
      }

      switch (e.key.toLowerCase()) {
        case 'f':
          e.preventDefault();
          toggleFullscreen();
          break;
        case 'h':
          e.preventDefault();
          st.toggleHiddenUI();
          audio.play('ui');
          break;
        case 'r':
          e.preventDefault();
          st.setRatio(RATIO_ORDER[(RATIO_ORDER.indexOf(st.ratio) + 1) % RATIO_ORDER.length]);
          audio.play('ui');
          break;
        case 'v':
          e.preventDefault();
          st.setQuality(QUALITY_ORDER[(QUALITY_ORDER.indexOf(st.quality) + 1) % QUALITY_ORDER.length]);
          audio.play('ui');
          break;
        case 'escape':
          if (st.showLogo) st.setShowLogo(false);
          else if (st.movie) engine.director.stop();
          else if (st.hiddenUI) st.toggleHiddenUI();
          else if (st.scene !== 'universe') st.setScene('universe');
          audio.play('ui');
          break;
        default: {
          const idx = Number(e.key) - 1;
          if (idx >= 0 && idx < SCENE_META.length && !st.movie) {
            audio.play('ui');
            st.setScene(SCENE_META[idx].key);
          }
        }
      }
    };

    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [engine]);

  return null;
}
