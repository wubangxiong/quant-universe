import { useEffect, useRef, useState } from 'react';
import { useStore } from '../store/useStore';
import { DEEPSEEK_MODELS, dsKeyValid, loadDeepSeekKey, maskKey } from '../data/deepseek';

interface Props {
  open: boolean;
  onClose: () => void;
}

type Notice = { tone: 'ok' | 'warn' | 'err'; text: string } | null;

/** DeepSeek API Key 弹窗：用户自备 Key，只保存到本机 localStorage */
export default function KeyModal({ open, onClose }: Props) {
  const key = useStore((s) => s.apiKey);
  const apiModel = useStore((s) => s.apiModel);
  const setApiKey = useStore((s) => s.setApiKey);
  const setApiModel = useStore((s) => s.setApiModel);
  const [input, setInput] = useState('');
  const [notice, setNotice] = useState<Notice>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setNotice(null);
    document.body.classList.add('qx-modal-open');
    const timer = window.setTimeout(() => inputRef.current?.focus(), 60);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
      document.body.classList.remove('qx-modal-open');
    };
  }, [open, onClose]);

  if (!open) return null;

  const handleSave = () => {
    const value = input.trim();
    if (!value) {
      setNotice({ tone: 'warn', text: '请先粘贴 DeepSeek API Key（sk- 开头）' });
      return;
    }
    if (!dsKeyValid(value)) {
      setNotice({ tone: 'err', text: 'Key 格式不对：应以 sk- 开头，且长度不少于 20 位' });
      return;
    }
    setApiKey(value);
    if (loadDeepSeekKey() !== value) {
      setNotice({ tone: 'err', text: '浏览器禁用了本地存储，Key 无法保存' });
      return;
    }
    setInput('');
    setNotice({ tone: 'ok', text: '已保存到本机 · 全站 AI 分析将直连 DeepSeek' });
  };

  const handleClear = () => {
    setApiKey('');
    setInput('');
    setNotice({ tone: 'warn', text: '已清除本机 Key · 回退为内置规则引擎' });
  };

  return (
    <div
      className="qx-mask"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="qx-box" role="dialog" aria-modal="true" aria-label="DeepSeek API Key">
        <header className="qx-head">
          <div>
            <div className="qx-kicker">DEEPSEEK · YOUR KEY</div>
            <h3 className="qx-title">接入你自己的 DeepSeek</h3>
          </div>
          <span className="qx-tag">本机保存</span>
          <button className="qx-close" type="button" onClick={onClose} title="关闭 (Esc)">
            ✕
          </button>
        </header>

        <div className="qx-body">
          <div className="qx-tip">
            <b>为什么填你自己的 Key？</b>
            <span>
              本项目开源、无内置密钥。AI 分析由你的浏览器直连 DeepSeek 生成，Key 只写在
              <b> 本机 localStorage</b>，不会上传到任何服务器，也不会进入代码仓库；不填则使用内置规则引擎。
            </span>
          </div>

          <div className="qx-field">
            <label>DeepSeek API Key</label>
            <div className="qx-input-row">
              <input
                ref={inputRef}
                className="qx-input"
                type="password"
                value={input}
                placeholder={key ? '已保存，粘贴新 Key 可覆盖' : 'sk-... （留空 = 规则引擎）'}
                autoComplete="off"
                spellCheck={false}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSave();
                }}
              />
              <button className="qx-btn primary" type="button" onClick={handleSave}>
                保存
              </button>
              <button className="qx-btn ghost" type="button" onClick={handleClear}>
                清除
              </button>
            </div>
            <div className={`qx-state${key ? ' ok' : ''}`}>
              {key ? `已设置（${maskKey(key)}）· AI 分析将走 DeepSeek` : '未设置 · 使用内置规则引擎（非 AI 生成）'}
            </div>
            {notice && <div className={`qx-state ${notice.tone}`}>{notice.text}</div>}
          </div>

          <div className="qx-field">
            <label>推理模型</label>
            <div className="seg qx-model-seg">
              {DEEPSEEK_MODELS.map((m) => (
                <button
                  key={m.key}
                  type="button"
                  className={apiModel === m.key ? 'active' : ''}
                  onClick={() => setApiModel(m.key)}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div className="qx-link-row">
            <span>还没有 Key？</span>
            <a href="https://platform.deepseek.com/api_keys" target="_blank" rel="noopener">
              去 DeepSeek 平台申请 →
            </a>
          </div>

          <div className="qx-acts">
            <button className="qx-btn primary" type="button" onClick={onClose}>
              完成
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
