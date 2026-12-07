(function () {
  'use strict';

  /* ============================================================
     0 · 基础工具
     ============================================================ */

  var HOST = location.hostname;
  var IN_APP = (HOST === '127.0.0.1' || HOST === 'localhost');
  var VIEW = 'stocks';

  function $(id) { return document.getElementById(id); }

  function loadJSON(k, d) {
    try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; }
  }
  function saveJSON(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {}
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pct(n, digits, signed) {
    if (n == null || !isFinite(n)) return '—';
    var s = n.toFixed(digits == null ? 2 : digits);
    return (signed && n > 0 ? '+' : '') + s + '%';
  }
  function num(n, digits) {
    if (n == null || !isFinite(n)) return '—';
    return n.toFixed(digits == null ? 2 : digits);
  }
  function icon(id, cls) {
    return '<svg class="' + (cls || '') + '" aria-hidden="true"><use href="#' + id + '"/></svg>';
  }
  function toast(msg, ms) {
    var el = $('snack');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.classList.remove('show'); }, ms || 2600);
  }
  /* 统一按东八区计算“现在”，避免设备时区影响交易时段判断 */
  function nowCN() {
    var d = new Date();
    return new Date(d.getTime() + (d.getTimezoneOffset() + 480) * 60000);
  }
  function ymd(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function hhmm(d) {
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }
  function hms(d) {
    return hhmm(d) + ':' + String(d.getSeconds()).padStart(2, '0');
  }

  /* ============================================================
     0.5 · 系统通知（只有装成 App 才有 window.SRNative）
     ============================================================ */

  var NKEY = 'sr.noti.v1';
  var NPERM_KEY = 'sr.noti.perm.v1';

  var NOTI = {
    on: loadJSON(NKEY, true),          // 用户开关，默认开
    perm: loadJSON(NPERM_KEY, null),   // 未知 / true / false
    sdk: 0,
    watch: false,
    warned: false,
    fired: loadJSON('sr.noti.fired.v1', {})
  };

  function native() { return window.SRNative || null; }

  function paintBell() {
    var b = $('btn-bell');
    if (!b) return;
    var live = !!native();
    var on = NOTI.on && live && NOTI.perm !== false;
    b.innerHTML = '<svg aria-hidden="true"><use href="#' + (on ? 'i-bell' : 'i-bell-off') + '"/></svg>';
    b.classList.toggle('on', on);
    b.classList.toggle('off', !on);
    var tip = !live ? '网页预览没有系统通知，装 App 才有'
      : (!NOTI.on ? 'RSI 通知已关闭'
        : (NOTI.perm === false ? '通知被系统关掉了，点一下去打开' : 'RSI 通知已开启'));
    b.setAttribute('title', tip);
    b.setAttribute('aria-label', tip);
  }

  function applyNativeState(st) {
    if (!st) return;
    var hadPerm = NOTI.perm;
    NOTI.perm = !!st.perm;
    NOTI.sdk = st.sdk || NOTI.sdk;
    NOTI.watch = !!st.watch;
    saveJSON(NPERM_KEY, NOTI.perm);
    paintBell();

    var br = native();
    if (!br) return;
    if (NOTI.on && NOTI.perm && !NOTI.watch) {
      try { br.setWatch(true); } catch (e) {}
    } else if (!NOTI.on && NOTI.watch) {
      try { br.setWatch(false); } catch (e) {}
    }
    if (NOTI.on && hadPerm === true && NOTI.perm === false) {
      toast('系统通知被关掉了，点铃铛可去设置里重新打开');
    }
  }

  /* 只在该标的“今天第一次达标”或“从 70 下方重新上穿”时推一条，
     同一根 30 分钟 K 线最多一条，避免每 30 秒刷新就响一次 */
  function fireNotify(it) {
    var br = native();
    if (!br || !NOTI.on || NOTI.perm === false) return;
    if (!it || !it.perp || it.rsi == null || it.rsi < RSI_HOT) return;

    var today = ymd(nowCN());
    var bar = String(it.barAt || '').slice(0, 16);
    var rec = NOTI.fired[it.def.id];
    if (rec && rec.date === today && rec.bar === bar) return;

    var prev = null;
    if (it.rsiAll && it.rsiAll.length >= 2) prev = it.rsiAll[it.rsiAll.length - 2];
    var crossed = (prev == null) || prev < RSI_HOT;
    var fresh = !rec || rec.date !== today;
    if (!crossed && !fresh) return;

    NOTI.fired[it.def.id] = { date: today, bar: bar, at: Date.now() };
    saveJSON('sr.noti.fired.v1', NOTI.fired);

    var px = it.quote ? num(it.quote.price, it.quote.price >= 100 ? 2 : 3) : '—';
    var cp = it.perp ? num(it.perp.p, it.perp.p < 10 ? 3 : 2) + 'U' : '—';
    var sp = it.spread == null ? '—' : pct(it.spread, 1, true);

    var title = it.def.name + ' RSI ' + it.rsi.toFixed(1) + ' · 触发做空';
    var body = it.def.code + ' · 正股 ' + px + ' · 合约 ' + cp + ' · 价差 ' + sp;
    var big = '30 分钟 RSI(14) = ' + it.rsi.toFixed(1) + '（阈值 ' + RSI_HOT + '），' +
      (it.session.open ? it.session.label : '已收盘（只记录，此时不下单）') + '，' +
      (it.stopped ? '今日已标记止损，不再入场' : '今日未触发止损') + '。\n' +
      '策略：' + POS_USDC + ' USDC 名义做空，单笔止损 ' + STOP_USDC + ' USDC，当日最后一根 30 分钟 K 线收盘平仓。';

    try {
      br.notifySignal(JSON.stringify({ tag: 'sr-' + it.def.id, title: title, body: body, big: big }));
    } catch (e) {}
  }

  function checkNotify() {
    if (!NOTI.on || !native()) return;
    var today = ymd(nowCN());
    var dirty = false;
    Object.keys(NOTI.fired).forEach(function (k) {
      var r = NOTI.fired[k];
      if (!r || r.date !== today) { delete NOTI.fired[k]; dirty = true; }
    });
    if (dirty) saveJSON('sr.noti.fired.v1', NOTI.fired);
    S.items.forEach(function (it) {
      if (it.perp && it.rsi != null && it.rsi >= RSI_HOT) fireNotify(it);
    });
  }

  /* ---------- 网络 ---------- */

  function viaProxy(url, ref) {
    if (!IN_APP) return url;
    return '/api/proxy?u=' + encodeURIComponent(url) + (ref ? '&ref=' + encodeURIComponent(ref) : '');
  }

  function fetchText(url, ms) {
    var ctrl = ('AbortController' in window) ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, ms || 12000);
    return fetch(url, { signal: ctrl ? ctrl.signal : undefined, cache: 'no-store' })
      .then(function (r) {
        clearTimeout(timer);
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.text();
      })
      .catch(function (e) { clearTimeout(timer); throw e; });
  }

  function fetchJSON(url, ms) {
    return fetchText(url, ms).then(function (t) { return JSON.parse(t); });
  }

  function setBusy(on, text, quiet) {
    $('progress').hidden = !on;
    var fab = $('fab');
    if (fab) {
      fab.disabled = on && !quiet;
      fab.classList.toggle('spin', on && !quiet);
    }
    if (text && !quiet) $('subtitle').textContent = text;
  }

  /* ============================================================
     1 · A 股 / 港股（币安 TradFi 永续口径）
     ============================================================ */

  var RSI_N = 14, RSI_HOT = 70, MA_N = 60;
  var POS_USDC = 400, STOP_USDC = 10;

  /* 币安已上线 TradFi 永续、且正股在 A 股/港股上市的标的。
     是否“有这只”不靠这个表决定：运行时以合约簿（币安 239 个 TradFi 合约）
     里能否取到价为准，取不到的直接隐藏，所以这里多写几个候选不会产生脏数据。 */
  var UNIVERSE = [
    {
      id: 'unitree', name: '宇树科技', code: '688836.SH', em: '688836', secid: '1.688836',
      mkt: 'CN', mktLabel: '科创板', cur: 'CNY', sign: '¥',
      sk: 'sh688836', kind: 'sina', ref: 'https://finance.sina.com.cn',
      bn: ['UNITREEUSDT'], gate: ['UNITREE_USDT'], ok: 1
    },
    {
      id: 'zhipu', name: '智谱', code: '02513.HK', em: '02513', secid: '116.02513',
      mkt: 'HK', mktLabel: '港股', cur: 'HKD', sign: 'HK$',
      kind: 'em', ref: 'https://quote.eastmoney.com/',
      bn: ['ZHIPUUSDT'], gate: ['ZHIPU_USDT', 'ZHIPUHKD_USDT'], ok: 1
    },
    {
      id: 'minimax', name: 'MiniMax', code: '00100.HK', em: '00100', secid: '116.00100',
      mkt: 'HK', mktLabel: '港股', cur: 'HKD', sign: 'HK$',
      kind: 'em', ref: 'https://quote.eastmoney.com/',
      bn: ['MINIMAXUSDT'], gate: ['MINIMAX_USDT', 'MINIMAXHKD_USDT'], ok: 1
    },
    {
      id: 'innolight', name: '中际旭创', code: '300308.SZ', em: '300308', secid: '0.300308',
      mkt: 'CN', mktLabel: '创业板', cur: 'CNY', sign: '¥',
      sk: 'sz300308', kind: 'sina', ref: 'https://finance.sina.com.cn',
      bn: ['ZHONGJIUSDT', 'INNOLIGHTUSDT'], gate: ['ZHONGJI_USDT']
    },
    {
      id: 'smic', name: '中芯国际', code: '00981.HK', em: '00981', secid: '116.00981',
      mkt: 'HK', mktLabel: '港股', cur: 'HKD', sign: 'HK$',
      kind: 'em', ref: 'https://quote.eastmoney.com/',
      bn: ['HK0981USDT', 'SMICUSDT', 'SMICHKDUSDT'], gate: ['SMIC_USDT']
    },
    {
      id: 'tencent', name: '腾讯控股', code: '00700.HK', em: '00700', secid: '116.00700',
      mkt: 'HK', mktLabel: '港股', cur: 'HKD', sign: 'HK$',
      kind: 'em', ref: 'https://quote.eastmoney.com/',
      bn: ['HK0700USDT', 'TENCENTUSDT'], gate: ['TENCENT_USDT', 'HK0700_USDT'], ok: 1
    },
    {
      id: 'xiaomi', name: '小米集团', code: '01810.HK', em: '01810', secid: '116.01810',
      mkt: 'HK', mktLabel: '港股', cur: 'HKD', sign: 'HK$',
      kind: 'em', ref: 'https://quote.eastmoney.com/',
      bn: ['HK1810USDT', 'XIAOMIUSDT'], gate: ['XIAOMI_USDT'], ok: 1
    },
    {
      id: 'kuaishou', name: '快手', code: '01024.HK', em: '01024', secid: '116.01024',
      mkt: 'HK', mktLabel: '港股', cur: 'HKD', sign: 'HK$',
      kind: 'em', ref: 'https://quote.eastmoney.com/',
      bn: ['KUAISHOUUSDT'], gate: ['KUAISHOU_USDT'], ok: 1
    },
    {
      id: 'meituan', name: '美团', code: '03690.HK', em: '03690', secid: '116.03690',
      mkt: 'HK', mktLabel: '港股', cur: 'HKD', sign: 'HK$',
      kind: 'em', ref: 'https://quote.eastmoney.com/',
      bn: ['MEITUANUSDT'], gate: ['MEITUAN_USDT'], ok: 1
    }
  ];

  /* 估值门槛：PE(TTM) 或 PB 任一越线即算“估值高”；亏损股（PE<0）改用 PB 的更低门槛 */
  var VAL_LEVELS = [
    { k: 'std', label: '高估值', pe: 50, pb: 8, loss: 5, tip: 'PE≥50 或 PB≥8' },
    { k: 'strict', label: '极高', pe: 80, pb: 15, loss: 8, tip: 'PE≥80 或 PB≥15' },
    { k: 'loose', label: '宽松', pe: 30, pb: 5, loss: 3, tip: 'PE≥30 或 PB≥5' },
    { k: 'all', label: '全部', pe: null, pb: null, loss: null, tip: '不过滤' }
  ];

  var FX = { usdcny: null, hkdcny: null, at: 0 };
  var S = {
    items: [],
    perp: { ok: false, src: '', book: {}, n: 0, at: 0 },
    valLevel: loadJSON('sr.val.v1', 'std'),
    updated: null,
    klineAt: 0,
    loading: false,
    lastErr: null
  };
  if (!VAL_LEVELS.some(function (l) { return l.k === S.valLevel; })) S.valLevel = 'std';

  function valLevel() {
    for (var i = 0; i < VAL_LEVELS.length; i++) if (VAL_LEVELS[i].k === S.valLevel) return VAL_LEVELS[i];
    return VAL_LEVELS[0];
  }

  function valCheck(pe, pb) {
    var l = valLevel();
    if (l.pe == null) return true;
    if (pe == null && pb == null) return false;
    if (pe != null && pe > 0) return pe >= l.pe || (pb != null && pb >= l.pb);
    // 亏损股没有 PE 可比：有 PB 就按 PB 的亏损档，没 PB 则按「无盈利支撑」计入
    if (pb != null) return pb >= l.loss;
    return true;
  }

  function valGrade(pe, pb) {
    if (pe != null && pe > 0) {
      if (pe >= 100) return { t: '极高', c: 'vh' };
      if (pe >= 50) return { t: '高', c: 'hi' };
      if (pe >= 30) return { t: '偏高', c: 'mid' };
      return { t: '不贵', c: '' };
    }
    if (pb == null) {
      return (pe != null && pe < 0) ? { t: '亏损', c: 'mid' } : { t: '未知', c: '' };
    }
    if (pb >= 15) return { t: '极高', c: 'vh' };
    if (pb >= 8) return { t: '高', c: 'hi' };
    if (pb >= 5) return { t: '偏高', c: 'mid' };
    return { t: '亏损', c: '' };
  }

  /* ---------- 指标 ---------- */

  function rsiSeries(closes, period) {
    var out = [], i, d, gain = 0, loss = 0;
    for (i = 0; i < closes.length; i++) out.push(null);
    if (closes.length < period + 1) return out;
    for (i = 1; i <= period; i++) {
      d = closes[i] - closes[i - 1];
      if (d > 0) gain += d; else loss -= d;
    }
    gain /= period; loss /= period;
    out[period] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
    for (i = period + 1; i < closes.length; i++) {
      d = closes[i] - closes[i - 1];
      gain = (gain * (period - 1) + (d > 0 ? d : 0)) / period;
      loss = (loss * (period - 1) + (d < 0 ? -d : 0)) / period;
      out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
    }
    return out;
  }

  function maLast(closes, n) {
    if (closes.length < n) return null;
    var s = 0;
    for (var i = closes.length - n; i < closes.length; i++) s += closes[i];
    return s / n;
  }

  /* ---------- 交易时段 ---------- */

  function session(mkt) {
    var d = nowCN();
    var wd = d.getDay();
    var m = d.getHours() * 60 + d.getMinutes();
    if (wd === 0 || wd === 6) return { open: false, label: '周末休市' };
    if (m < 570) return { open: false, label: '未开盘' };
    if (mkt === 'HK') {
      if (m <= 720) return { open: true, label: '盘中' };
      if (m < 780) return { open: false, label: '午间休市' };
      if (m <= 960) return { open: true, label: '盘中' };
      return { open: false, label: '已收盘' };
    }
    if (m <= 690) return { open: true, label: '盘中' };
    if (m < 780) return { open: false, label: '午间休市' };
    if (m <= 900) return { open: true, label: '盘中' };
    return { open: false, label: '已收盘' };
  }

  /* 某根 30 分钟 bar 是否落在正股交易时段内（09:30–11:30 / 13:00–16:00） */
  function barOpen(mkt, hhmmTxt) {
    var p = hhmmTxt.split(':');
    var m = (+p[0]) * 60 + (+p[1]);
    if (m >= 570 && m <= 690) return true;
    if (m >= 780 && m <= (mkt === 'HK' ? 960 : 900)) return true;
    return false;
  }

  /* ---------- 解析 ---------- */

  function parseSinaKline(arr) {
    if (!arr || !arr.length) return [];
    return arr.map(function (b) {
      return { t: b.day, o: +b.open, h: +b.high, l: +b.low, c: +b.close };
    }).filter(function (b) { return isFinite(b.c) && b.c > 0; });
  }

  function parseEmKline(j) {
    var lines = j && j.data && j.data.klines ? j.data.klines : null;
    if (!lines) return [];
    return lines.map(function (s) {
      var f = s.split(',');
      return { t: f[0], o: +f[1], c: +f[2], h: +f[3], l: +f[4] };
    }).filter(function (b) { return isFinite(b.c) && b.c > 0; });
  }

  function parseQtKline(j) {
    var d = j && j.data ? j.data : null;
    if (!d || typeof d !== 'object') return [];
    var key = Object.keys(d)[0];
    var arr = key && d[key] ? (d[key].m30 || d[key].m60 || []) : [];
    return arr.map(function (k) {
      var t = String(k[0]);
      var ts = t.slice(0, 4) + '-' + t.slice(4, 6) + '-' + t.slice(6, 8) + ' ' + t.slice(8, 10) + ':' + t.slice(10, 12);
      return { t: ts, o: +k[1], c: +k[2], h: +k[3], l: +k[4] };
    }).filter(function (b) { return isFinite(b.c) && b.c > 0; });
  }

  function cnStamp(ms) {
    var d = new Date(ms + 8 * 3600 * 1000);
    return d.toISOString().slice(0, 10) + ' ' + d.toISOString().slice(11, 16);
  }

  function parseBinanceKline(arr) {
    if (!Array.isArray(arr)) return [];
    return arr.map(function (k) {
      return { t: cnStamp(+k[0]), o: +k[1], h: +k[2], l: +k[3], c: +k[4] };
    }).filter(function (b) { return isFinite(b.c) && b.c > 0; });
  }

  function parseGateKline(arr) {
    if (!Array.isArray(arr)) return [];
    return arr.map(function (k) {
      return { t: cnStamp(+k.t * 1000), o: +k.o, h: +k.h, l: +k.l, c: +k.c };
    }).filter(function (b) { return isFinite(b.c) && b.c > 0; });
  }

  /* ---------- 汇率 ---------- */

  function loadFx() {
    var url = 'https://hq.sinajs.cn/list=fx_susdcny,fx_shkdcny';
    return fetchText(viaProxy(url, 'https://finance.sina.com.cn'), 10000).then(function (t) {
      var re = /hq_str_fx_(\w+)="([^"]*)"/g, m;
      while ((m = re.exec(t))) {
        var f = m[2].split(',');
        var v = parseFloat(f[1]);
        if (isFinite(v) && v > 0) {
          if (m[1] === 'susdcny') FX.usdcny = v;
          if (m[1] === 'shkdcny') FX.hkdcny = v;
        }
      }
      FX.at = Date.now();
      return FX;
    }).catch(function () { return FX; });
  }

  /* ---------- 正股行情 + 估值 ----------
     腾讯 qt.gtimg.cn 不限流，做主力：价格 / PE(TTM) / 市值，A 股还带 PB；
     东财 ulist 作为补充拉港股 PB 与更准的 PE-TTM，失败不影响主流程。 */

  var QT = 'https://qt.gtimg.cn/q=';

  function qtSym(it) {
    return it.def.mkt === 'HK' ? ('hk' + it.def.em) : it.def.sk;
  }

  function loadDomestic() {
    var keys = S.items.map(qtSym).join(',');
    return fetchText(viaProxy(QT + keys), 14000).then(function (t) {
      var re = /v_(\w+)="([^"]*)"/g, m, hit = 0;
      while ((m = re.exec(t))) {
        var f = m[2].split('~');
        var code = String(f[2] || '');
        var price = parseFloat(f[3]);
        if (!code || !isFinite(price) || price <= 0) continue;
        for (var i = 0; i < S.items.length; i++) {
          var it = S.items[i];
          if (it.def.em !== code) continue;
          var pe = parseFloat(f[39]);
          var pb = parseFloat(f[46]);   // 港股该位是英文名，parseFloat 自然变 NaN
          it.quote = {
            name: f[1] || it.def.name,
            price: price,
            prev: parseFloat(f[4]),
            chgPct: isFinite(parseFloat(f[32])) ? parseFloat(f[32]) : null,
            peTTM: isFinite(pe) ? pe : null,
            pb: isFinite(pb) ? pb : null,
            mcap: parseFloat(f[45]) * 1e8 || null,
            at: String(f[30] || '')
          };
          it.qerr = null;
          hit++;
          break;
        }
      }
      if (!hit) throw new Error('腾讯行情为空');
    }).catch(function (e) {
      S.items.forEach(function (it) { if (!it.quote) it.qerr = e.message || '行情不可用'; });
    }).then(function () {
      applyEmCache();
      return loadEmValuation();
    });
  }

  /* 东财补充：港股 PB（f23）、更准的 PE-TTM（f115）。
     东财会按 IP 限流，所以带 2 次重试 + 本地缓存（PB 一天内变化很小）。 */
  function emCache() { return loadJSON('sr.pb.v1', {}); }

  function applyEmCache() {
    var c = emCache();
    var today = ymd(nowCN());
    S.items.forEach(function (it) {
      var rec = c[it.def.em];
      if (!rec || rec.d !== today || !it.quote) return;
      if (it.quote.pb == null && rec.pb != null) it.quote.pb = rec.pb;
      if (it.quote.peTTM == null && rec.pe != null) it.quote.peTTM = rec.pe;
    });
  }

  /* PB 变化慢：10 分钟补一次就够，避免每 30 秒重复打东财 */
  function needPb() {
    if (!S.pbAt) return true;
    return Date.now() - S.pbAt > 10 * 60 * 1000;
  }

  /* 东财批量接口（ulist）限流很狠，改用逐只 stock/get：实测单只稳过 */
  function fetchOnePb(it) {
    var url = 'https://push2.eastmoney.com/api/qt/stock/get?secid=' + it.def.secid +
      '&fields=f43,f162,f115,f167';
    return fetchText(viaProxy(url, 'https://quote.eastmoney.com/'), 6500).then(function (t) {
      var j = JSON.parse(t);
      var d = j && j.data;
      if (!d) throw new Error('empty');
      var pb = d.f167 ? d.f167 / 100 : null;
      var pe = d.f115 ? d.f115 / 100 : (d.f162 ? d.f162 / 100 : null);
      var cache = emCache(), today = ymd(nowCN());
      if (pb != null || pe != null) cache[it.def.em] = { pb: pb, pe: pe, d: today };
      saveJSON('sr.pb.v1', cache);
      if (it.quote) {
        if (pb != null) it.quote.pb = pb;
        if (pe != null && (it.quote.peTTM == null || it.quote.peTTM < 0)) it.quote.peTTM = pe;
      }
      return true;
    }).catch(function () { return false; });
  }

  function loadEmValuation() {
    if (!needPb()) return Promise.resolve();
    if (S.emBlocked && Date.now() - S.emBlocked < 6 * 60 * 1000) return Promise.resolve();
    return Promise.all(S.items.map(fetchOnePb)).then(function (rs) {
      var ok = rs.filter(Boolean).length;
      S.emOk = ok > 0;
      if (ok > 0) { S.emBlocked = 0; S.pbAt = Date.now(); }
      else S.emBlocked = Date.now();
    });
  }

  /* ---------- 合约簿：先币安，不通再退 Gate 镜像 ---------- */

  function loadPerpBook() {
    var bn = 'https://fapi.binance.com/fapi/v1/ticker/24hr';
    return fetchText(viaProxy(bn), 20000)
      .then(function (t) {
        var arr = JSON.parse(t);
        if (!Array.isArray(arr) || !arr.length) throw new Error('币安返回空');
        var book = {};
        arr.forEach(function (x) {
          var p = +x.lastPrice;
          if (isFinite(p) && p > 0) book[x.symbol] = { p: p, chg: +x.priceChangePercent };
        });
        if (!Object.keys(book).length) throw new Error('币安无有效报价');
        S.perp = { ok: true, src: '币安', book: book, n: arr.length, at: Date.now() };
      })
      .catch(function () {
        var g = 'https://api.gateio.ws/api/v4/futures/usdt/tickers';
        return fetchText(viaProxy(g), 20000).then(function (t) {
          var arr = JSON.parse(t);
          if (!Array.isArray(arr) || !arr.length) throw new Error('Gate 返回空');
          var book = {};
          arr.forEach(function (x) {
            var p = +x.last;
            if (isFinite(p) && p > 0) book[x.contract] = { p: p, chg: +x.change_percentage };
          });
          if (!Object.keys(book).length) throw new Error('Gate 无有效报价');
          S.perp = { ok: true, src: 'Gate', book: book, n: arr.length, at: Date.now(), mirror: true };
        });
      })
      .catch(function () {
        S.perp = { ok: false, src: '', book: {}, n: 0, at: Date.now() };
      });
  }

  function bindPerp(it) {
    it.perp = null;
    // 镜像只在「已确认币安上过这只」的标的上兜底，避免把只在 Gate 上架的标的混进来
    if (S.perp.mirror && !it.def.ok) return;
    var list = (S.perp.mirror ? it.def.gate.concat(it.def.bn) : it.def.bn.concat(it.def.gate));
    for (var i = 0; i < list.length; i++) {
      var t = S.perp.book[list[i]];
      if (t && t.p > 0) {
        it.perp = { sym: list[i], p: t.p, chg: t.chg, src: S.perp.src };
        return;
      }
    }
  }

  /* ---------- K 线 ---------- */

  function setBars(it, bars, src) {
    it.bars = bars;
    var closes = bars.map(function (b) { return b.c; });
    it.rsiAll = rsiSeries(closes, RSI_N);
    it.rsi = it.rsiAll[it.rsiAll.length - 1];
    it.ma = maLast(closes, MA_N);
    it.barAt = bars[bars.length - 1].t;
    it.klineSrc = src;

    var today = ymd(nowCN());
    var cnt = 0, last = '';
    for (var i = 0; i < bars.length; i++) {
      var t = String(bars[i].t);
      if (t.slice(0, 10) !== today) continue;
      if (!barOpen(it.def.mkt, t.slice(11, 16))) continue;   // 只用正股交易时段内的 bar
      if (it.rsiAll[i] != null && it.rsiAll[i] >= RSI_HOT) {
        cnt++;
        last = t.slice(11, 16);
      }
    }
    it.signalsToday = cnt;
    it.lastSignal = last;
    it.kerr = null;
  }

  function perpKline(it) {
    if (!it.perp) return Promise.resolve(false);
    var isGate = (it.perp.src === 'Gate');
    var url = isGate
      ? 'https://api.gateio.ws/api/v4/futures/usdt/candlesticks?contract=' + it.perp.sym + '&interval=30m&limit=250'
      : 'https://fapi.binance.com/fapi/v1/klines?symbol=' + it.perp.sym + '&interval=30m&limit=250';
    return fetchText(viaProxy(url), 15000).then(function (t) {
      var bars = isGate ? parseGateKline(JSON.parse(t)) : parseBinanceKline(JSON.parse(t));
      if (bars.length < 30) return false;
      setBars(it, bars, isGate ? 'Gate 合约' : '币安合约');
      return true;
    }).catch(function () { return false; });
  }

  function qtKline(it) {
    if (it.def.mkt === 'HK') return Promise.resolve(false);
    var url = 'https://ifzq.gtimg.cn/appstock/app/kline/mkline?param=' + it.def.sk + ',m30,,320';
    return fetchText(viaProxy(url), 15000).then(function (t) {
      var bars = parseQtKline(JSON.parse(t));
      if (bars.length < 30) return false;
      setBars(it, bars, '正股·腾讯');
      return true;
    }).catch(function () { return false; });
  }

  function loadKline(it) {
    var d = it.def;
    var done;
    if (d.kind === 'sina') {
      var url = 'https://quotes.sina.cn/cn/api/json_v2.php/CN_MarketDataService.getKLineData?symbol=' +
        d.sk + '&scale=30&ma=no&datalen=260';
      done = fetchText(viaProxy(url, d.ref), 18000).then(function (t) {
        var bars = parseSinaKline(JSON.parse(t));
        if (bars.length < 30) throw new Error('K 线为空');
        setBars(it, bars, '正股·新浪');
      }).catch(function (e) {
        it.kerr = e.message || 'K 线不可用';
        return qtKline(it);
      });
    } else {
      // 港股：东财 30 分钟；被封期间直接走合约 K 线，不浪费请求
      var skipEm = S.emBlocked && Date.now() - S.emBlocked < 10 * 60 * 1000;
      var emUrl = 'https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=' + d.secid +
        '&klt=30&fqt=1&lmt=250&end=20500101&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56';
      done = (skipEm ? Promise.reject(new Error('东财暂不可用')) :
        fetchText(viaProxy(emUrl, d.ref), 10000).then(function (t) {
          var bars = parseEmKline(JSON.parse(t));
          if (bars.length < 30) throw new Error('K 线为空');
          setBars(it, bars, '正股·东财');
          S.emOk = true;
        }).catch(function (e) {
          S.emBlocked = Date.now();
          it.kerr = e.message || 'K 线不可用';
        })
      ).then(function () { return true; }).catch(function () {
        it.kerr = it.kerr || 'K 线不可用';
        return false;
      });
    }
    return done.then(function (ok) {
      if (ok === false || !it.bars || !it.bars.length) return perpKline(it);
      return true;
    });
  }

  /* ---------- 派生字段 ---------- */

  function toUsd(price, cur) {
    if (!price) return null;
    if (cur === 'USD') return price;
    if (!FX.usdcny) return null;
    if (cur === 'CNY') return price / FX.usdcny;
    if (cur === 'HKD') return FX.hkdcny ? price * FX.hkdcny / FX.usdcny : null;
    return null;
  }

  function derive(it) {
    var q = it.quote, d = it.def;
    it.usd = q ? toUsd(q.price, d.cur) : null;
    it.spread = (it.perp && it.usd) ? (it.perp.p - it.usd) / it.usd * 100 : null;
    it.session = session(d.mkt);

    var stopRec = loadJSON('sr.stop.' + d.id, null);
    it.stopped = !!(stopRec && stopRec.date === ymd(nowCN()) && stopRec.on);

    it.pe = q ? q.peTTM : null;
    it.pb = q ? q.pb : null;
    it.vg = valGrade(it.pe, it.pb);
    it.valOk = valCheck(it.pe, it.pb);

    it.c1 = it.rsi != null && it.rsi >= RSI_HOT;
    it.c2 = !!it.session.open;
    it.c3 = !it.stopped;
    it.c4 = !!it.perp;
    it.hit = it.c1 && it.c2 && it.c3;
  }

  /* ---------- 渲染 ---------- */

  function condRow(state, label, detail) {
    var cls = state === 1 ? 'ok' : (state === 0 ? 'no' : 'q');
    var ic = state === 1 ? 'i-check' : (state === 0 ? 'i-close' : 'i-help');
    return '<div class="cond ' + cls + '">' + icon(ic) +
      '<span>' + esc(label) + '</span><em>' + esc(detail) + '</em></div>';
  }

  function peTxt(it) {
    if (it.pe == null) return '<b class="na">—</b>';
    if (it.pe < 0) return '<b class="na">亏损</b>';
    return '<b>' + it.pe.toFixed(it.pe >= 100 ? 0 : 1) + '</b>';
  }

  function stockCard(it) {
    var d = it.def, q = it.quote;
    var chgCls = q && q.chgPct != null ? (q.chgPct >= 0 ? 'up' : 'down') : '';
    var chgTxt = q && q.chgPct != null ? pct(q.chgPct, 2, true) : '—';
    var rsi = it.rsi;
    var hot = rsi != null && rsi >= RSI_HOT;
    var rsiPos = rsi == null ? 0 : Math.max(0, Math.min(100, rsi));

    var spreadTxt = '—', spreadCls = '';
    if (it.spread != null) {
      spreadTxt = pct(it.spread, 1, true);
      spreadCls = it.spread >= 0 ? 'up' : 'down';
    }

    var tag = it.hit ? '<div class="signal-tag on">可做空</div>'
      : (it.c1 ? '<div class="signal-tag">等开盘</div>' : '<div class="signal-tag">观察</div>');

    var cardCls = 'stock-card' + (it.hit ? ' hit' : '') + (it.stopped ? ' off' : '');

    var pxContract = it.perp
      ? '<b>' + num(it.perp.p, it.perp.p < 10 ? 3 : 2) + '<span>U</span></b>'
      : '<b class="na">—</b>';

    var pxSpread = it.spread != null
      ? '<b class="' + spreadCls + '">' + spreadTxt + '</b>'
      : '<b class="na">—</b>';

    var srcNote = it.perp ? (it.perp.sym + ' · ' + it.perp.src) : '';

    return '<article class="' + cardCls + '">' +
      '<div class="card-head">' +
        '<div class="avatar">' + esc(d.name.slice(0, 1)) + '</div>' +
        '<div class="head-main">' +
          '<div class="name">' + esc(d.name) + '<span class="sym">' + esc(d.code) + '</span></div>' +
          '<div class="meta">' +
            '<span>' + esc(d.mktLabel) + '</span><i class="dot"></i>' +
            '<span class="' + chgCls + ' chg-big">' + chgTxt + '</span><i class="dot"></i>' +
            '<span>' + esc(it.session.label) + '</span>' +
          '</div>' +
        '</div>' + tag +
      '</div>' +

      '<div class="px-row">' +
        '<div class="px"><small>正股' + (d.cur === 'HKD' ? '港元' : '人民币') + '</small>' +
          '<b>' + (q ? num(q.price, q.price >= 100 ? 2 : 3) : '—') + '</b></div>' +
        '<div class="px"><small>币安永续</small>' + pxContract + '</div>' +
        '<div class="px"><small>价差' + (it.spread == null ? '' : (it.spread >= 0 ? ' 溢价' : ' 折价')) + '</small>' + pxSpread + '</div>' +
      '</div>' +

      '<div class="fund-row">' +
        '<div><small>PE(TTM)</small>' + peTxt(it) + '</div>' +
        '<div><small>PB</small>' + (it.pb == null ? '<b class="na">—</b>' : '<b>' + it.pb.toFixed(2) + '</b>') + '</div>' +
        '<div><small>估值</small><b class="vg ' + it.vg.c + '">' + esc(it.vg.t) + '</b></div>' +
      '</div>' +

      '<div class="rsi-box">' +
        '<div class="rsi-top"><span>30m RSI(14)' +
          (it.barAt ? ' · ' + esc(String(it.barAt).slice(11, 16)) : '') +
          (it.klineSrc && it.klineSrc !== '正股' ? ' · ' + esc(it.klineSrc) : '') + '</span>' +
          '<b class="' + (hot ? 'hot' : '') + '">' + (rsi == null ? '—' : rsi.toFixed(1)) + '</b></div>' +
        '<div class="rsi-track">' +
          '<div class="fill" style="width:' + rsiPos.toFixed(1) + '%"></div>' +
          '<div class="line70" style="left:70%"></div>' +
          '<div class="knob" style="left:' + rsiPos.toFixed(1) + '%"></div>' +
        '</div>' +
        '<div class="rsi-scale"><span>0</span><span>30</span><span>70</span><span>100</span></div>' +
      '</div>' +

      '<div class="conds">' +
        condRow(rsi == null ? null : (it.c1 ? 1 : 0), 'RSI ≥ ' + RSI_HOT + '（超买做空）',
          rsi == null ? '无数据' : (rsi.toFixed(1) + (it.c1 ? ' · 已到' : ' · 差 ' + (RSI_HOT - rsi).toFixed(1)))) +
        condRow(it.session.open ? 1 : 0, '处于交易时段', it.session.label) +
        condRow(it.stopped ? 0 : 1, '今日未触发止损', it.stopped ? '已停止入场' : '正常') +
        condRow(1, S.perp.mirror ? '合约可取价（镜像）' : '合约可取价', srcNote || '—') +
      '</div>' +

      '<div class="card-foot">' +
        '<span>' + (it.signalsToday ? '今日已触发 ' + it.signalsToday + ' 次 · 最近 ' + esc(it.lastSignal) : '今日尚未触发') +
          (it.kerr ? ' · K 线降级' : '') + '</span>' +
        '<label class="stop-toggle"><input type="checkbox" data-stop="' + d.id + '"' + (it.stopped ? ' checked' : '') + '>今日已止损</label>' +
      '</div>' +
    '</article>';
  }

  function renderStocks() {
    evaluateAll();
    paintStocks();
  }

  /* 只算数据不下发 DOM：切到别的视图时也要跑，否则通知判定会停 */
  function evaluateAll() {
    S.items.forEach(derive);
    checkNotify();
  }

  function paintStocks() {
    var listed = S.items.filter(function (i) { return i.perp; });
    var shown = listed.filter(function (i) { return S.valLevel === 'all' || i.valOk; });
    shown.sort(function (a, b) {
      if (!!b.hit !== !!a.hit) return b.hit ? 1 : -1;
      return (b.rsi == null ? -1 : b.rsi) - (a.rsi == null ? -1 : a.rsi);
    });

    var listEl = $('s-list');
    if (!shown.length) {
      listEl.innerHTML = '<div class="empty"><b>' +
        (S.perp.ok ? '当前门槛下没有标的' : '合约簿取不到') + '</b><p>' +
        (S.perp.ok ? '把估值门槛放宽到「宽松」或「全部」试试。' : '币安与 Gate 都没连上，会自动重试（盘中 15 秒一次）。') +
        '</p></div>';
    } else {
      listEl.innerHTML = shown.map(stockCard).join('');
    }

    var hit = shown.filter(function (i) { return i.hit; });
    var maxRsi = null;
    shown.forEach(function (i) { if (i.rsi != null && (maxRsi == null || i.rsi > maxRsi)) maxRsi = i.rsi; });
    var sp = shown.filter(function (i) { return i.spread != null; });
    var avgSpread = sp.length ? sp.reduce(function (a, b) { return a + b.spread; }, 0) / sp.length : null;

    $('s-hit').textContent = hit.length + '/' + shown.length;
    $('s-valcnt').textContent = shown.length + '/' + listed.length;
    $('s-maxrsi').textContent = maxRsi == null ? '—' : maxRsi.toFixed(1);
    $('s-spread').textContent = avgSpread == null ? '—' : pct(avgSpread, 1, true);

    var rb = $('s-riskbar');
    if (hit.length) {
      rb.hidden = false;
      rb.innerHTML = icon('i-alert') + '<div><b>' + hit.length + ' 个标的进入可做空区间</b>：' +
        hit.map(function (i) { return esc(i.def.name) + ' RSI ' + i.rsi.toFixed(1); }).join('、') +
        '。按策略每个 ' + POS_USDC + ' USDC 名义仓位、单笔止损 ' + STOP_USDC + ' USDC；触及止损后当日不再入场，最后一根 30 分钟 K 线收盘平仓。</div>';
    } else {
      rb.hidden = true;
    }

    var hidden = listed.length - shown.length;
    var moreEl = $('s-more');
    if (moreEl) {
      moreEl.hidden = !hidden;
      moreEl.innerHTML = hidden
        ? '另有 <b>' + hidden + '</b> 个币安标的估值未达「' + valLevel().label + '」门槛（' + valLevel().tip + '），已隐藏：' +
          listed.filter(function (i) { return S.valLevel !== 'all' && !i.valOk; })
            .map(function (i) { return esc(i.def.name); }).join('、')
        : '';
    }

    var parts = [];
    parts.push('自动 · ' + (S.updated ? hms(new Date(S.updated)) : '—'));
    if (S.perp.ok) {
      parts.push(S.perp.mirror
        ? 'Gate 镜像 ' + S.perp.n + ' 个合约（币安不可达）'
        : '币安合约 ' + S.perp.n + ' 个');
    } else {
      parts.push('合约簿不可达');
    }
    var qErr = S.items.filter(function (i) { return i.qerr; }).length;
    if (qErr) parts.push(qErr + ' 个正股行情失败');
    if (VIEW === 'stocks') $('subtitle').textContent = parts.join(' · ');
  }

  /* ---------- 刷新 ---------- */

  /* 盘中：行情 15 秒、K 线 60 秒；收盘后：行情 60 秒、K 线 5 分钟
     （合约 24/7 还在动，价差会变，但此时不产生信号） */
  var GAP_Q_OPEN = 15 * 1000, GAP_Q_IDLE = 60 * 1000;
  var GAP_K_OPEN = 60 * 1000, GAP_K_IDLE = 5 * 60 * 1000;

  function anyOpen() {
    return S.items.some(function (i) { return i.session && i.session.open; });
  }

  function refreshQuotesOnly() {
    return Promise.all([loadDomestic(), loadPerpBook()])
      .then(function () {
        S.items.forEach(bindPerp);
        S.updated = Date.now();
        evaluateAll();
        if (VIEW === 'stocks') paintStocks();
      });
  }

  /* quiet=true：自动轮询用，不抢副标题、不转 FAB、失败不弹 toast */
  function refreshAll(forceKline, quiet) {
    if (S.loading) return Promise.resolve();
    S.loading = true;
    setBusy(true, '正在同步行情与 K 线…', quiet);
    var open = anyOpen();
    var gapK = open ? GAP_K_OPEN : GAP_K_IDLE;
    var needK = forceKline || !S.klineAt || (Date.now() - S.klineAt > gapK);
    return Promise.all([loadFx(), loadDomestic(), loadPerpBook()])
      .then(function () {
        S.items.forEach(bindPerp);
        S.updated = Date.now();
        evaluateAll();                    // 先算，通知不依赖视图是否可见
        if (VIEW === 'stocks') {
          try { paintStocks(); } catch (err) { console.error('[render-early]', err); }
        }
        if (!needK) return;
        var todo = S.items.filter(function (it) { return it.perp; });
        return Promise.all(todo.map(function (it) { return loadKline(it); }));
      })
      .then(function () {
        if (needK) {
          S.klineAt = Date.now();
          return;
        }
        var lack = S.items.filter(function (it) { return it.perp && (!it.bars || !it.bars.length); });
        if (!lack.length) return;
        return Promise.all(lack.map(function (it) { return loadKline(it); }));
      })
      .then(function () {
        S.updated = Date.now();
        S.lastErr = null;
        evaluateAll();
        if (VIEW === 'stocks') {
          try { paintStocks(); } catch (err) { console.error('[render]', err); }
        }
        setBusy(false, null, quiet);
      })
      .catch(function (e) {
        setBusy(false, null, quiet);
        S.lastErr = e && e.message ? e.message : String(e);
        if (VIEW === 'stocks') {
          try { paintStocks(); } catch (err) { console.error('[render2]', err); }
        }
        if (!quiet) toast('部分数据源不可用：' + (e.message || e));
      })
      .finally(function () { S.loading = false; });
  }

  /* ---------- 估值门槛切换 ---------- */

  function renderValChips() {
    var el = $('s-valchips');
    if (!el) return;
    el.innerHTML = VAL_LEVELS.map(function (l) {
      return '<button class="chip' + (S.valLevel === l.k ? ' selected' : '') + '" data-val="' + l.k + '">' +
        (S.valLevel === l.k ? icon('i-check', 'icon-16') : '') + esc(l.label) + '</button>';
    }).join('');
  }

  document.addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('[data-val]') : null;
    if (!b) return;
    S.valLevel = b.getAttribute('data-val');
    saveJSON('sr.val.v1', S.valLevel);
    renderValChips();
    renderStocks();
  });

  /* ---------- 事件 ---------- */

  document.addEventListener('change', function (e) {
    var box = e.target.closest ? e.target.closest('[data-stop]') : null;
    if (!box) return;
    var id = box.getAttribute('data-stop');
    saveJSON('sr.stop.' + id, { date: ymd(nowCN()), on: box.checked });
    renderStocks();
    toast(box.checked ? '已记下：今日停止入场' : '已恢复：今日可继续入场');
  });

  /* ============================================================
     2 · 加密视图（沿用 v1 判定逻辑）
     ============================================================ */

  var API = {
    proto: 'https://api.llama.fi/protocols',
    fees: 'https://api.llama.fi/overview/fees?excludeTotalDataChart=true&excludeTotalDataChartBreakdown=true&dataType=dailyFees',
    gate: 'https://api.gateio.ws/api/v4/spot/tickers',
    lore: 'https://api.coinlore.net/api/tickers/'
  };

  var GATE_MCAP_MIN = 2e7, GATE_MCAP_MAX = 5e9;
  var GATE_REV_MIN = 10000;
  var GATE_YIELD_MIN = 1.0;
  var GATE_VOL_MIN = 1e6;
  var GATE_TREND_MIN = -50;
  var GATE_CIRC_MIN = 0.35;

  var RULES = [
    { k: 'mcap', label: '市值', full: '市值区间', desc: '市值落在 2,000 万 – 50 亿美元：小到有空间，大到不会瞬间归零' },
    { k: 'rev', label: '费用', full: '真实费用', desc: '30 日协议费用 ≥ 1 万美元：有人真的在付钱（费用比收入更难伪造）' },
    { k: 'val', label: '估值', full: '费用估值', desc: '年化费用 ÷ 市值 ≥ 1%：对应 P/F ≤ 100' },
    { k: 'liq', label: '流动性', full: '流动性', desc: '24h 成交额 ≥ 100 万美元（Gate.io 单所口径，偏保守）' },
    { k: 'trend', label: '趋势', full: '费用趋势', desc: '30 日费用环比 > -50%：使用量没有塌陷' },
    { k: 'circ', label: '供应', full: '供应结构', desc: '流通比例 ≥ 35%：避免低流通高 FDV 的解锁砸盘' },
    { k: 'manual', label: '筹码·催化', full: '筹码与催化', desc: '人工核验：筹码是否分散、90 天内是否有可查事件' }
  ];

  var SORTS = {
    score: { label: '匹配度', fn: function (a, b) { return b.score - a.score || b.m - a.m; } },
    mcap: { label: '市值', fn: function (a, b) { return b.m - a.m; } },
    yield: { label: '费用收益率', fn: function (a, b) { return b.y - a.y; } },
    change: { label: '24h 涨幅', fn: function (a, b) { return (b.d || -999) - (a.d || -999); } }
  };

  var C = {
    rows: [], source: 'snapshot', date: '', filter: 'all', cat: 'all', sort: 'score',
    open: {}, manual: loadJSON('radar.manual.v1', {}), booted: false
  };

  function money(n) {
    if (n == null || !isFinite(n)) return '—';
    var a = Math.abs(n);
    if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return '$' + (n / 1e6).toFixed(2) + 'M';
    if (a >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + n.toFixed(0);
  }

  function buildFeeIndex(fees) {
    var byId = {}, byName = {};
    (fees || []).forEach(function (f) {
      var id = String(f.defillamaId == null ? '' : f.defillamaId);
      var v30 = f.total30d || 0;
      if (id && (!byId[id] || (byId[id].total30d || 0) < v30)) byId[id] = f;
      var n = (f.name || '').toLowerCase().trim();
      if (n && (!byName[n] || (byName[n].total30d || 0) < v30)) byName[n] = f;
    });
    return { byId: byId, byName: byName };
  }

  function judge(r) {
    var m = { mcap: null, rev: null, val: null, liq: null, trend: null, circ: null, manual: null };
    m.mcap = (r.m >= GATE_MCAP_MIN && r.m <= GATE_MCAP_MAX) ? 1 : 0;
    m.rev = r.f30 >= GATE_REV_MIN ? 1 : 0;
    m.val = r.y >= GATE_YIELD_MIN ? 1 : 0;
    m.liq = r.v >= GATE_VOL_MIN ? 1 : 0;
    m.trend = (r.tr == null) ? null : (r.tr > GATE_TREND_MIN ? 1 : 0);
    m.circ = (r.ci == null) ? null : (r.ci >= GATE_CIRC_MIN ? 1 : 0);
    var mm = C.manual[r.s];
    m.manual = mm && mm.chip ? 1 : null;
    var score = 0, na = 0, naAuto = 0;
    RULES.forEach(function (rule) {
      var v = m[rule.k];
      if (v === 1) score++;
      else if (v === null) { na++; if (rule.k !== 'manual') naAuto++; }
    });
    return { marks: m, score: score, na: na, naAuto: naAuto };
  }

  function rejudge() {
    C.rows = C.rows.map(function (r) { return Object.assign(r, judge(r)); });
  }

  function compute(proto, fees, gateTickers, lore) {
    var feeIdx = buildFeeIndex(fees && fees.protocols ? fees.protocols : fees);

    var supply = {};
    (lore || []).forEach(function (c) {
      var cs = parseFloat(c.csupply), ts = parseFloat(c.tsupply);
      if (isFinite(cs) && isFinite(ts) && ts > 0) supply[String(c.symbol).toUpperCase()] = cs / ts;
    });

    var vol = {}, px = {}, chg = {};
    (gateTickers || []).forEach(function (g) {
      var pair = g.currency_pair || '';
      if (pair.slice(-5) !== '_USDT') return;
      var sym = pair.split('_')[0];
      var v = parseFloat(g.quote_volume) || 0;
      if (!vol[sym] || vol[sym] < v) {
        vol[sym] = v;
        px[sym] = parseFloat(g.last);
        chg[sym] = parseFloat(g.change_percentage);
      }
    });

    var SKIP = { 'CEX': 1, 'Foundation': 1, 'Reserve Currency': 1, 'SoFi': 1, 'Crypto Card Issuer': 1, 'Trading App': 1 };
    var best = {};
    (proto || []).forEach(function (p) {
      var sym = (p.symbol || '').trim().toUpperCase();
      var mcap = p.mcap;
      var cat = p.category || '';
      if (!sym || !mcap || sym.length > 12 || SKIP[cat]) return;
      if (mcap < 1e7 || mcap > 8e9) return;
      if (best[sym] && best[sym].m >= mcap) return;
      var f = feeIdx.byId[String(p.id)] || feeIdx.byName[(p.name || '').toLowerCase().trim()] || null;
      best[sym] = {
        s: sym, n: p.name || sym, c: cat, m: Math.round(mcap), t: Math.round(p.tvl || 0),
        f30: Math.round((f && f.total30d) || 0), f7: Math.round((f && f.total7d) || 0),
        tr: f ? f.change_30dover30d : null, ch: (p.chains || []).slice(0, 2)
      };
    });

    var rows = [];
    Object.keys(best).forEach(function (sym) {
      var r = best[sym];
      r.y = r.m ? (r.f30 * 12) / r.m * 100 : 0;
      r.v = Math.round(vol[sym] || 0);
      r.to = r.m && r.v ? (r.v / r.m) * 100 : null;
      r.ci = supply[sym] == null ? null : Math.round(supply[sym] * 1000) / 1000;
      r.p = px[sym];
      r.d = chg[sym];
      rows.push(r);
    });

    rows = rows.map(function (r) { return Object.assign(r, judge(r)); });
    rows = rows.filter(function (r) { return r.score >= 3; });
    rows.sort(SORTS.score.fn);
    return rows;
  }

  function loadLive() {
    setBusy(true, '正在同步协议数据…');
    return Promise.allSettled([
      fetchJSON(API.proto),
      fetchJSON(API.fees),
      fetchJSON(API.gate, 20000),
      fetchJSON(API.lore, 15000)
    ]).then(function (res) {
      var ok = res[0].status === 'fulfilled' && res[1].status === 'fulfilled';
      if (!ok) throw new Error('核心数据源不可用');
      var rows = compute(res[0].value, res[1].value,
        res[2].status === 'fulfilled' ? res[2].value : [],
        res[3].status === 'fulfilled' ? (res[3].value.data || []) : []);
      if (!rows.length) throw new Error('筛选结果为空');
      C.rows = rows;
      C.source = 'live';
      C.date = ymd(nowCN());
      saveJSON('radar.cache.v1', { date: C.date, rows: rows });
      return rows.length;
    }).finally(function () { setBusy(false); });
  }

  function useSnapshot(reason) {
    var snap = window.RADAR_SNAPSHOT || { meta: {}, rows: [] };
    C.rows = (snap.rows || []).map(function (r) { return Object.assign({}, r); });
    C.source = 'snapshot';
    C.date = (snap.meta && snap.meta.priceAt) || '—';
    rejudge();
    if (reason) toast(reason, 3600);
  }

  function visibleRows() {
    var f = C.filter, c = C.cat;
    return C.rows.filter(function (r) {
      if (c !== 'all' && r.c !== c) return false;
      if (f === 'strong' && r.score < 5) return false;
      if (f === 'verify' && r.naAuto === 0) return false;
      if (f === 'yield' && r.y < 3) return false;
      return true;
    }).sort(SORTS[C.sort].fn);
  }

  function renderFilters() {
    var rows = C.rows;
    var defs = [
      { k: 'all', label: '全部', n: rows.length },
      { k: 'strong', label: '达标 ≥5', n: rows.filter(function (r) { return r.score >= 5; }).length },
      { k: 'verify', label: '供应未覆盖', n: rows.filter(function (r) { return r.naAuto > 0; }).length },
      { k: 'yield', label: '收益率 ≥3%', n: rows.filter(function (r) { return r.y >= 3; }).length }
    ];
    $('filters').innerHTML = defs.map(function (d) {
      return '<button class="chip' + (C.filter === d.k ? ' selected' : '') + '" data-filter="' + d.k + '">' +
        (C.filter === d.k ? icon('i-check', 'icon-16') : '') +
        esc(d.label) + '<span class="count">' + d.n + '</span></button>';
    }).join('');

    var counts = {};
    rows.forEach(function (r) { counts[r.c] = (counts[r.c] || 0) + 1; });
    var cats = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; }).slice(0, 10);
    $('cats').innerHTML = '<button class="chip' + (C.cat === 'all' ? ' selected' : '') + '" data-cat="all">' +
      (C.cat === 'all' ? icon('i-check', 'icon-16') : '') + '全部板块</button>' +
      cats.map(function (c) {
        return '<button class="chip' + (C.cat === c ? ' selected' : '') + '" data-cat="' + esc(c) + '">' +
          (C.cat === c ? icon('i-check', 'icon-16') : '') + esc(c) + '<span class="count">' + counts[c] + '</span></button>';
      }).join('');
  }

  function badge(rule) {
    var r = this;
    var v = r.marks[rule.k];
    var cls = v === 1 ? 'pass' : (v === null ? 'na' : 'fail');
    var ic = v === 1 ? 'i-check' : (v === null ? 'i-help' : 'i-close');
    return '<span class="badge ' + cls + '" title="' + esc(rule.desc) + '">' + icon(ic) + esc(rule.label) + '</span>';
  }

  function ruleLine(rule, r) {
    var v = r.marks[rule.k];
    var cls = v === 1 ? 'ok' : (v === null ? 'q' : 'no');
    var ic = v === 1 ? 'i-check' : (v === null ? 'i-help' : 'i-close');
    var actual = '';
    if (rule.k === 'mcap') actual = money(r.m);
    if (rule.k === 'rev') actual = money(r.f30) + ' / 30天';
    if (rule.k === 'val') actual = pct(r.y) + ' 年化';
    if (rule.k === 'liq') actual = money(r.v) + ' / 24h';
    if (rule.k === 'trend') actual = r.tr == null ? '无数据' : pct(r.tr, 1) + ' 环比';
    if (rule.k === 'circ') actual = r.ci == null ? '未覆盖' : pct(r.ci * 100, 1);
    if (rule.k === 'manual') actual = v === 1 ? '已勾选' : '未核验';
    return '<div class="rule">' + icon(ic, 'icon-16 ' + cls) +
      '<div><b>' + esc(rule.full) + '</b> <em>· ' + esc(actual) + '</em><br>' + esc(rule.desc) + '</div></div>';
  }

  function cryptoCard(r) {
    var chgCls = r.d == null ? '' : (r.d >= 0 ? 'up' : 'down');
    var chgTxt = r.d == null ? '—' : (r.d >= 0 ? '+' : '') + r.d.toFixed(2) + '%';
    var open = !!C.open[r.s];
    var q = encodeURIComponent(r.s);
    return '<article class="card' + (open ? ' open' : '') + '" data-sym="' + esc(r.s) + '">' +
      '<div class="card-head" data-act="toggle">' +
        '<div class="avatar">' + esc(r.s.slice(0, 2)) + '</div>' +
        '<div class="head-main">' +
          '<div class="name">' + esc(r.n) + '<span class="sym">' + esc(r.s) + '</span></div>' +
          '<div class="meta"><span>' + esc(r.c) + '</span><i class="dot"></i><span>' + money(r.m) + '</span>' +
            '<i class="dot"></i><span class="' + chgCls + '">' + chgTxt + '</span></div>' +
        '</div>' +
        '<div class="score' + (r.score >= 5 ? ' high' : '') + '"><b>' + r.score + '</b><span>/7</span></div>' +
      '</div>' +
      '<div class="badges">' + RULES.map(function (rule) { return badge.call(r, rule); }).join('') + '</div>' +
      '<div class="detail">' +
        '<div class="metrics">' +
          '<div><small>24h 成交额</small><b>' + money(r.v) + '</b></div>' +
          '<div><small>换手率</small><b>' + (r.to == null ? '—' : pct(r.to, 2)) + '</b></div>' +
          '<div><small>流通比例</small><b>' + (r.ci == null ? '未覆盖' : pct(r.ci * 100, 1)) + '</b></div>' +
          '<div><small>30 日费用</small><b>' + money(r.f30) + '</b></div>' +
          '<div><small>年化费用收益率</small><b>' + pct(r.y) + '</b></div>' +
          '<div><small>TVL</small><b>' + money(r.t) + '</b></div>' +
        '</div>' +
        '<div class="rules">' + RULES.map(function (rule) { return ruleLine(rule, r); }).join('') + '</div>' +
        '<div class="manual">' +
          '<label class="check-row"><input type="checkbox" data-act="check"' + (C.manual[r.s] && C.manual[r.s].chip ? ' checked' : '') + '>' +
          '<span>已人工核验：筹码分散、有可查催化剂</span></label>' +
        '</div>' +
        '<div class="links">' +
          '<a class="link" target="_blank" rel="noopener" href="https://www.coingecko.com/en/search?query=' + q + '">' + icon('i-external', 'icon-16') + '查解锁与 FDV</a>' +
          '<a class="link" target="_blank" rel="noopener" href="https://cryptorank.io/search?q=' + q + '">' + icon('i-external', 'icon-16') + '查融资日历</a>' +
          '<a class="link" target="_blank" rel="noopener" href="https://v2.bubblemaps.io/">' + icon('i-external', 'icon-16') + '查筹码簇</a>' +
        '</div>' +
      '</div>' +
    '</article>';
  }

  function renderCrypto() {
    var rows = visibleRows();
    $('list').innerHTML = rows.map(cryptoCard).join('');
    $('empty').hidden = rows.length > 0;
    if (!rows.length && C.rows.length) {
      $('empty').querySelector('b').textContent = '当前档位下没有标的';
      $('empty').querySelector('p').textContent = '换一个筛选档位，或者点右下角刷新。';
    }
    renderFilters();

    var strong = C.rows.filter(function (r) { return r.score >= 5; }).length;
    var verify = C.rows.filter(function (r) { return r.naAuto > 0; }).length;
    $('ov-candidates').textContent = C.rows.length || '—';
    $('ov-strong').textContent = strong || '0';
    $('ov-verify').textContent = verify || '0';
    $('ov-date').textContent = C.date || '—';
    if (VIEW === 'crypto') {
      $('subtitle').textContent = (C.source === 'live' ? '实时数据' : C.source === 'cache' ? '今日缓存' : '内置快照') +
        ' · 7 项条件 · ' + C.rows.length + ' 个候选';
    }
  }

  function bootCrypto(force) {
    if (C.booted && !force) return;
    C.booted = true;
    var cached = loadJSON('radar.cache.v1', null);
    if (!force && cached && cached.date === ymd(nowCN()) && cached.rows && cached.rows.length) {
      C.rows = cached.rows;
      C.source = 'cache';
      C.date = cached.date;
      rejudge();
      renderCrypto();
      return;
    }
    useSnapshot();
    renderCrypto();
    loadLive().then(function (n) {
      rejudge(); renderCrypto(); toast('已更新：' + n + ' 个候选');
    }).catch(function (err) {
      renderCrypto();
      toast('实时接口不可用，当前显示内置快照', 3600);
      console.warn(err);
    });
  }

  /* crypto 事件 */
  $('filters').addEventListener('click', function (e) {
    var b = e.target.closest('[data-filter]');
    if (!b) return;
    C.filter = b.dataset.filter;
    renderCrypto();
  });
  $('cats').addEventListener('click', function (e) {
    var b = e.target.closest('[data-cat]');
    if (!b) return;
    C.cat = b.dataset.cat;
    renderCrypto();
  });
  $('list').addEventListener('click', function (e) {
    var cardEl = e.target.closest('.card');
    if (!cardEl) return;
    var sym = cardEl.dataset.sym;
    if (e.target.closest('[data-act="check"]')) {
      var box = e.target.closest('input');
      C.manual[sym] = { chip: box.checked };
      saveJSON('radar.manual.v1', C.manual);
      rejudge(); renderCrypto();
      toast(box.checked ? sym + ' 已标记为人工核验通过' : sym + ' 已取消核验标记');
      return;
    }
    if (e.target.closest('a')) return;
    if (e.target.closest('[data-act="toggle"]') || !e.target.closest('.detail')) {
      C.open[sym] = !C.open[sym];
      cardEl.classList.toggle('open', !!C.open[sym]);
    }
  });
  $('btn-sort').addEventListener('click', function () {
    var keys = Object.keys(SORTS);
    var i = keys.indexOf(C.sort);
    C.sort = keys[(i + 1) % keys.length];
    renderCrypto();
    toast('排序：' + SORTS[C.sort].label);
  });

  /* ============================================================
     2.5 · 风险管理计算（海龟仓位公式）
     ============================================================ */

  var RCK = 'sr.rc.v1';
  var RC_MULTS = [1, 1.5, 2, 2.5, 3];
  var RC_LEVS = [1, 3, 5, 10, 20];
  var RC_FEE = 0.0005;          // taker 单边 0.05%，往返 ×2
  var RC = loadJSON(RCK, { dir: 'long', mult: 2, lev: 5, risk: '10', price: '', atr: '', eq: '' });
  if (!RC.dir) RC.dir = 'long';

  function rcNum(v) {
    var s = String(v == null ? '' : v).replace(/[,\s_]/g, '');
    if (!s) return null;
    var n = parseFloat(s);
    return (isFinite(n) && n > 0) ? n : null;
  }
  /* 千分位；d 为小数位 */
  function grp(n, d) {
    if (n == null || !isFinite(n)) return '—';
    var s = n.toFixed(d == null ? 2 : d), p = s.split('.');
    p[0] = p[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return p.join('.');
  }
  /* 价格：按量级决定小数位，避免 0.0000123 被抹成 0.00 */
  function px2(n) {
    if (n == null || !isFinite(n)) return '—';
    var a = Math.abs(n);
    var d = a >= 1 ? 2 : a >= 0.01 ? 4 : a >= 0.0001 ? 6 : 8;
    return n.toFixed(d);
  }

  /* 海龟的 N：ATR(20)，TR = max(H-L, |H-Cprev|, |L-Cprev|)，Wilder 平滑 */
  function atrOf(bars, n) {
    n = n || 20;
    if (!bars || bars.length < n + 1) return null;
    var trs = [], i, b, pc, h, l, tr;
    for (i = 1; i < bars.length; i++) {
      b = bars[i]; pc = bars[i - 1].c;
      h = isFinite(b.h) ? b.h : b.c;
      l = isFinite(b.l) ? b.l : b.c;
      tr = Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc));
      if (isFinite(tr)) trs.push(tr);
    }
    if (trs.length < n) return null;
    var a = 0;
    for (i = 0; i < n; i++) a += trs[i];
    a /= n;
    for (i = n; i < trs.length; i++) a = (a * (n - 1) + trs[i]) / n;
    return a > 0 ? a : null;
  }

  function rcCalc() {
    var p = rcNum(RC.price), n = rcNum(RC.atr), risk = rcNum(RC.risk);
    if (p == null || n == null || risk == null) return { empty: true };
    var mult = +RC.mult || 2, lev = +RC.lev || 1;
    var dist = mult * n;
    var pctDist = dist / p;
    if (pctDist >= 1) return { err: '倍数 × ATR 已超过价格本身，检查输入' };

    var long = RC.dir !== 'short';
    var qty = risk / dist;                 // 数量 = 风险 ÷ 止损距离
    var notional = qty * p;                // 名义 = 数量 × 价格
    var stop = long ? p - dist : p + dist;

    var units = [], i;
    for (i = 0; i < 4; i++) units.push(long ? p + i * 0.5 * n : p - i * 0.5 * n);
    var stopAll = long ? units[3] - dist : units[3] + dist;
    var riskAll = 0;
    for (i = 0; i < 4; i++) riskAll += Math.abs(units[i] - stopAll) * qty;

    return {
      p: p, n: n, risk: risk, mult: mult, lev: lev, dist: dist, pctDist: pctDist,
      qty: qty, notional: notional, stop: stop, fee: notional * RC_FEE * 2,
      long: long, units: units, stopAll: stopAll, riskAll: riskAll,
      equity: rcNum(RC.eq)
    };
  }

  function rcChips() {
    $('rc-mult').innerHTML = RC_MULTS.map(function (m) {
      return '<button class="mini" data-mult="' + m + '" aria-pressed="false">' +
        (m % 1 ? m.toFixed(1) : m) + 'N</button>';
    }).join('');
    $('rc-lev').innerHTML = RC_LEVS.map(function (l) {
      return '<button class="mini" data-lev="' + l + '" aria-pressed="false">' + l + '×</button>';
    }).join('');
  }

  /* 从雷达标的带入：正股 K 线的 ATR 是本币，按实时汇率折成 USDC，
     价格优先用合约价（止损就是要挂在合约图上） */
  function rcPrefill(it) {
    var a = atrOf(it.bars, 20);
    if (a == null) return null;
    var local = (it.klineSrc || '').indexOf('合约') < 0;
    var rate = 1, price = null;
    if (local) {
      var q = it.quote;
      if (!q || !q.price) return null;
      if (it.def.cur !== 'USD') {
        var u = toUsd(q.price, it.def.cur);
        if (!u) return null;
        rate = u / q.price;
      }
      price = it.perp ? it.perp.p : toUsd(q.price, it.def.cur);
    } else {
      price = it.perp ? it.perp.p : null;
    }
    if (!price || !(price > 0)) return null;
    return { price: price, atr: a * rate, from: local ? '正股 ATR 已折 USDC' : '合约 ATR' };
  }

  function rcSrcOptions() {
    var sel = $('rc-src');
    if (!sel) return;
    var keep = sel.value, opts = ['<option value="">手动输入</option>'], used = false;
    S.items.forEach(function (it) {
      var pf = (it.bars && it.bars.length) ? rcPrefill(it) : null;
      if (!pf) return;
      if (it.def.id === keep) used = true;
      opts.push('<option value="' + it.def.id + '">' + esc(it.def.name) +
        ' · ATR ' + px2(pf.atr) + '</option>');
    });
    sel.innerHTML = opts.join('');
    sel.value = used ? keep : '';
  }

  function fillRC() {
    var map = { 'rc-price': RC.price, 'rc-atr': RC.atr, 'rc-risk': RC.risk, 'rc-eq': RC.eq };
    Object.keys(map).forEach(function (k) {
      var el = $(k);
      if (el && el.value !== String(map[k] == null ? '' : map[k])) {
        el.value = String(map[k] == null ? '' : map[k]);
      }
    });
  }

  function paintRC() {
    var long = RC.dir !== 'short';
    Array.prototype.forEach.call(document.querySelectorAll('.dirbtn'), function (b) {
      b.setAttribute('aria-pressed', b.dataset.dir === RC.dir ? 'true' : 'false');
    });
    Array.prototype.forEach.call($('rc-mult').children, function (b) {
      b.setAttribute('aria-pressed', +b.dataset.mult === +RC.mult ? 'true' : 'false');
    });
    Array.prototype.forEach.call($('rc-lev').children, function (b) {
      b.setAttribute('aria-pressed', +b.dataset.lev === +RC.lev ? 'true' : 'false');
    });

    var p = rcNum(RC.price), n = rcNum(RC.atr), risk = rcNum(RC.risk), eq = rcNum(RC.eq);
    var mult = +RC.mult || 2;

    /* 输入框下方的小字 */
    var fhP = $('rc-fh-price'), fhA = $('rc-fh-atr'), fhR = $('rc-fh-risk'), fhE = $('rc-fh-eq');
    fhP.className = 'fh';
    fhP.textContent = (p && n) ? '1 个 N = ' + (n / p * 100).toFixed(2) + '% 的波动' : 'USDC 计价';
    fhA.className = 'fh';
    fhA.textContent = (p && n)
      ? '止损 ' + mult + 'N = ' + px2(mult * n) + '（' + (mult * n / p * 100).toFixed(2) + '%）'
      : 'ATR ÷ 价格 = 波动幅度';
    fhR.className = 'fh' + (risk && eq && risk / eq > 0.03 ? ' warn' : '');
    fhR.textContent = (risk && eq)
      ? '占权益 ' + (risk / eq * 100).toFixed(2) + '%' + (risk / eq > 0.03 ? '，偏重' : '')
      : '止损打掉就亏这么多';
    fhE.className = 'fh';
    fhE.textContent = eq ? '1% = ' + grp(eq * 0.01, 2) + ' USDC' : '填了会算 1% 权益';

    var c = rcCalc();
    var lad = $('rc-ladder'), pyr = $('rc-pyr');

    if (c.empty || c.err) {
      $('rc-notional').textContent = '—';
      $('rc-qty').textContent = c.err || '输入价格与 ATR 后自动计算';
      $('rc-stop').textContent = '—';
      $('rc-stoppct').textContent = c.err ? '无法计算' : (long ? '做多：在价格下方' : '做空：在价格上方');
      $('rc-dist').textContent = '—';
      $('rc-distn').textContent = '—';
      $('rc-margin').textContent = '—';
      $('rc-levtxt').textContent = RC.lev + '× 杠杆';
      $('rc-fee').textContent = '—';
      lad.innerHTML = '<div class="lrow ph">' + (c.err ? esc(c.err) : '填好上面四项，这里会画出开仓价、止损价与 4 个加仓价') + '</div>';
      pyr.hidden = true;
      return;
    }

    $('rc-notional').textContent = grp(c.notional, c.notional >= 1000 ? 0 : 2);
    $('rc-qty').textContent = '数量 ' + grp(c.qty, c.qty >= 100 ? 2 : 4) + ' · 单价 ' + px2(c.p) +
      ' · 1R = ' + grp(c.risk, 2) + ' USDC' + (c.long ? ' · 做多' : ' · 做空');

    $('rc-stop').textContent = px2(c.stop);
    $('rc-stoppct').textContent = (c.long ? '−' : '+') + (c.pctDist * 100).toFixed(2) + '% · 距开仓 ' + px2(c.dist);
    $('rc-dist').textContent = px2(c.dist);
    $('rc-distn').textContent = '= ' + c.mult + ' × ATR';
    $('rc-margin').textContent = grp(c.notional / c.lev, 2);
    $('rc-levtxt').textContent = '名义 ÷ ' + c.lev + '×';
    $('rc-fee').textContent = grp(c.fee, 2);

    /* 价格梯：一律按价格从高到低排，方向不同止损自然跑到另一头 */
    var rows = [];
    rows.push({ k: 'stop', t: '止损', p: c.stop, d: (c.long ? '−' : '+') + (c.pctDist * 100).toFixed(2) + '% · ' + c.mult + 'N' });
    rows.push({ k: 'entry', t: '开仓', p: c.p, d: '当前价' });
    for (var i = 1; i < 4; i++) {
      rows.push({
        k: 'add', t: 'U' + (i + 1), p: c.units[i],
        d: (c.long ? '+' : '−') + (i * 0.5) + 'N · ' + (i * 0.5 * c.n / c.p * 100).toFixed(2) + '%'
      });
    }
    rows.sort(function (x, y) { return y.p - x.p; });

    lad.innerHTML = rows.map(function (r) {
      var ic = r.k === 'stop' ? 'i-shield' : r.k === 'entry' ? 'i-target' : 'i-arrow-up';
      return '<div class="lrow ' + r.k + '">' +
        '<span class="lk">' + icon(ic) + r.t + '</span>' +
        '<span class="lp">' + px2(r.p) + '</span>' +
        '<span class="ld">' + r.d + '</span>' +
        '</div>';
    }).join('');

    pyr.hidden = false;
    pyr.innerHTML =
      '<div class="pyr-head"><b>金字塔加仓</b><span>每 0.5N 加 1 单位 · 最多 4 单位</span></div>' +
      '<div class="pyr-grid">' + c.units.map(function (u, idx) {
        return '<div><small>U' + (idx + 1) + '</small><b>' + px2(u) + '</b></div>';
      }).join('') + '</div>' +
      '<p>加到 U4 后，整体止损跟到 <b>' + px2(c.stopAll) + '</b>（最后一笔 ' +
      (c.long ? '−' : '+') + c.mult + 'N），满仓被扫约亏 <b>' + grp(c.riskAll, 2) + ' USDC</b>，' +
      '是单笔预算的 <b>' + (c.riskAll / c.risk).toFixed(1) + ' 倍</b>。加仓放大的是仓位与总风险，不是胜率。</p>';
  }

  function bindRC() {
    [['rc-price', 'price'], ['rc-atr', 'atr'], ['rc-risk', 'risk'], ['rc-eq', 'eq']].forEach(function (pair) {
      $(pair[0]).addEventListener('input', function () {
        RC[pair[1]] = this.value;
        saveJSON(RCK, RC);
        paintRC();
      });
    });

    $('view-risk').addEventListener('click', function (e) {
      var d = e.target.closest('.dirbtn');
      if (d) { RC.dir = d.dataset.dir; saveJSON(RCK, RC); paintRC(); return; }
      var m = e.target.closest('[data-mult]');
      if (m) { RC.mult = +m.dataset.mult; saveJSON(RCK, RC); paintRC(); return; }
      var l = e.target.closest('[data-lev]');
      if (l) { RC.lev = +l.dataset.lev; saveJSON(RCK, RC); paintRC(); }
    });

    $('rc-src').addEventListener('change', function () {
      var id = this.value;
      if (!id) return;
      var it = null;
      S.items.forEach(function (x) { if (x.def.id === id) it = x; });
      var pf = it ? rcPrefill(it) : null;
      if (!pf) {
        toast('这只标的还没有可用的 K 线，先刷新一次');
        this.value = '';
        return;
      }
      RC.price = px2(pf.price);
      RC.atr = px2(pf.atr);
      saveJSON(RCK, RC);
      fillRC();
      paintRC();
      toast(it.def.name + '：价格 ' + RC.price + '、ATR ' + RC.atr + '（' + pf.from + '）');
    });
  }

  /* ============================================================
     3 · 外壳：视图切换 / 主题 / 菜单 / 初始化
     ============================================================ */

  function switchView(v) {
    VIEW = v;
    $('view-stocks').hidden = v !== 'stocks';
    $('view-crypto').hidden = v !== 'crypto';
    $('view-risk').hidden = v !== 'risk';
    $('fab').hidden = (v === 'risk');
    Array.prototype.forEach.call(document.querySelectorAll('.seg'), function (b) {
      b.setAttribute('aria-selected', b.dataset.view === v ? 'true' : 'false');
    });
    if (v === 'crypto') {
      bootCrypto(false);
      $('subtitle').textContent = (C.source === 'live' ? '实时数据' : C.source === 'cache' ? '今日缓存' : '内置快照') +
        ' · 7 项条件 · ' + C.rows.length + ' 个候选';
    } else if (v === 'risk') {
      rcSrcOptions();
      fillRC();
      paintRC();
      $('subtitle').textContent = '海龟仓位 · ' + RC.mult + 'N 止损 · ' + RC.lev + '× 杠杆口径';
    } else {
      renderStocks();
    }
    if (history.replaceState) history.replaceState(null, '', '#' + v);
    window.scrollTo(0, 0);
  }

  $('segbar').addEventListener('click', function (e) {
    var b = e.target.closest('.seg');
    if (!b) return;
    switchView(b.dataset.view);
  });

  $('fab').addEventListener('click', function () {
    if (VIEW === 'crypto') {
      loadLive().then(function (n) { rejudge(); renderCrypto(); toast('已更新：' + n + ' 个候选'); })
        .catch(function () { useSnapshot('实时接口不可用，已切换到内置快照'); renderCrypto(); });
    } else {
      refreshAll(true).then(function () { toast('已刷新行情与 K 线'); });
    }
  });

  $('btn-bell').addEventListener('click', function () {
    var br = native();
    if (!br) {
      toast('系统通知只在 App 内可用，网页预览没有');
      return;
    }
    if (NOTI.on) {
      NOTI.on = false;
      saveJSON(NKEY, false);
      try { br.setWatch(false); } catch (e) {}
      paintBell();
      toast('已关闭 RSI 通知');
      return;
    }
    NOTI.on = true;
    saveJSON(NKEY, true);
    paintBell();
    try { br.requestPermission(); } catch (e) {}
    setTimeout(function () {
      try {
        var st = JSON.parse(br.status());
        applyNativeState(st);
        toast(st.perm ? '已开启：RSI 上穿 70 会响铃，锁屏可见' : '还差通知权限，请在系统弹窗里点允许');
      } catch (e) {
        toast('已开启 RSI 通知');
      }
    }, 1200);
  });

  $('btn-theme').addEventListener('click', function () {
    var cur = document.documentElement.getAttribute('data-theme');
    var next = cur === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    saveJSON('radar.theme.v1', next);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', next === 'dark' ? '#141218' : '#FEF7FF');
  });

  window.addEventListener('scroll', function () {
    $('appbar').classList.toggle('scrolled', window.scrollY > 4);
  }, { passive: true });

  /* ---- sheet ---- */
  function openSheet(html) {
    var sheet = $('sheet'), scrim = $('scrim');
    sheet.innerHTML = '<div class="sheet-handle"></div>' + html;
    sheet.hidden = false;
    scrim.hidden = false;
    document.body.style.overflow = 'hidden';
  }
  function closeSheet() {
    $('sheet').hidden = true;
    $('scrim').hidden = true;
    document.body.style.overflow = '';
  }
  $('scrim').addEventListener('click', closeSheet);

  var METHODS_HTML =
    '<h2>三个视图分别在做什么</h2>' +
    '<p><b>A 股 · 港股</b>：只保留币安已上 TradFi 永续、且正股在 A 股/港股上市的标的，再用国内估值数据（东财 PE-TTM / PB）过一道「估值高」的门槛，然后盯 30 分钟 RSI(14)：RSI ≥ 70 就是进场条件满足，配合「交易时段内」「当日未触发止损」两条硬约束。卡片同时给出正股价、币安永续价与两者价差。RSI 上穿 70 会推系统通知。</p>' +
    '<p><b>加密</b>：用 7 项条件筛小市值协议——市值区间、真实费用、费用估值、流动性、费用趋势、供应结构、人工核验的筹码与催化。</p>' +
    '<p><b>风险管理</b>：海龟交易法的仓位计算器。输入价格与 ATR(N)，选做多/做空，算出该开多少名义仓位、止损挂在哪里、占用多少保证金，并画出 4 个金字塔加仓价位。不判断方向，只做算术。</p>' +

    '<h3>仓位公式（海龟口径）</h3>' +
    '<ul>' +
    '<li><code>N = ATR(20)</code>：20 根 K 线的平均真实波幅，衡量「平时能走多远」。</li>' +
    '<li><code>数量 = 单笔风险 ÷ (倍数 × N)</code>，倍数默认 2N，与海龟原始规则一致。</li>' +
    '<li><code>名义仓位 = 数量 × 价格</code>，<code>保证金 = 名义 ÷ 杠杆</code>。风险固定时，N 越大仓位越小。</li>' +
    '<li>止损：做多放 <code>价格 − 倍数 × N</code>（下方），做空放 <code>价格 + 倍数 × N</code>（上方）。</li>' +
    '<li>加仓：每 0.5N 加 1 个单位、最多 4 个；止损跟着最后一笔走 2N，满仓被扫总亏损约 2.5 个 1R。</li>' +
    '<li>「从标的带入」会用该标的 30 分钟 K 线现算 ATR(20)；正股 ATR 是本币，已按实时汇率折成 USDC，价格取合约价。</li>' +
    '</ul>' +

    '<h3>数据多久更新一次</h3>' +
    '<ul>' +
    '<li><b>盘中</b>：正股报价与合约价每 <b>15 秒</b>拉一次，30 分钟 K 线（决定 RSI）每 <b>60 秒</b>重算一次，页面顶部有「自动更新 · N 秒前」的状态条。</li>' +
    '<li><b>盘后</b>：报价降到 60 秒、K 线降到 5 分钟——此时不出信号，只更新价差。</li>' +
    '<li>切到「加密」或「风险管理」视图也照样在后台拉数，通知不会被视图挡住。</li>' +
    '<li>切回前台会立刻补拉一次；真正的后台保活靠原生前台服务每 60 秒唤醒页面。</li>' +
    '<li>右下角刷新按钮只是「立刻来一次」，平时不需要点。</li>' +
    '</ul>' +

    '<h3>标的池与门槛</h3>' +
    '<ul>' +
    '<li>「币安有没有这只」不看本地名单，而是拉到币安全量合约簿（<code>fapi/v1/ticker/24hr</code>，一次返回 239 个 TradFi 合约）后逐个匹配；取不到价的直接不显示。</li>' +
    '<li>币安连不上时自动退到 Gate 合约镜像（<code>ZHIPU_USDT</code> 这类代码），镜像来源会在标题栏标出。</li>' +
    '<li>估值门槛三档：标准 = <code>PE(TTM)≥50 或 PB≥8</code>；严格 = <code>PE≥80 或 PB≥15</code>；宽松 = <code>PE≥30 或 PB≥5</code>。</li>' +
    '<li>亏损公司（PE 为负）没有 PE 可比，改用 PB：标准档 <code>PB≥5</code>、严格档 <code>PB≥8</code> 记为「高估值」。</li>' +
    '<li>PE/PB 来自东方财富（f115 为 PE-TTM、f23 为 PB），与券商软件口径一致，但更新节奏是交易所行情驱动，可能滞后一档。</li>' +
    '</ul>' +

    '<h3>RSI 与条件口径</h3>' +
    '<ul>' +
    '<li>RSI(14) 用 Wilder 平滑，输入是 30 分钟 K 线收盘价，与回测脚本一致。</li>' +
    '<li>「触发进场」= RSI ≥ 70 且处于交易时段且今日未标记止损。</li>' +
    '<li>收盘后即使 RSI 仍在 70 上方，也只提示不新开——策略本身是当日收盘平仓。</li>' +
    '<li>A 股 9:30–11:30 / 13:00–15:00，港股 9:30–12:00 / 13:00–16:00，按东八区计算。</li>' +
    '<li>A 股 K 线取新浪，港股取东财；正股 K 线失败时退回该标的的合约 30 分钟 K 线，卡片会标「币安合约 / Gate 合约」，此时 RSI 含夜盘，与正股口径不完全一致。</li>' +
    '</ul>' +

    '<h3>通知怎么响</h3>' +
    '<ul>' +
    '<li>判定在前端做，推送交给系统：命中时调用 <code>SRNative.notifySignal()</code>，走 Android 的通知通道 <code>sr_alert_v2</code>（IMPORTANCE_HIGH）。</li>' +
    '<li>标题固定是「<b>标的名 RSI 数值 · 触发做空</b>」，正文是正股价、合约价、价差；锁屏上按 PUBLIC 可见度显示完整内容。</li>' +
    '<li>声音用<b>系统默认通知音</b>（<code>Settings.System.DEFAULT_NOTIFICATION_URI</code>），你在系统设置里换铃声它跟着换；同时震动 + 横幅。</li>' +
    '<li>触发口径：只用「今天第一次达到」和「从 70 下方重新上穿」两种，同一根 30 分钟 K 线最多一条，不会因为每 30 秒刷新就反复响。</li>' +
    '<li>后台靠前台服务保活，每 60 秒主动敲一次页面做核对；常驻通知里会写最后一次核对时间。省电模式或厂商杀后台仍可能延迟。</li>' +
    '<li>Android 13 及以上需要通知权限；如果误点了拒绝，点铃铛或菜单里的「通知设置」去系统里打开。</li>' +
    '</ul>' +

    '<h3>价差怎么读</h3>' +
    '<ul>' +
    '<li>正股价按实时汇率折成美元（<code>USDCNY</code>、<code>HKDCNY</code> 取自新浪），再和合约价比较。</li>' +
    '<li>正数 = 合约溢价，负数 = 折价。收市后合约继续交易，价差会明显放大，别当成方向信号。</li>' +
    '<li>币安 TradFi 永续是现金结算的合成合约：没有股权、没有分红、不能换成真股票，还叠加资金费率与插针风险。</li>' +
    '</ul>' +
    '<div class="warn"><b>风险提示</b><br>虚拟货币相关业务活动在中国境内属于非法金融活动，参与交易炒作不受法律保护。本工具仅整理公开行情与估值数据，不构成投资建议。</div>';

  function openMenu() {
    openSheet(
      '<h2>操作</h2>' +
      '<button class="menu-item" data-menu="risk">' + icon('i-calc') + '风险管理计算（仓位与止损）</button>' +
      '<button class="menu-item" data-menu="refresh">' + icon('i-refresh') + '立即刷新当前视图</button>' +
      '<button class="menu-item" data-menu="test">' + icon('i-bell') + '发一条测试通知</button>' +
      '<button class="menu-item" data-menu="notisettings">' + icon('i-alert') + '通知设置（系统）</button>' +
      '<button class="menu-item" data-menu="export">' + icon('i-table') + '导出加密候选清单（CSV）</button>' +
      '<button class="menu-item" data-menu="methods">' + icon('i-info') + '策略口径与数据说明</button>' +
      '<button class="menu-item" data-menu="close">' + icon('i-close') + '关闭</button>'
    );
  }

  $('sheet').addEventListener('click', function (e) {
    var b = e.target.closest('[data-menu]');
    if (!b) return;
    var act = b.dataset.menu;
    if (act === 'close') return closeSheet();
    if (act === 'methods') return openSheet(METHODS_HTML);
    if (act === 'risk') { closeSheet(); switchView('risk'); return; }
    if (act === 'export') { exportCSV(); return closeSheet(); }
    if (act === 'test') {
      closeSheet();
      var nb = native();
      if (!nb) return toast('网页预览没有系统通知，装 App 才能收到');
      try { nb.test(); } catch (e) { toast('测试通知发送失败'); }
      return;
    }
    if (act === 'notisettings') {
      closeSheet();
      var ns = native();
      if (!ns) return toast('网页预览没有系统通知设置');
      try { ns.openSettings(); } catch (e) {}
      return;
    }
    if (act === 'refresh') {
      closeSheet();
      if (VIEW === 'crypto') {
        loadLive().then(function (n) { rejudge(); renderCrypto(); toast('已更新：' + n + ' 个候选'); })
          .catch(function () { useSnapshot('实时接口不可用，已切换到内置快照'); renderCrypto(); });
      } else {
        refreshAll(true, VIEW !== 'stocks');
      }
    }
  });
  $('btn-menu').addEventListener('click', openMenu);

  function exportCSV() {
    var head = ['代码', '名称', '板块', '分数', '市值USD', '30日费用USD', '年化费用收益率%', '24h成交额USD', '换手率%', '流通比例%', '判定明细'];
    var lines = [head.join(',')];
    visibleRows().forEach(function (r) {
      var detail = RULES.map(function (rule) {
        var v = r.marks[rule.k];
        return rule.label + (v === 1 ? ':通过' : v === null ? ':待核验' : ':未通过');
      }).join(' | ');
      lines.push([
        r.s, '"' + String(r.n).replace(/"/g, '""') + '"', r.c, r.score, r.m, r.f30,
        r.y.toFixed(2), r.v, r.to == null ? '' : r.to.toFixed(2), r.ci == null ? '' : (r.ci * 100).toFixed(1),
        '"' + detail + '"'
      ].join(','));
    });
    var blob = new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'signal-radar-' + ymd(nowCN()) + '.csv';
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
    toast('已导出 ' + (lines.length - 1) + ' 条');
  }

  /* ---- init ---- */
  var savedTheme = loadJSON('radar.theme.v1', null);
  if (savedTheme === 'dark' || (!savedTheme && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches)) {
    document.documentElement.setAttribute('data-theme', 'dark');
    var m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute('content', '#141218');
  }

  S.items = UNIVERSE.map(function (a) {
    return {
      def: a, quote: null, bars: [], rsi: null, rsiAll: [], perp: null,
      session: session(a.mkt)
    };
  });

  /* 把原生能力暴露给 Java 侧回调 */
  window.SR_NATIVE_STATE = applyNativeState;
  window.SR_TOAST = toast;

  paintBell();
  if (native()) {
    try { applyNativeState(JSON.parse(native().status())); } catch (e) {}
    // 首次启动问一次通知权限（Android 13+ 必须显式申请），只问一次
    if (NOTI.on && !NOTI.perm && !loadJSON('sr.noti.asked.v1', false)) {
      saveJSON('sr.noti.asked.v1', true);
      try { native().requestPermission(); } catch (e) {}
    }
  }

  rcChips();
  bindRC();
  fillRC();
  paintRC();

  renderValChips();
  renderStocks();
  refreshAll(true);

  var h = (location.hash || '').replace('#', '');
  if (h === 'crypto' || h === 'risk') switchView(h);

  /* 自动轮询：不再跟视图绑定（切到「加密」「风险管理」也照常拉数，
     否则 RSI 判定与通知会一起停摆）。页面在后台时前端定时器会被系统降频，
     交给原生前台服务每 60 秒敲一次 SR_TICK。 */
  var lastTick = 0;

  function tick(force) {
    if (S.loading) return;
    var gap = anyOpen() ? GAP_Q_OPEN : GAP_Q_IDLE;
    if (!force && Date.now() - lastTick < gap) return;
    lastTick = Date.now();
    refreshAll(false, true);
  }

  setInterval(function () {
    if (document.hidden) return;      // 后台不空转，原生服务负责
    tick(false);
  }, 5000);

  /* 回到前台立刻补一次，不用等下一个 5 秒；顺便把 S.session 重新算一遍 */
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) return;
    tick(true);
  });
  window.addEventListener('pageshow', function () { tick(true); });

  /* 前台服务每 60 秒敲一次：拉行情 + 合约 + K 线，再走一次通知判定 */
  window.SR_TICK = function (from) {
    if (S.loading) return 'busy';
    lastTick = Date.now();
    refreshAll(false, true);
    return 'ok';
  };

  /* ---------- 自动更新状态条（每秒刷新“几秒前”） ---------- */

  function paintLive() {
    var dot = $('s-live-dot'), txt = $('s-live-text');
    if (!dot || !txt) return;
    var open = anyOpen();
    var qGap = open ? GAP_Q_OPEN : GAP_Q_IDLE;
    dot.className = 'livedot';

    if (S.loading) {
      dot.className = 'livedot busy';
      txt.textContent = '正在拉取行情' + (S.klineAt && Date.now() - S.klineAt < 90000 ? '与 RSI…' : '与 30 分钟 K 线…');
      return;
    }
    if (!S.updated) {
      dot.className = 'livedot stale';
      txt.textContent = '等待首次同步（网络较慢时会退到内置快照）';
      return;
    }

    var sec = Math.max(0, Math.round((Date.now() - S.updated) / 1000));
    var age = sec < 5 ? '刚刚' : (sec < 90 ? sec + ' 秒前' : Math.round(sec / 60) + ' 分钟前');
    var cadence = open ? '盘中 15 秒 / K 线 60 秒' : '盘后 60 秒轮询';
    var stale = sec * 1000 > qGap * 4;

    dot.className = 'livedot' + (stale ? ' stale' : '');
    txt.textContent = (stale ? '自动更新可能被系统挂起 · 最后 ' : '自动更新 · ')
      + age + '拉取 · ' + cadence
      + (S.lastErr && stale ? ' · ' + S.lastErr : '');
  }
  setInterval(paintLive, 1000);
  paintLive();

  if (!window.RADAR_SNAPSHOT) toast('缺少内置数据文件 data.js');
})();
