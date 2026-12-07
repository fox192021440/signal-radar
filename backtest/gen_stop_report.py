# -*- coding: utf-8 -*-
"""止损版报告：30分钟RSI超买做空 + 单笔止损10U（当日停手）+ 收盘平仓"""
import json, os

HERE = os.path.dirname(os.path.abspath(__file__))
D = json.load(open(os.path.join(HERE, "result_stop.json"), encoding="utf-8"))

COLORS = {"宇树科技": "#6750A4", "智谱": "#00796B", "中际旭创": "#B45309"}
CODES = {"宇树科技": "688836.SH", "智谱": "02513.HK", "中际旭创": "300308.SZ"}


def cls(v):
    return "up" if v > 0 else ("down" if v < 0 else "flat")


def f2(v):
    return "%+.2f" % v


def daily_series(v):
    seen = {}
    for e in v["equity"]:
        seen[e["t"][:10]] = e["eq"]
    return [(d, seen[d]) for d in sorted(seen)]


def chart(series, color, w=700, h=190, pad=(50, 14, 14, 24)):
    L, Rr, T, B = pad
    iw, ih = w - L - Rr, h - T - B
    vals = [v for _, v in series] + [0.0]
    lo, hi = min(vals), max(vals)
    if hi - lo < 1e-9:
        hi = lo + 1.0
    span = hi - lo
    lo -= span * 0.10
    hi += span * 0.10
    n = len(series)

    def X(i):
        return L + (iw * i / (n - 1) if n > 1 else iw / 2)

    def Y(v):
        return T + ih * (1 - (v - lo) / (hi - lo))

    out = ['<svg viewBox="0 0 %d %d" class="ch" role="img">' % (w, h)]
    for k in range(5):
        val = lo + (hi - lo) * k / 4
        y = Y(val)
        out.append('<line x1="%d" y1="%.1f" x2="%d" y2="%.1f" class="grid"/>' % (L, y, w - Rr, y))
        out.append('<text x="%d" y="%.1f" class="ax" text-anchor="end">%+.0f</text>' % (L - 8, y + 3.5, val))
    if lo < 0 < hi:
        out.append('<line x1="%d" y1="%.1f" x2="%d" y2="%.1f" class="zero"/>' % (L, Y(0), w - Rr, Y(0)))
    area = ["M %.1f %.1f" % (X(0), Y(series[0][1]))]
    for i in range(1, n):
        area.append("L %.1f %.1f" % (X(i), Y(series[i][1])))
    area.append("L %.1f %.1f" % (X(n - 1), Y(0)))
    area.append("L %.1f %.1f Z" % (X(0), Y(0)))
    out.append('<path d="%s" fill="%s" opacity="0.10"/>' % (" ".join(area), color))
    line = " ".join(("M" if i == 0 else "L") + " %.1f %.1f" % (X(i), Y(v)) for i, (_, v) in enumerate(series))
    out.append('<path d="%s" fill="none" stroke="%s" stroke-width="2" stroke-linejoin="round" '
               'stroke-linecap="round"/>' % (line, color))
    out.append('<circle cx="%.1f" cy="%.1f" r="3.2" fill="%s"/>' % (X(n - 1), Y(series[-1][1]), color))
    for i in sorted({0, n // 4, n // 2, n * 3 // 4, n - 1}):
        anchor = "start" if i == 0 else ("end" if i == n - 1 else "middle")
        out.append('<text x="%.1f" y="%d" class="ax" text-anchor="%s">%s</text>'
                   % (X(i), h - 5, anchor, series[i][0][5:]))
    out.append("</svg>")
    return "".join(out)


def multi_chart(all_series, w=700, h=260, pad=(50, 96, 14, 24)):
    L, Rr, T, B = pad
    iw, ih = w - L - Rr, h - T - B
    dates = sorted({d for s in all_series.values() for d, _ in s})
    di = {d: i for i, d in enumerate(dates)}
    vals = [v for s in all_series.values() for _, v in s] + [0.0]
    lo, hi = min(vals), max(vals)
    span = hi - lo or 1
    lo -= span * 0.08
    hi += span * 0.08

    def X(d):
        return L + iw * di[d] / (len(dates) - 1)

    def Y(v):
        return T + ih * (1 - (v - lo) / (hi - lo))

    out = ['<svg viewBox="0 0 %d %d" class="ch" role="img">' % (w, h)]
    for k in range(5):
        val = lo + (hi - lo) * k / 4
        y = Y(val)
        out.append('<line x1="%d" y1="%.1f" x2="%d" y2="%.1f" class="grid"/>' % (L, y, w - Rr, y))
        out.append('<text x="%d" y="%.1f" class="ax" text-anchor="end">%+.0f</text>' % (L - 8, y + 3.5, val))
    out.append('<line x1="%d" y1="%.1f" x2="%d" y2="%.1f" class="zero"/>' % (L, Y(0), w - Rr, Y(0)))
    for name, s in all_series.items():
        c = COLORS[name]
        d = " ".join(("M" if k == 0 else "L") + " %.1f %.1f" % (X(dt), Y(v)) for k, (dt, v) in enumerate(s))
        out.append('<path d="%s" fill="none" stroke="%s" stroke-width="2.2" stroke-linejoin="round"/>' % (d, c))
        out.append('<circle cx="%.1f" cy="%.1f" r="3" fill="%s"/>' % (X(s[-1][0]), Y(s[-1][1]), c))
        out.append('<text x="%.1f" y="%.1f" class="lg" fill="%s">%s %+.0f</text>'
                   % (w - Rr + 5, Y(s[-1][1]) + 3.5, c, name[:2], s[-1][1]))
    for i in sorted({0, len(dates) // 4, len(dates) // 2, len(dates) * 3 // 4, len(dates) - 1}):
        anchor = "start" if i == 0 else ("end" if i == len(dates) - 1 else "middle")
        out.append('<text x="%.1f" y="%d" class="ax" text-anchor="%s">%s</text>'
                   % (X(dates[i]), h - 5, anchor, dates[i][5:]))
    out.append("</svg>")
    return "".join(out)


cards, rows, all_series = [], [], {}
tot = 0.0
tot_tr = tot_stop = tot_ns = 0
for name, v in D.items():
    s = v["stop10"]["stats"]
    a = v["no_stop"]["stats"]
    series = daily_series(v["stop10"])
    all_series[name] = series
    tot += s["total"]
    tot_tr += s["trades"]
    tot_stop += s["stops"]
    tot_ns += a["total"]
    c = COLORS[name]

    rows.append("""<tr>
      <td class="nm"><span class="dot" style="background:%s"></span>%s<small>%s</small></td>
      <td class="num">%d</td>
      <td class="num">%.0f%%</td>
      <td class="num">%d<small>%.0f%% 的笔数</small></td>
      <td class="num %s"><b>%s</b></td>
      <td class="num">%s</td>
      <td class="num">%+.2f</td>
      <td class="num">%+.2f</td>
      <td class="num">%+.2f</td>
    </tr>""" % (c, name, CODES[name], s["trades"], s["win_rate"], s["stops"], s["stop_rate"],
                cls(s["total"]), f2(s["total"]), f2(s["worst"]), s["mdd"], a["total"], s["hold_short"]))

    trows = ""
    for t in v["stop10"]["trades"]:
        tag = '<span class="tag">止损</span>' if t["why"] == "止损" else ""
        trows += ('<tr><td>%s</td><td class="num">%.2f</td><td>%s %s</td><td class="num">%.2f</td>'
                  '<td class="num %s">%+.2f</td><td class="num">%d</td></tr>'
                  % (t["in_t"][5:], t["in_p"], t["out_t"][11:], tag, t["out_p"], cls(t["pnl"]),
                     t["pnl"], t["bars"]))

    cards.append("""
    <section class="card" style="--c:%s">
      <header>
        <div><h3>%s <span class="code">%s</span></h3>
        <p>%d 笔 · 平均持仓 %.1f 根 30 分钟 K 线 · 其中 %d 笔触到 10U 止损</p></div>
        <div class="kpi %s"><b>%s</b><small>累计 USDC</small></div>
      </header>
      <div class="metrics">
        <div><b>%.0f%%</b><small>胜率</small></div>
        <div><b>%s</b><small>单笔均值</small></div>
        <div><b>%+.2f / %+.2f</b><small>均盈 / 均亏</small></div>
        <div><b>%+.2f</b><small>最大单笔亏损</small></div>
        <div><b>%+.2f</b><small>最大回撤（无止损 %+.2f）</small></div>
      </div>
      <div class="wrap">%s</div>
      <details><summary>逐笔明细（%d 笔）</summary>
        <table class="trades"><thead><tr><th>入场</th><th class="num">价格</th><th>出场</th>
        <th class="num">价格</th><th class="num">盈亏 U</th><th class="num">持仓bar</th></tr></thead>
        <tbody>%s</tbody></table>
      </details>
    </section>""" % (c, name, CODES[name], s["trades"], s["avg_hold"], s["stops"], cls(s["total"]),
                     f2(s["total"]), s["win_rate"], f2(s["avg"]), s["avg_win"], s["avg_loss"],
                     s["worst"], s["mdd"], a["mdd"], chart(series, c), s["trades"], trows))

# 敏感性
sens_names = [("5", 5), ("10", 10), ("15", 15), ("20", 20), ("25", 25), ("无止损", None)]
sens_html = ""
for name in D:
    items = {x["stop"]: x for x in D[name]["sens"]}
    sens_html += '<tr><td class="nm"><span class="dot" style="background:%s"></span>%s</td>' % (COLORS[name], name)
    for lbl, key in sens_names:
        it = items.get(key)
        bold = ' style="font-weight:700"' if key == 10 else ""
        sens_html += ('<td class="num %s"%s>%+.1f<small>%d笔 · 止损%d</small></td>'
                      % (cls(it["total"]), bold, it["total"], it["trades"], it["stops"]))
    sens_html += "</tr>"

TOK = {
    "TOT": f2(tot), "TOT_CLS": cls(tot), "TOT_TR": str(tot_tr), "TOT_STOP": str(tot_stop),
    "TOT_NS": f2(tot_ns), "DELTA": f2(tot - tot_ns),
    "TOT_NS_CLS": cls(tot_ns), "DELTA_CLS": cls(tot - tot_ns),
    "STOPRATE": "%.0f%%" % (tot_stop / tot_tr * 100),
}

html = """<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>RSI超买做空 · 止损10U · 回测</title>
<style>
  :root{--bg:#FDFCFE;--surf:#fff;--surf2:#F7F3FB;--on:#1C1B1F;--onv:#49454F;
    --out:#E7E0EC;--pri:#6750A4;--up:#C62828;--down:#2E7D32;}
  @media (prefers-color-scheme: dark){
    :root{--bg:#141218;--surf:#1D1B20;--surf2:#25232A;--on:#E6E0E9;--onv:#CAC4D0;
      --out:#3A3740;--pri:#D0BCFF;--up:#FF8A80;--down:#81C784;}}
  *{box-sizing:border-box}
  body{margin:0;background:var(--bg);color:var(--on);
    font:15px/1.65 "PingFang SC","Microsoft YaHei",system-ui,sans-serif;}
  .page{max-width:860px;margin:0 auto;padding:28px 20px 72px}
  h1{font-size:25px;line-height:1.3;margin:0 0 6px;letter-spacing:-.3px}
  .sub{color:var(--onv);font-size:13.5px;margin:0 0 20px}
  h2{font-size:17px;margin:32px 0 12px;padding-left:10px;border-left:4px solid var(--pri);}
  .card{background:var(--surf);border:1px solid var(--out);border-radius:18px;
    padding:18px 18px 12px;margin-bottom:16px}
  .card header{display:flex;justify-content:space-between;align-items:flex-start;gap:12px}
  .card h3{margin:0;font-size:17px;display:flex;align-items:center;gap:8px}
  .code{font:12px/1 ui-monospace,monospace;color:var(--onv);background:var(--surf2);
    padding:3px 6px;border-radius:6px;border:1px solid var(--out)}
  .card header p{margin:4px 0 0;color:var(--onv);font-size:12.5px}
  .kpi{text-align:right;white-space:nowrap}
  .kpi b{display:block;font-size:22px;font-variant-numeric:tabular-nums}
  .kpi small{color:var(--onv);font-size:11px}
  .up{color:var(--up)}.down{color:var(--down)}.flat{color:var(--onv)}
  .metrics{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0 4px}
  .metrics>div{flex:1 1 100px;background:var(--surf2);border-radius:12px;padding:8px 10px}
  .metrics b{display:block;font-size:14px;font-variant-numeric:tabular-nums}
  .metrics small{color:var(--onv);font-size:11px}
  .ch{width:100%;height:auto;display:block;margin:6px 0 2px}
  .grid{stroke:var(--out);stroke-width:1;opacity:.6}
  .zero{stroke:var(--onv);stroke-width:1;stroke-dasharray:4 4;opacity:.55}
  .ax{fill:var(--onv);font-size:10px;font-variant-numeric:tabular-nums}
  .lg{font-size:11px;font-weight:600}
  details{margin:6px 0 4px}
  summary{cursor:pointer;color:var(--pri);font-size:13px;padding:6px 0}
  table{width:100%;border-collapse:collapse;font-size:12.5px;font-variant-numeric:tabular-nums}
  th,td{text-align:left;padding:7px 8px;border-bottom:1px solid var(--out)}
  tbody tr:last-child td{border-bottom:none}
  td.num,th.num{text-align:right}
  .trades th{color:var(--onv);font-weight:500;font-size:11.5px}
  table.big td:first-child{white-space:nowrap;width:92px;color:var(--onv)}
  table.big td:first-child b,table.big td:nth-child(2){white-space:nowrap}
  table.big td small,table.big td b{display:block;color:var(--onv);font-size:10.5px;font-weight:400}
  table.big td b{color:inherit;font-size:13px;font-weight:700}
  .dot{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:7px}
  .nm{white-space:nowrap;font-weight:600}
  .tag{display:inline-block;font-size:10px;padding:1px 5px;border-radius:5px;
    background:rgba(198,40,40,.12);color:var(--up);margin-left:4px;vertical-align:1px}
  .note{background:var(--surf2);border-left:3px solid var(--pri);border-radius:0 10px 10px 0;
    padding:12px 16px;font-size:13.5px;color:var(--onv)}
  .note b{color:var(--on)}
  ul{padding-left:20px}li{margin:6px 0}
  .foot{margin-top:32px;font-size:12px;color:var(--onv);border-top:1px solid var(--out);padding-top:14px}
  .scroll{overflow-x:auto}
  .hero{display:flex;gap:10px;flex-wrap:wrap;margin:0 0 16px}
  .hero>div{flex:1 1 130px;background:var(--surf);border:1px solid var(--out);
    border-radius:16px;padding:12px 14px}
  .hero b{display:block;font-size:21px;font-variant-numeric:tabular-nums;margin-bottom:2px}
  .hero small{color:var(--onv);font-size:11.5px}
</style></head><body><div class="page">

<h1>RSI 超买做空 + 单笔止损 10 USDC</h1>
<p class="sub">宇树科技 688836 · 智谱 02513.HK · 中际旭创 300308 ｜ 每次做空 400 USDC ｜ 亏到 10 USDC 即止损、当日不再进场 ｜ 数据截至 2026-12-07 上午收盘</p>

<div class="hero">
  <div><b class="{{TOT_CLS}}">{{TOT}}</b><small>合计盈亏 USDC</small></div>
  <div><b>{{TOT_TR}}</b><small>总交易笔数</small></div>
  <div><b>{{TOT_STOP}}</b><small>触发止损笔数（{{STOPRATE}}）</small></div>
  <div><b class="{{TOT_NS_CLS}}">{{TOT_NS}}</b><small>同规则不加止损</small></div>
</div>

<div class="note">
<b>一句话结论：止损把每个标的的最大单笔亏损都锁在 −10.00，合计从 {{TOT_NS}} 变成 {{TOT}}，净改善 {{DELTA}}。</b>
代价是胜率下降（宇树从 50% 掉到 30%，10 笔里有 6 笔被止损），换来的是最大回撤从 −65.43 收窄到 −36.10。
<b>这不是"止损提高了胜率"，而是"止损砍掉了尾部"</b>——原来宇树那笔 −39.65、中际那笔 −42.50，现在都变成 −10.00。
</div>

<h2>策略定义</h2>
<div class="card">
<table class="big">
<tr><td>周期</td><td>30 分钟 K 线（A 股每日 8 根，港股 11 根）</td></tr>
<tr><td>指标</td><td>RSI(14)，Wilder 平滑，取 K 线收盘价</td></tr>
<tr><td>入场</td><td>RSI 由 ≤70 上穿 70 的那根 K 线收盘价做空；当日最后一根不进场</td></tr>
<tr><td><b>止损</b></td><td><b>亏损达到 10 USDC（＝价格上涨 2.5%）即平仓；用 K 线最高价判定，成交价取 max(止损价, 当根开盘价)；触发后当日不再开仓</b></td></tr>
<tr><td>出场</td><td>未触发止损时，当日最后一根 30 分钟 K 线收盘价平仓，不留隔夜</td></tr>
<tr><td>仓位</td><td>每次 400 USDC 名义，不加杠杆，每日最多一笔</td></tr>
<tr><td>成本</td><td>不含手续费、滑点、融券利息；止损按理想价成交</td></tr>
</table>
</div>

<h2>三个标的的净值曲线</h2>
{{CARDS}}

<h2>横向对比</h2>
<div class="card"><div class="wrap">{{MULTI}}</div></div>

<h2>关键指标</h2>
<div class="card scroll">
<table class="big">
<thead><tr><th>标的</th><th class="num">笔数</th><th class="num">胜率</th>
<th class="num">止损笔数</th><th class="num">累计 U</th><th class="num">最差单笔</th>
<th class="num">最大回撤</th><th class="num">不加止损</th><th class="num">一直做空</th></tr></thead>
<tbody>{{ROWS}}</tbody></table>
<p class="sub" style="margin:10px 0 0">"一直做空"＝同一 400 USDC 名义从第一天空到最后一天，不做任何择时。三个标的合计仍跑输这个基准，原因见下文。</p>
</div>

<h2>止损松紧的敏感性</h2>
<div class="card scroll">
<table class="big">
<thead><tr><th>标的</th><th class="num">5 U</th><th class="num">10 U</th>
<th class="num">15 U</th><th class="num">20 U</th><th class="num">25 U</th><th class="num">无止损</th></tr></thead>
<tbody>{{SENS}}</tbody></table>
<p class="sub" style="margin:10px 0 0">10 U 这一档在加粗列，是三个标的综合最好的一档：宇树 −28.8、中际 +8.0、智谱 +75.9。再收紧到 5 U 反而变差（宇树 −40.1），因为 2.5% 已经是这些标的 30 分钟级别的正常噪音，1.25% 会被反复扫。</p>
</div>

<h2>止损到底改了什么</h2>
<div class="card">
<ul>
<li><b>截断的是尾部，不是胜率。</b>宇树 10 笔里 6 笔被止损，胜率从 50% 降到 30%，但累计从 −41.91 改善到 −28.81。原因很直白：原来那 5 笔亏损单是 −1.26 / −39.65 / −25.07 / −13.53 / −19.27，现在被压成 −1.26 / −10 / −10 / −10 / −10 / −10。</li>
<li><b>中际从亏转盈，靠的就是这一刀。</b>原规则 4 笔亏损单是 −9.85 / −8.34 / −9.10 / −42.50，其中 11-27 那笔一天亏 42.50。止损后变成 −10，合计从 −21.80 变 +7.99。</li>
<li><b>代价是有些单子被"提前赶下车"。</b>宇树 10-28 那笔，空在 719.89，盘中被扫到 737.89 止损，而当天收盘是 695.90——本来能赚 13.33，结果亏了 10。这类"止损后反而回落"的情况在 6 笔止损里至少占 2 笔。</li>
<li><b>每日不再入场这一条，在这份数据里几乎没生效。</b>因为规则本来就限定"每日最多一笔 + 收盘平"，止损发生的当天不会再有第二次机会。它真正的价值在实盘：防止你在被止损后当天下单报复性交易。</li>
</ul>
</div>

<h2>为什么还是跑输"一直做空"</h2>
<div class="card">
<ul>
<li><b>信号太稀疏。</b>225 个交易日里只有 24 笔，中际 129 天跌 67%，只在 10 天有信号。下跌行情里 RSI 长期在 30 附近，很少上到 70，所以"超买做空"只覆盖反弹日。</li>
<li><b>止损让你更难吃到反弹日的完整跌幅。</b>中际 11-24 那笔 +26.60 是唯一的大赢单，如果它在盘中先晃到 2.5% 就被扫掉，这笔也没了。趋势单和止损天然互斥。</li>
<li><b>把三个标的当成一个组合看，才是这套规则的真实样子。</b>它现在的期望是"多数小亏、少数大赚"，单笔最大亏损有了硬上限，这比"偶尔亏 40 块"更容易长期执行。</li>
</ul>
</div>

<h2>数据与局限</h2>
<div class="note">
<ul style="margin:0">
<li><b>窗口长度差很多</b>：中际 129 个交易日、宇树 73 个、智谱只有 23。智谱 4 笔交易，统计上没有意义。</li>
<li><b>智谱的止损用真实 30 分钟最高价核对过</b>：4 笔里只有 11-27 14:00 那笔的下一根 K 线（14:30）最高 361.0 触及止损价 358.34，其余 3 笔盘中都没到。港股实时接口当时限流，这 1 根的最高价取自原始 30 分钟行情。</li>
<li><b>止损按理想价成交</b>：真实跳空开盘越过止损价时，成交会更差（本回测已按 max(止损价, 开盘价) 处理方向，但没算滑点）。</li>
<li><b>做空可行性</b>：中际是两融标的但券源紧张；宇树上市首日即可融券但券源极少；智谱须在港股可沽空名单内且有提价规则。</li>
</ul>
</div>

<p class="foot">脚本：backtest/run_stop.py ｜ 结果：backtest/result_stop.json ｜ 生成时间 2026-12-07<br>
本页为量化统计与风险识别，不构成投资建议。市场有风险，决策需独立判断。</p>
</div></body></html>
"""

for k, v in TOK.items():
    html = html.replace("{{%s}}" % k, v)
html = (html.replace("{{CARDS}}", "".join(cards))
            .replace("{{MULTI}}", multi_chart(all_series))
            .replace("{{ROWS}}", "".join(rows))
            .replace("{{SENS}}", sens_html))

path = os.path.join(HERE, "backtest-stop.html")
open(path, "w", encoding="utf-8").write(html)
print("wrote", path, len(html), "bytes | 合计 %+.2f (无止损 %+.2f)" % (tot, tot_ns))
