# -*- coding: utf-8 -*-
"""把回测结果渲染成 HTML 报告（纯 SVG，无外部依赖）"""
import json, os
from datetime import datetime

HERE = os.path.dirname(os.path.abspath(__file__))
D = json.load(open(os.path.join(HERE, "result.json"), encoding="utf-8"))

COLORS = {"宇树科技": "#6750A4", "智谱": "#00796B", "中际旭创": "#B45309"}
UP, DOWN = "#C62828", "#2E7D32"          # 中式：盈红亏绿

def money(v, sign=True):
    s = "%+.2f" % v if sign else "%.2f" % v
    return s

def cls(v):
    return "up" if v > 0 else ("down" if v < 0 else "flat")

def daily_series(v):
    pts, seen = [], {}
    for e in v["equity"]:
        seen[e["t"][:10]] = e["eq"]
    for d in sorted(seen):
        pts.append((d, seen[d]))
    return pts

def chart(series, color, w=700, h=210, pad=(54, 14, 22, 26), zero=True, label_fmt="%+.0f"):
    """series: [(date, value)]"""
    L, R, T, B = pad
    iw, ih = w - L - R, h - T - B
    vals = [v for _, v in series]
    lo, hi = min(vals), max(vals)
    if zero:
        lo, hi = min(lo, 0.0), max(hi, 0.0)
    if hi - lo < 1e-9:
        hi = lo + 1.0
    span = hi - lo
    lo -= span * 0.08
    hi += span * 0.08
    n = len(series)
    def X(i): return L + (iw * i / (n - 1) if n > 1 else iw / 2)
    def Y(v): return T + ih * (1 - (v - lo) / (hi - lo))

    out = ['<svg viewBox="0 0 %d %d" class="ch" role="img">' % (w, h)]
    # 网格
    for k in range(5):
        val = lo + (hi - lo) * k / 4
        y = Y(val)
        out.append('<line x1="%d" y1="%.1f" x2="%d" y2="%.1f" class="grid"/>' % (L, y, w - R, y))
        out.append('<text x="%d" y="%.1f" class="ax" text-anchor="end">%s</text>'
                   % (L - 8, y + 3.5, label_fmt % val))
    # 零线
    if zero and lo < 0 < hi:
        out.append('<line x1="%d" y1="%.1f" x2="%d" y2="%.1f" class="zero"/>' % (L, Y(0), w - R, Y(0)))
    # 面积
    area = ["M %.1f %.1f" % (X(0), Y(series[0][1]))]
    for i in range(1, n):
        area.append("L %.1f %.1f" % (X(i), Y(series[i][1])))
    area.append("L %.1f %.1f" % (X(n - 1), Y(0 if zero else lo)))
    area.append("L %.1f %.1f Z" % (X(0), Y(0 if zero else lo)))
    out.append('<path d="%s" fill="%s" opacity="0.10"/>' % (" ".join(area), color))
    # 折线
    line = " ".join(("M" if i == 0 else "L") + " %.1f %.1f" % (X(i), Y(v))
                    for i, (_, v) in enumerate(series))
    out.append('<path d="%s" fill="none" stroke="%s" stroke-width="2" '
               'stroke-linejoin="round" stroke-linecap="round"/>' % (line, color))
    # 末点
    lx, ly = X(n - 1), Y(series[-1][1])
    out.append('<circle cx="%.1f" cy="%.1f" r="3.2" fill="%s"/>' % (lx, ly, color))
    # x 轴标签
    idxs = sorted({0, max(0, n // 4), max(0, n // 2), max(0, n * 3 // 4), n - 1})
    for i in idxs:
        anchor = "start" if i == 0 else ("end" if i == n - 1 else "middle")
        out.append('<text x="%.1f" y="%d" class="ax" text-anchor="%s">%s</text>'
                   % (X(i), h - 6, anchor, series[i][0][5:]))
    out.append("</svg>")
    return "".join(out)

def multi_chart(all_series, w=700, h=280, pad=(54, 104, 16, 26)):
    L, R, T, B = pad
    iw, ih = w - L - R, h - T - B
    dates = sorted({d for s in all_series.values() for d, _ in s})
    di = {d: i for i, d in enumerate(dates)}
    vals = [v for s in all_series.values() for _, v in s] + [0.0]
    lo, hi = min(vals), max(vals)
    span = hi - lo or 1
    lo -= span * 0.08
    hi += span * 0.08
    def X(d): return L + iw * di[d] / (len(dates) - 1)
    def Y(v): return T + ih * (1 - (v - lo) / (hi - lo))
    out = ['<svg viewBox="0 0 %d %d" class="ch" role="img">' % (w, h)]
    for k in range(5):
        val = lo + (hi - lo) * k / 4
        y = Y(val)
        out.append('<line x1="%d" y1="%.1f" x2="%d" y2="%.1f" class="grid"/>' % (L, y, w - R, y))
        out.append('<text x="%d" y="%.1f" class="ax" text-anchor="end">%+.0f</text>' % (L - 8, y + 3.5, val))
    out.append('<line x1="%d" y1="%.1f" x2="%d" y2="%.1f" class="zero"/>' % (L, Y(0), w - R, Y(0)))
    for i, (name, s) in enumerate(all_series.items()):
        c = COLORS[name]
        d = " ".join(("M" if k == 0 else "L") + " %.1f %.1f" % (X(dt), Y(v)) for k, (dt, v) in enumerate(s))
        out.append('<path d="%s" fill="none" stroke="%s" stroke-width="2.2" stroke-linejoin="round"/>' % (d, c))
        ex, ey = X(s[-1][0]), Y(s[-1][1])
        out.append('<circle cx="%.1f" cy="%.1f" r="3" fill="%s"/>' % (ex, ey, c))
        out.append('<text x="%.1f" y="%.1f" class="lg" fill="%s">%s %+.0f</text>'
                   % (w - R + 6, ey + 3.5, c, name[:2], s[-1][1]))
    for i in sorted({0, len(dates) // 4, len(dates) // 2, len(dates) * 3 // 4, len(dates) - 1}):
        anchor = "start" if i == 0 else ("end" if i == len(dates) - 1 else "middle")
        out.append('<text x="%.1f" y="%d" class="ax" text-anchor="%s">%s</text>'
                   % (X(dates[i]), h - 6, anchor, dates[i][5:]))
    out.append("</svg>")
    return "".join(out)

# ---------- 组装 ----------
cards, rows, sens_rows = [], [], []
all_series = {}
for name, v in D.items():
    s = v["stats"]
    series = daily_series(v)
    all_series[name] = series
    c = COLORS[name]
    tr = v["trades"]
    wins = [t["pnl"] for t in tr if t["pnl"] > 0]
    loss = [t["pnl"] for t in tr if t["pnl"] <= 0]
    aw = sum(wins) / len(wins) if wins else 0
    al = sum(loss) / len(loss) if loss else 0
    pf = (sum(wins) / abs(sum(loss))) if loss and sum(loss) != 0 else float("inf")

    rows.append("""<tr>
      <td class="nm"><span class="dot" style="background:%s"></span>%s<small>%s</small></td>
      <td>%s → %s<small>%d 个交易日</small></td>
      <td class="num">%d</td>
      <td class="num">%.0f%%</td>
      <td class="num %s"><b>%+.2f</b></td>
      <td class="num">%+.2f / %+.2f</td>
      <td class="num">%s</td>
      <td class="num %.2f" >%+.2f</td>
    </tr>""" % (c, name, s["code"], s["from"][:10], s["to"][:10], s["days"],
                s["trades"], s["win_rate"], cls(s["total"]), s["total"], aw, al,
                ("%.2f" % pf) if pf != float("inf") else "—",
                0, s["hold_short"]))

    trows = "".join(
        '<tr><td>%s</td><td class="num">%.2f</td><td>%s</td><td class="num">%.2f</td>'
        '<td class="num %s">%+.2f</td><td class="num">%d</td></tr>'
        % (t["in_t"][5:], t["in_p"], t["out_t"][5:], t["out_p"], cls(t["pnl"]), t["pnl"], t["bars"])
        for t in tr)

    cards.append("""
    <section class="card" style="--c:%s">
      <header>
        <div>
          <h3>%s <span class="code">%s</span></h3>
          <p>%s → %s · %d 个交易日 · %d 次做空</p>
        </div>
        <div class="kpi %s"><b>%+.2f</b><small>累计 USDC</small></div>
      </header>
      <div class="metrics">
        <div><b>%.0f%%</b><small>胜率</small></div>
        <div><b>%+.2f</b><small>单笔均值</small></div>
        <div><b>%+.2f</b><small>最大亏损</small></div>
        <div><b>%+.2f</b><small>最大回撤</small></div>
      </div>
      <div class="wrap">%s</div>
      <details><summary>逐笔明细（%d 笔）</summary>
        <table class="trades"><thead><tr><th>入场</th><th class="num">价格</th><th>出场</th>
        <th class="num">价格</th><th class="num">盈亏 U</th><th class="num">持仓bar</th></tr></thead>
        <tbody>%s</tbody></table>
      </details>
    </section>""" % (c, name, s["code"], s["from"][:10], s["to"][:10], s["days"], s["trades"],
                     cls(s["total"]), s["total"], s["win_rate"], s["avg"], s["worst"], s["mdd"],
                     chart(series, c), len(tr), trows))

    for x in v["sens"]:
        sens_rows.append((name, x))

sens_html = ""
for name in D:
    items = [x for n, x in sens_rows if n == name]
    sens_html += '<tr><td class="nm">%s</td>' % name
    for it in items:
        sens_html += '<td class="num %s">%+.1f<small>%d笔</small></td>' % (cls(it["total"]), it["total"], it["trades"])
    sens_html += "</tr>"

total_all = sum(D[k]["stats"]["total"] for k in D)
html = """<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>30分钟RSI超买做空回测 · 宇树 / 智谱 / 中际</title>
<style>
  :root{
    --bg:#FDFCFE; --surf:#fff; --surf2:#F7F3FB; --on:#1C1B1F; --onv:#49454F;
    --out:#E7E0EC; --pri:#6750A4; --up:#C62828; --down:#2E7D32;
  }
  @media (prefers-color-scheme: dark){
    :root{ --bg:#141218; --surf:#1D1B20; --surf2:#25232A; --on:#E6E0E9; --onv:#CAC4D0;
           --out:#3A3740; --pri:#D0BCFF; --up:#FF8A80; --down:#81C784; }
  }
  *{box-sizing:border-box}
  body{margin:0;background:var(--bg);color:var(--on);
    font:15px/1.65 "PingFang SC","Microsoft YaHei",system-ui,sans-serif;}
  .wrap-page{max-width:860px;margin:0 auto;padding:28px 20px 72px}
  h1{font-size:26px;line-height:1.3;margin:0 0 6px;letter-spacing:-.3px}
  .sub{color:var(--onv);font-size:13.5px;margin:0 0 22px}
  h2{font-size:17px;margin:34px 0 12px;padding-left:10px;border-left:4px solid var(--pri);}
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
  .up{color:var(--up)} .down{color:var(--down)} .flat{color:var(--onv)}
  .metrics{display:flex;gap:8px;margin:12px 0 4px}
  .metrics>div{flex:1;background:var(--surf2);border-radius:12px;padding:8px 10px}
  .metrics b{display:block;font-size:15px;font-variant-numeric:tabular-nums}
  .metrics small{color:var(--onv);font-size:11px}
  .ch{width:100%;height:auto;display:block;margin:6px 0 2px}
  .grid{stroke:var(--out);stroke-width:1;opacity:.6}
  .zero{stroke:var(--onv);stroke-width:1;stroke-dasharray:4 4;opacity:.55}
  .ax{fill:var(--onv);font-size:10px;font-variant-numeric:tabular-nums}
  .lg{font-size:11px;font-weight:600}
  details{margin:6px 0 4px}
  summary{cursor:pointer;color:var(--pri);font-size:13px;padding:6px 0}
  table{width:100%;border-collapse:collapse;font-size:12.5px;font-variant-numeric:tabular-nums}
  th,td{text-align:left;padding:6px 8px;border-bottom:1px solid var(--out)}
  tbody tr:last-child td{border-bottom:none}
  td.num,th.num{text-align:right}
  .trades th{color:var(--onv);font-weight:500;font-size:11.5px}
  table.big td small{display:block;color:var(--onv);font-size:10.5px;font-weight:400}
  .dot{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:7px}
  .nm{white-space:nowrap;font-weight:600}
  .note{background:var(--surf2);border-left:3px solid var(--pri);border-radius:0 10px 10px 0;
    padding:12px 16px;font-size:13.5px;color:var(--onv)}
  .note b{color:var(--on)}
  ul{padding-left:20px} li{margin:6px 0}
  .foot{margin-top:34px;font-size:12px;color:var(--onv);border-top:1px solid var(--out);padding-top:14px}
  .scroll{overflow-x:auto}
</style></head><body><div class="wrap-page">

<h1>30 分钟 RSI 超买做空回测</h1>
<p class="sub">宇树科技 688836 · 智谱 02513.HK · 中际旭创 300308 ｜ 每次做空 400 USDC ｜ 数据截至 2026-12-07 上午收盘</p>

<div class="note">
<b>一句话结论：三个标的合计 %+.2f USDC，这套打法在三个方向上全都没有跑赢"什么都不看、一直拿着空单"。</b>
宇树 -96.55、中际 -46.21 是亏的；智谱虽然 +52.70，但同期一直做空是 +90.01。
问题不在 RSI 不准，而在<b>出场规则太早</b>——平均持仓只有 2–5 根 30 分钟 K 线，赢的时候赚 5 块，错的时候亏 30–50 块。
</div>

<h2>策略定义</h2>
<div class="card">
<table class="big">
<tr><td>周期</td><td>30 分钟 K 线（A 股每日 8 根，港股 11 根）</td></tr>
<tr><td>指标</td><td>RSI(14)，Wilder 平滑，取收盘价</td></tr>
<tr><td>入场</td><td>RSI 由 ≤70 上穿 70 的那根 K 线收盘价做空</td></tr>
<tr><td>出场</td><td>RSI 回落到 70 以下的那根 K 线收盘价平仓</td></tr>
<tr><td>仓位</td><td>每次 400 USDC 名义，不加杠杆，同一时间只持一笔</td></tr>
<tr><td>成本</td><td>不含手续费、滑点、融券利息；涨跌停按收盘价成交（理想化）</td></tr>
<tr><td>盈亏</td><td>400 ×（入场价 − 出场价）÷ 入场价，单位为 USDC</td></tr>
</table>
</div>

<h2>三个标的的净值曲线</h2>
{{CARDS}}

<h2>横向对比</h2>
<div class="card">
  <div class="wrap">{{MULTI}}</div>
</div>

<h2>关键指标</h2>
<div class="card scroll">
<table class="big">
<thead><tr><th>标的</th><th>区间</th><th class="num">次数</th><th class="num">胜率</th>
<th class="num">累计 U</th><th class="num">均盈/均亏</th><th class="num">盈亏比</th>
<th class="num">一直做空</th></tr></thead>
<tbody>{{ROWS}}</tbody></table>
<p class="sub" style="margin:10px 0 0">"一直做空"＝同一 400 USDC 名义从区间第一天收盘空到最后一天，不做任何择时。它是这套策略必须跑赢的基准。</p>
</div>

<h2>参数敏感性：换个阈值会怎样</h2>
<div class="card scroll">
<table class="big">
<thead><tr><th>标的</th>
<th class="num">超买70<br>回落70</th><th class="num">超买70<br>回落50</th>
<th class="num">超买75<br>回落70</th><th class="num">超买75<br>回落50</th>
<th class="num">超买80<br>回落70</th><th class="num">超买80<br>回落50</th></tr></thead>
<tbody>{{SENS}}</tbody></table>
<p class="sub" style="margin:10px 0 0">单元格为累计盈亏（USDC）与交易笔数。<b>结论对参数高度敏感</b>：中际在"70/50"这一档是 +58.99，在"70/70"是 −46.21，同一段行情、同一套逻辑，差 105 USDC。这说明结果由出场规则主导，而不是入场信号。</p>
</div>

<h2>为什么会这样</h2>
<div class="card">
<ul>
<li><b>赢小亏大是结构性的。</b>出场条件是"RSI 跌回 70 以下"，而 RSI 从 72 回到 68 往往只要一根 K 线。所以盈利单大多只赚 1–10 块；一旦行情不回落地继续冲，你要一直扛，扛到 RSI 下来时已经亏 30–50 块。</li>
<li><b>做空遇上的是"强者更强"。</b>宇树从 8 月的 898 一路到 12 月的 834（中间跌到 450 又涨回来），智谱在窗口内从 504 跌到 355 后又反弹到 411。超买在这类标的上不是见顶信号，而是动量确认——越超买越涨。所以每次做空都踩在加速段。</li>
<li><b>中际是最刺眼的一例。</b>区间内股价从 1275 跌到 416（−67%），一直做空能赚 254 USDC；而 RSI 择时只拿到 −46。原因是下跌途中每次反弹都很快被打断，RSI 刚过 70 你进场，一根 K 线后 RSI 回落你出场，赚 2 块；而几次真正的反弹（9 月、11 月底）把你打得很惨。</li>
<li><b>费用没算，算了更差。</b>12 次交易 × 双边佣金与滑点，按 0.1% 名义计约 10 USDC，会把中际从 −46 推到 −56。</li>
</ul>
</div>

<h2>如果要改，改哪里</h2>
<div class="card">
<ul>
<li><b>先改出场，不要改入场。</b>把"RSI 回落"换成"跌破前低/跌破 20 周期均线/固定 2N 止损 + 移动止盈"，让盈利单有空间。上面敏感性表已经证明出场权重远大于入场。</li>
<li><b>加一个趋势过滤。</b>只在该标的处于日线下跌趋势（收盘价在 60 日均线下方）时做空超买。宇树和中际在窗口内都是均线上方的强势段，这条过滤能把大部分亏损单直接过滤掉。</li>
<li><b>把单笔风险反过来定。</b>400 USDC 名义在 20% 涨跌停的科创板上，一根 K 线就能亏 13%（52 USDC）。若要控制单笔 5 USDC，名义应该压到 40 USDC 级别——这也说明 400 这个数字在这类高波动标的上偏大。</li>
</ul>
</div>

<h2>数据与局限</h2>
<div class="note">
<ul style="margin:0">
<li><b>三个窗口长度不同</b>：中际 129 个交易日、宇树 73 个、智谱只有 23 个。智谱的 +52.70 建立在 4 笔交易上，统计上几乎没有意义，只能当个例看。</li>
<li><b>宇树 8 月 19–25 日上市前 5 个交易日不设涨跌幅</b>，首日从 1100 跌到 898，这段的波动不代表常态。</li>
<li><b>现实中做空这三家的可行性差别很大</b>：中际旭创是两融标的，可融券但券源紧张；宇树是科创板两融标的、上市首日即可融券，但券源极少；智谱是港股，只有纳入可沽空名单的证券才能卖空，且有提价规则。本回测是统计学意义上的检验，不代表可执行。</li>
<li>数据来自新浪财经（A 股）与东方财富（港股）的 30 分钟 K 线，前复权。港股半小时数据仅能取到 2026-11-05 之后。</li>
</ul>
</div>

<p class="foot">回测脚本：backtest/run.py ｜ 结果：backtest/result.json ｜ 生成时间 2026-12-07<br>
本页为量化统计与风险识别，不构成投资建议。市场有风险，决策需独立判断。</p>
</div></body></html>
"""
html = (html.replace("{{CARDS}}", "".join(cards))
            .replace("{{MULTI}}", multi_chart(all_series))
            .replace("{{ROWS}}", "".join(rows))
            .replace("{{SENS}}", sens_html))

path = os.path.join(HERE, "backtest-report.html")
open(path, "w", encoding="utf-8").write(html)
print("wrote", path, len(html), "bytes; 合计 %+.2f U" % total_all)
