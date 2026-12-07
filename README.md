# SignalRadar

An Android signal radar for one specific trade: **shorting overbought 30-minute RSI on Binance TradFi perpetuals that have a live A-share / Hong Kong listing**, filtered by domestic valuation data. It also ships a turtle-rule position sizing calculator so a signal turns into a concrete size and stop level.

The app is a single WebView wrapped around a tiny local HTTP server, so it runs offline-first, needs no server of its own, and can push real system notifications even when the screen is off.

- Package: `com.signalradar.app`
- Version: 1.3 (versionCode 4) · minSdk 26 (Android 8.0) · targetSdk 34
- APK size: ~69 KB

## Screenshots

| Equities radar | Risk calculator | Risk calculator (dark) |
| --- | --- | --- |
| ![Equities](docs/screenshots/01-equities-view.png) | ![Risk](docs/screenshots/02-risk-calculator.png) | ![Risk dark](docs/screenshots/03-risk-dark.png) |

The UI copy is Chinese; the project is aimed at traders watching A-share / HK names against their Binance synthetic perpetuals.

## The three views

### 1. Crypto radar

A seven-condition screen for small-cap protocols: market-cap band, real fee revenue, fee-based valuation, liquidity, revenue trend, supply structure, and manually verified float / catalysts. Candidates are scored card-by-card so you can see which condition failed rather than just a pass list.

### 2. A-share & HK equities

The tradable universe is the intersection of two sets:

1. Symbols that actually have a **Binance TradFi perpetual** (confirmed against the live 239-symbol `ticker/24hr` book, not guessed tickers), and
2. The same company listed in mainland China or Hong Kong.

Each symbol then has to pass a **valuation gate** built from domestic data — PE-TTM and PB pulled from Eastmoney / Tencent:

| Gate | Rule |
| --- | --- |
| Loose | PE ≥ 30 or PB ≥ 5 |
| Standard (default) | PE ≥ 50 or PB ≥ 8 |
| Strict | PE ≥ 80 or PB ≥ 15 |

Loss-making companies have no meaningful PE, so they pass on PB ≥ 5 alone; if PB is missing the symbol is listed as "no earnings support" rather than silently dropped.

For every survivor the card computes RSI(14) on 30-minute candles (Wilder smoothing) and marks the entry condition as met when **RSI ≥ 70 inside the trading session and no stop-out yet today**. The card also shows the domestic share price, the Binance perpetual price, and the spread between them.

### 3. Risk management calculator

Turtle-rule sizing. Inputs: direction, current price, ATR, risk per trade (USDC), account equity (optional), stop multiple (1N–3N) and leverage.

```
stop distance   = multiple × ATR          (default 2N)
quantity        = risk / stop distance
notional        = quantity × price
margin          = notional / leverage
long  stop      = price − stop distance   (below entry)
short stop      = price + stop distance   (above entry)
```

Position size is therefore inversely proportional to volatility: the same 10 USDC of risk buys less when ATR is high. Outputs are notional in USDC, stop price, stop distance, margin, and round-trip taker fees, plus a price ladder that mirrors itself when you flip direction, and a pyramiding card (add 0.5N per unit, up to 4 units, trailing the whole position to −2N from the last add — roughly 2.5R if the full stack gets stopped out).

A "load from symbol" action fills price and a freshly computed ATR(20) from any symbol that already has candles, converting local-currency ATR into USDC at the live FX rate.

## Notifications

When RSI crosses 70 the app raises a system notification carrying the symbol and the RSI value. It is visible on the lock screen and uses the system default notification sound.

Three layers cooperate:

1. **JS** decides whether a signal fired and dedupes (first hit of the day, or a fresh cross up through 70 — at most one alert per 30-minute candle).
2. **`WatchService`**, a foreground service, ticks every 60 seconds and calls `window.SR_TICK()` through `evaluateJavascript`, so detection keeps running even when the activity is backgrounded and timers are throttled.
3. **`Notifier`** posts on a `IMPORTANCE_HIGH` channel with `VISIBILITY_PUBLIC`; a second silent `LOW` channel keeps a persistent "watching" notification alive.

Notification permission is requested at runtime on Android 13+.

## Auto-refresh

No manual pull-to-refresh is needed, and polling is **not** tied to the visible tab — switching to the risk calculator does not stop data collection.

| Data | Market open | Market closed |
| --- | --- | --- |
| Quotes, perpetual book, FX | 15 s | 60 s |
| 30-minute candles (RSI) | 60 s | 5 min |

