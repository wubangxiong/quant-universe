/**
 * DeepSeek chat API client (OpenAI-compatible).
 *
 * The API key is supplied by the user at runtime and persisted only in this
 * browser's localStorage. It is never bundled, logged or sent anywhere except
 * to api.deepseek.com. If no key is configured the app falls back to the local
 * rule engine, so every feature still works offline.
 */

const ENDPOINT = 'https://api.deepseek.com/chat/completions';

export type DeepSeekModel = 'deepseek-chat' | 'deepseek-reasoner';

export const DEEPSEEK_MODELS: { key: DeepSeekModel; label: string }[] = [
  { key: 'deepseek-chat', label: 'V3 · 通用' },
  { key: 'deepseek-reasoner', label: 'R1 · 推理' },
];

const KEY_STORAGE = 'quant-universe.deepseek.key';
const MODEL_STORAGE = 'quant-universe.deepseek.model';

const KEY_PATTERN = /^sk-[A-Za-z0-9_-]{16,}$/;

function readStorage(key: string): string {
  try {
    return window.localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

function writeStorage(key: string, value: string): void {
  try {
    if (value) window.localStorage.setItem(key, value);
    else window.localStorage.removeItem(key);
  } catch {
    /* private mode / storage disabled — ignore */
  }
}

export function loadDeepSeekKey(): string {
  return readStorage(KEY_STORAGE);
}

export function saveDeepSeekKey(key: string): void {
  writeStorage(KEY_STORAGE, key.trim());
}

/** 仅接受 sk- 开头的 DeepSeek Key，且长度不少于 20 位。 */
export function dsKeyValid(key: string): boolean {
  return KEY_PATTERN.test(key.trim());
}

/** 展示用掩码：sk-xx…abcd */
export function maskKey(key: string): string {
  const k = key.trim();
  if (k.length <= 8) return k.slice(0, 2) + '…';
  return k.slice(0, 5) + '…' + k.slice(-4);
}

export function clearDeepSeekKey(): void {
  writeStorage(KEY_STORAGE, '');
}

export function loadDeepSeekModel(): DeepSeekModel {
  return readStorage(MODEL_STORAGE) === 'deepseek-reasoner' ? 'deepseek-reasoner' : 'deepseek-chat';
}

export function saveDeepSeekModel(model: string): void {
  writeStorage(MODEL_STORAGE, model);
}

export interface ChatRequest {
  apiKey: string;
  model: string;
  system: string;
  user: string;
  temperature?: number;
  /** Ask for a strict JSON object (supported by deepseek-chat). */
  json?: boolean;
  timeoutMs?: number;
}

export interface ChatUsage {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
}

export interface ChatResult {
  content: string;
  model: string;
  usage?: ChatUsage;
}

async function describeError(res: Response): Promise<string> {
  let detail = '';
  try {
    const body = (await res.json()) as { error?: { message?: string } };
    detail = body.error?.message ?? '';
  } catch {
    /* non-JSON error body */
  }
  switch (res.status) {
    case 400:
      return `DeepSeek 请求参数错误${detail ? '：' + detail : ''}`;
    case 401:
      return 'DeepSeek API Key 无效，请检查后重试（401）';
    case 402:
      return 'DeepSeek 账户余额不足（402）';
    case 429:
      return 'DeepSeek 请求过于频繁（429），请稍后重试';
    case 500:
    case 502:
    case 503:
    case 504:
      return 'DeepSeek 服务暂时不可用，请稍后重试';
    default:
      return `DeepSeek 请求失败（HTTP ${res.status}）${detail ? '：' + detail : ''}`;
  }
}

/** Single non-streaming chat completion with a hard timeout. */
export async function chatDeepSeek(req: ChatRequest): Promise<ChatResult> {
  const apiKey = req.apiKey.trim();
  if (!apiKey) throw new Error('未配置 DeepSeek API Key');

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), req.timeoutMs ?? 45000);

  try {
    const res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: req.model || 'deepseek-chat',
        messages: [
          { role: 'system', content: req.system },
          { role: 'user', content: req.user },
        ],
        temperature: req.temperature ?? 0.4,
        stream: false,
        ...(req.json && req.model !== 'deepseek-reasoner'
          ? { response_format: { type: 'json_object' } }
          : {}),
      }),
      signal: controller.signal,
    });

    if (!res.ok) throw new Error(await describeError(res));

    const data = (await res.json()) as {
      model?: string;
      choices?: { message?: { content?: string } }[];
      usage?: ChatUsage;
    };
    const content = data.choices?.[0]?.message?.content?.trim();
    if (!content) throw new Error('DeepSeek 返回内容为空');
    return { content, model: data.model || req.model, usage: data.usage };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('DeepSeek 请求超时，请重试或缩短自定义要求');
    }
    if (err instanceof TypeError) {
      throw new Error('无法连接 DeepSeek（网络不可达或浏览器 CORS 受限）');
    }
    throw err;
  } finally {
    window.clearTimeout(timer);
  }
}
