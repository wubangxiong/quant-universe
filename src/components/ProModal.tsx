import { useEffect } from 'react';

interface Props {
  open: boolean;
  onClose: () => void;
}

const base = import.meta.env.BASE_URL;

/** 专业量化介绍弹窗：二维码 + 实战软件展示（首次进入自动弹一次） */
export default function ProModal({ open, onClose }: Props) {
  useEffect(() => {
    if (!open) return;
    document.body.classList.add('qx-modal-open');
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.classList.remove('qx-modal-open');
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="qx-mask"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="qx-box" role="dialog" aria-modal="true" aria-label="专业量化">
        <header className="qx-head">
          <div>
            <div className="qx-kicker">PRO QUANT · 专业量化</div>
            <h3 className="qx-title">想体验专业量化？</h3>
          </div>
          <span className="qx-tag gold">QQ / 微信</span>
          <button className="qx-close" type="button" onClick={onClose} title="关闭 (Esc)">
            ✕
          </button>
        </header>

        <div className="qx-body">
          <div className="pro-hook">
            <b>开源演示版只是起点</b>
            <span>扫码交流，免费体验专业量化。策略逻辑与回测代码全部开源，可自行核对。</span>
          </div>

          <div className="pro-qrrow">
            <div className="pro-cell qr">
              <img src={`${base}wechat-qr.png`} alt="QQ 群二维码" />
              <span className="pro-tip">QQ扫码 · WGG股票量化VIP群</span>
            </div>
            <div className="pro-cell pro">
              <img src={`${base}pro-software.jpg`} alt="本人自制实战专业量化软件" />
              <span className="pro-tip">自制实战量化软件</span>
            </div>
          </div>

          <a className="pro-link" href="https://b23.tv/bprFPZA" target="_blank" rel="noopener">
            B站看教学视频 →
          </a>

          <div className="pro-trust">
            <div>
              <b>✓</b>
              <span>开源代码可查，回测过程可复现</span>
            </div>
            <div>
              <b>✓</b>
              <span>可交流策略研究与回测方法（历史案例，仅供研究）</span>
            </div>
            <div>
              <b>✓</b>
              <span>如后续提供投顾类服务，由持牌方在合规前提下开展</span>
            </div>
          </div>

          <div className="pro-risk">
            本项目为开源技术演示，不构成荐股；如需投顾类服务请核验对方持牌资质。历史回测不代表未来收益，市场有风险。
          </div>

          <div className="qx-acts">
            <button className="qx-btn primary" type="button" onClick={onClose}>
              开始使用 →
            </button>
            <button className="qx-btn ghost" type="button" onClick={onClose}>
              关闭
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
