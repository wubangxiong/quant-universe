# QUANT UNIVERSE

> **Panoramic market engine** — real data handling at the core, cinematic visual language on the surface, short-video pacing in the interaction.

A fully client-side, backend-free, zero-paid-API open-source market visualization. Six full-screen scenes, replayable K-lines and a ten-year time machine, local CSV/JSON import, a one-key 30-second movie mode, and a 9:16 frame built for vertical short video.

```
React 18 + TypeScript + Vite · Three.js · GSAP · Zustand · GLSL · Web Audio
```

> **Data notice**
> The built-in market is **deterministic simulated data** (fixed seed `20261213`, 180 sessions, 2800 symbols, 12 sectors) and is labelled `DEMO` in the UI.
> Local files imported through “导入K线” are labelled `HISTORY`; quotes pulled from Tencent / Sina are labelled `TENCENT/SINA · 真实行情`; the time-machine scene is labelled `REPLAY`.
> Real quotes are an optional, manual, network fetch from public Tencent / Sina endpoints; offline, everything is simulated. Nothing here is investment advice.

## Quick start

```bash
npm install
npm run dev        # http://127.0.0.1:5173
npm run build      # tsc --noEmit && vite build → dist/
npm run preview
```

Node ≥ 18. No API keys, no backend, no external image/video assets — everything is generated at runtime with WebGL / GLSL / Canvas / Web Audio.

## Scenes

1. **Market Universe** — 2800 stock particles clustered by sector, blast-to-gather intro, 3.6s camera pull-back, clickable sector labels, single-click lock, double-click into K-line.
2. **K-line Dimension** — 96 candles extruded from 2D to 3D, volume plane, MA light ribbons, BOLL shell, volume-by-price ridge, depth / x-ray sliders.
3. **Quant Scanner** — 56 × 50 = 2800 matrix instances, sweeping beam, ranked filtering, candidate cards.
4. **Time Machine** — 2015–2026 replay, dual-MA (10/40) backtest with next-open fills, 0.0008 fees, no look-ahead; equity and drawdown grow with the cursor.
5. **Event Propagation** — shockwave → macro → sector → supply chain → company radial network with flowing edges; facts, assumed links and hypothetical inference are labelled separately.
6. **Command Center** — central 3D universe, side panels, bottom timeline and system log as the closing shot.

## Movie mode

`Space` starts the movie. 15 / 30 / 60 second timelines (30s is the master, 15/60 reuse the same cues). 9:16, 16:9 and 1:1 frames. Vertical layout reserves the top 15% for titles, 60% for the scene and 25% for subtitles, clear of Douyin UI. Ends on a logo card.

## Shortcuts

| Key | Action |
|-----|--------|
| `Space` | play / pause movie |
| `1`–`6` | switch scenes |
| `F` | fullscreen |
| `H` | hide HUD (screen recording) |
| `R` | aspect ratio 16:9 → 9:16 → 1:1 |
| `V` | quality low → medium → high → cinema |
| `Esc` | unwind: logo → movie → HUD → universe |

## Local data import

Click “导入K线” in the top bar and pick a `.csv` / `.json` / `.txt` file. On success the app switches to the K-line scene and the badge becomes `HISTORY · 本地导入`.

```csv
date,open,high,low,close,volume
2026-01-02,12.40,12.88,12.31,12.75,18420000
2026-01-03,12.72,13.10,12.65,13.04,22150000
```

At least **61** valid bars; `high ≥ low > 0`; rows are sorted by date. `code` / `name` / `amount` are optional. JSON accepts a plain array or `{ "data": [...] }` / `{ "bars": [...] }`.

## Real market data (Tencent / Sina)

In the K-line scene (hotkey `2`) the left panel can pull **real A-share quotes** with no API key and no backend. It uses `<script>` injection (JSONP) to bypass browser CORS:

- **Tencent**: daily / weekly / monthly adjusted (`qfq`) bars, up to **1023**, with an inline real-time snapshot (name / last / change / turnover / market cap).
- **Sina**: daily / weekly / monthly unadjusted bars, up to 1023, with the snapshot falling back to Tencent.

Enter a 6-digit code (e.g. `600519`, or `sh600519`) → pick source, period and bar count → click “拉取”. On success the top badge becomes `TENCENT · 真实行情` / `SINA · 真实行情` and the live-snapshot card appears on the right. Quick chips cover Moutai, CATL, BYD, SMIC, East Money and Seres.

If the endpoint is rate-limited / offline / unknown, the UI shows an error and keeps the current frame intact. Pulled data is real public-market data for technical demo and research only — **not investment advice**. Offline, the built-in `DEMO` dataset works without any network.