Rendering is split from evaluation: `evaluateAll()` runs on every cycle (data + notification check), `paintStocks()` only touches the DOM when the equities view is visible. Returning to the foreground triggers an immediate refresh instead of waiting for the next cycle. A status strip under the app bar shows the last fetch age and turns grey if the poller looks suspended by the OS.

## Data sources

| Endpoint | Provides |
| --- | --- |
| `qt.gtimg.cn` | A-share / HK delayed quotes, PE, PB, market cap |
| `ifzq.gtimg.cn` | A-share 30-minute candles (fallback) |
| `hq.sinajs.cn` | Quotes, FX (`fx_susdcny`, `fx_shkdcny`), A-share 30-minute candles |
| `push2his.eastmoney.com` | Hong Kong 30-minute candles |
| `push2.eastmoney.com/api/qt/stock/get` | PE (`f115`) / PB (`f167`) backfill, one symbol at a time |
| `fapi.binance.com/fapi/v1/ticker/24hr` | Full TradFi perpetual book in one request |
| `futures/usdt/tickers` (Gate.io) | Mirror fallback when Binance is unreachable |

Two practical notes baked into the code:

- Binance's batch `ulist.np` endpoint on Eastmoney rate-limits by IP and drops the connection, so valuation backfill is per-symbol with retries and a one-day local cache.
- Perpetual tickers are matched against the full book instead of being derived from the equity code — guessed symbols like `INNOLIGHTUSDT` simply do not exist.
- When Binance is blocked (DNS poisoning is common on mainland networks) the app falls back to Gate.io and labels the subtitle "Gate mirror".

## Architecture

```
WebView (web/)
   │  fetch('/api/proxy?url=…')
   ▼
AssetServer  127.0.0.1 loopback HTTP server
   │  · serves assets/web/*
   │  · /api/proxy with a domain whitelist, adds Referer, decodes GBK → UTF-8
   ▼
Remote quote APIs

WebView ──window.SRNative (JavascriptInterface)──► Bridge
                                                   ├─ Notifier
                                                   ├─ WatchService (60 s tick)
                                                   └─ permission / settings
```

The local server exists because `file://` pages have a null origin, which breaks CORS on every quote API, and because Sina returns GBK that a `fetch` cannot decode itself.

## Build

No Gradle. The build is a straight `aapt2 → javac → d8 → zipalign → apksigner` pipeline.

```bash
export ANDROID_HOME=/path/to/android-sdk     # needs build-tools 34.0.0 + platform android-34
export JAVA_HOME=/path/to/jdk-17
cd android
./build.sh                                    # output: dist/signal-radar.apk
```

`build.sh` copies `web/` into `android/assets/web/` first, so the frontend is the single source of truth. A signing keystore is generated on the first run if one is missing; override with `KS_PATH` / `KS_PASS`, and version with `VERSION_CODE` / `VERSION_NAME`.

To try the frontend without building: serve `web/` over HTTP and open it — the `/api/proxy` calls fall back to direct requests and CORS will block most quote APIs, so the in-app path is the real one.

## Repository layout

```
web/         frontend: index.html, styles.css, app.js, data.js (ES5, no build step)
android/     Java sources, manifest, resources, gradle-free build.sh
backtest/    Python research: 30m RSI short backtests and HTML report generators
docs/        screenshots
```

The `backtest/` scripts replay the same rule on historical candles and emit standalone HTML reports (`backtest-stop.html` is the current exit-stop variant). Generated `result*.json` caches are not committed.

## Limitations

- Binance endpoints are often unreachable on mainland networks; the Gate mirror covers confirmed symbols only, so a stale mirror list hides symbols added since.
- Eastmoney HK candles and per-symbol valuation calls are rate-limited and occasionally return nothing; the UI shows `—` rather than a fabricated number.
- Background reliability depends on the ROM. The service asks for a 60-second wake-up, but MIUI / ColorOS / EMUI usually require "allow background activity" and disabling battery optimisation.
- Synthetic perpetuals are cash-settled. There is no equity, and they add funding costs and wick risk that the underlying share does not have.

## Disclaimer

This is a personal tool published for reference. Nothing here is investment advice. Crypto derivatives are restricted or illegal in several jurisdictions, including mainland China, and trading them is not protected by law. Data comes from public endpoints that may be delayed, wrong, or missing. Use at your own risk.

## License

MIT — see [LICENSE](LICENSE).