## Launch sequence & DeepSeek analysis

On load, a launch gate offers two paths:

- **01 · Symbol** — type a 6-digit A-share code (or pick a quick chip) and click **“⚡ 一键生成 AI 结论”**: it pulls 360 real K-lines, jumps into the K-line dimension and runs the full 5-step analysis pipeline in one click.
- **02 · Market scan** — run the four-stage screener (liquidity / trend / volume / volatility) across the 2,800-symbol dataset.
- **Skip** — enter the demo universe without a symbol.

With **“生成后自动放映电影 · 分镜解说该标的与 AI 分析结论”** checked, the movie starts automatically once the report is ready. Its six scenes narrate the **selected stock and its report** along the timeline: name / code / last price / change / data source; its sector, source, bar count and turnover; strongest factor, RSI / volume ratio / volatility and support / resistance / stop levels; six-factor score, bias, engine used and top risk; source/range, evidence chain and strongest vs. weakest factor; final verdict and disclaimer. Without a report the movie still narrates the stock's market structure and hints how to generate one; with no selection it falls back to the generic demo script. The stock and its report stay in place after the movie ends.

Inside the K-line scene, the left "AI Analysis" panel accepts a **custom requirement** and runs a 5-step pipeline: validate → compute indicators (MA / MACD / RSI / BOLL / volatility / volume) → six-factor weighted score → AI reasoning → report synthesis. The report card shows a score ring, bias verdict, factor contributions, support/resistance/pivot/stop levels, evidence and risks.

**DeepSeek**: paste your API key (`sk-...`) in the launch gate. It is stored only in `localStorage` and never written into source code. Without a key — or if the call fails — the app falls back to the built-in rule engine and still produces a full report. AI output is for research demos only, not investment advice.

## Post-movie settlement · AI backtest verdict modal

Once the movie has **played to the end** (via `Space` or auto-play), a full-screen verdict modal opens automatically, computed locally from the selected stock's K-line:

- **Grid (~61 candidates)**: dual moving average (30), MACD crossover (3), RSI mean reversion (18), BOLL breakout/reversion (4), Donchian breakout (6).
- **Backtest conventions**: signals confirmed at close of bar i-1, filled at open of bar i (no look-ahead); long-only; 0.08% round-trip fee; no slippage / halts; equity baseline ×1.000.
- **Composite score**: weighted annual return, Sharpe, Calmar, total return, excess return, win rate and max drawdown, with penalties for too few / too many trades or low exposure, mapped to 1–99.
- **Modal contents**: score ring and bias badge, best strategy params and reasons, 12 metrics, SVG equity curve vs buy-and-hold (stroke-draw animation) with underwater drawdown chart, interactive TOP 6 ranking, four-segment return comparison, latest 8 trades, plus the fused DeepSeek/local AI report (six factors, key levels, evidence and risks).
- **Controls**: `Esc` / backdrop click / ✕ to close; replay the movie; jump to the K-line scene to review the AI report. While the modal is open, `Space` does not restart the movie and other shortcuts are suppressed.

> Backtests are computed locally from historical K-lines; past performance does not guarantee future results and is for research demos only, not investment advice.

## Implementation notes

- One WebGL context hosting six scene groups, switched via `visible` + opacity tweens, one RAF loop and one dispose pass.
- Parametric camera (`CamState` + `fitDistance`) adapts to any aspect frame; resize is tweened over 0.4s.
- InstancedMesh / single BufferGeometry for candles, wicks, volume, the 2800-cell matrix and the price profile.
- GLSL uniforms drive the blast/gather intro, beams, radar sweep, matrix scan and edge flow.
- EffectComposer + UnrealBloom + OutputPass with ACES Filmic tone mapping; bloom follows the quality tier.
- Adaptive DPR when FPS drops below 42 (floor 1, 2.5s cooldown); 60 FPS target, 30 FPS on low-end.
- 10 synthesized Web Audio cues, no stored assets, mutable at runtime.
- Fully reproducible: mulberry32 + Box-Muller with a fixed seed.

## Deploy to GitHub Pages

`base: './'` is already configured, so `dist/` works on any static host.

1. Push to GitHub (`main`).
2. Settings → Pages → Source: **GitHub Actions**.
3. `.github/workflows/deploy.yml` builds and publishes on every push to `main`.

## License

[MIT](./LICENSE) © 2026 QUANT UNIVERSE

Data is simulated or user-imported; for technical demos and visual research only. Markets carry risk.
