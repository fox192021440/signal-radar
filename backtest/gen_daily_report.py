# -*- coding: utf-8 -*-
"""当日收盘平仓版回测 → HTML 报告（纯 SVG）"""
import json, os
import run_daily as R

HERE = os.path.dirname(os.path.abspath(__file__))
D = json.load(open(os.path.join(HERE, "result_daily.json"), encoding="utf-8"))

COLORS = {"宇树科技": "#6750A4", "智谱": "#00796B", "中际旭创": "#B45309"}
UP, DOWN = "#C62828", "#2E7D32"


def cls(v):
    return "up" if v > 0 else ("down" if v < 0 else "flat")


def daily_series(v):
    seen = {}
    for e in v["equity"]:
        seen[e["t"][:10]] = e["eq"]
    return [(d, seen[d]) for d in sorted(seen)]


def chart(series, color, w=700, h=200, pad=(52, 14, 16, 24)):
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


def multi_chart(all_series, w=700, h=270, pad=(52, 96, 14, 24)):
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
                   % (w - Rr + 5, Y(s[-1][1]) + 3.5, c, name, s[-1][1]))
    for i in sorted({0, len(dates) // 4, len(dates) // 2, len(dates) * 3 // 4, len(dates) - 1}):
        anchor = "start" if i == 0 else ("end" if i == len(dates) - 1 else "middle")
        out.append('<text x="%.1f" y="%d" class="ax" text-anchor="%s">%s</text>'
                   % (X(dates[i]), h - 5, anchor, dates[i][5:]))
    out.append("</svg>")
    return "".join(out)


# ---------------- A/B：旧规则（RSI 回落平）vs 新规则（收盘平） ----------------
def bt_ab(bars, entry, exit_):
    closes = [b["c"] for b in bars]
    r = R.rsi(closes)
    last = R.day_last_flags(bars)
    tr, real, pos = [], 0.0, None
    for i, b in enumerate(bars):
        cur = r[i]
        prev = r[i - 1] if i > 0 else None
        if pos is not None:
            out = (exit_ == "rsi" and cur is not None and cur < 70) or (exit_ == "close" and last[i])
            if out:
                pnl = (pos["e"] - b["c"]) / pos["e"] * 400
                real += pnl
                tr.append(pnl)
                pos = None
        if pos is None and not last[i] and cur is not None:
            ok = (prev is not None and prev <= 70 < cur) if entry == "cross" else (cur >= 70)
            if ok:
                pos = {"e": b["c"], "i": i}
    return tr, real


cards, rows, sens_rows = [], [], []
all_series = {}
AB = {}
for name, v in D.items():
    s = v["stats"]
    series = daily_series(v)
    all_series[name] = series
    c = COLORS[name]
    tr = v["trades"]
    bids = [t["pnl"] for t in tr if t["pnl"] > 0]
    loss = [t["pnl"] for t in tr if t["pnl"] <= 0]
    aw = sum(bids) / len(bids) if bids else 0
    al = sum(loss) / len(loss) if loss else 0
    pf = (sum(bids) / abs(sum(loss))) if loss and sum(loss) != 0 else float("inf")

    bars = [{"t": e["t"], "c": e["px"]} for e in v["equity"]]
    ab_old = bt_ab(bars, "cross", "rsi")[1]
    ab_zone = bt_ab(bars, "zone", "close")[1]
    AB[name] = {"old": ab_old, "new": s["total"], "zone": ab_zone, "hold": s["hold_short"]}

    rows.append("""<tr>
      <td class="nm"><span class="dot" style="background:%s"></span>%s<small>%s</small></td>
      <td>%s → %s<small>%d 个交易日</small></td>
      <td class="num">%d<small>%d 天有信号</small></td>
      <td class="num">%.0f%%</td>
      <td class="num %s"><b>%+.2f</b></td>
      <td class="num">%+.2f / %+.2f</td>
      <td class="num">%s</td>
      <td class="num">%.1f</td>
      <td class="num">%+.2f</td>
    </tr>""" % (c, name, s["code"], s["from"][:10], s["to"][:10], s["days"],
                s["trades"], s["in_days"], s["win_rate"], cls(s["total"]), s["total"],
                aw, al, ("∞" if pf == float("inf") else "%.2f" % pf), s["avg_hold"], s["hold_short"]))

    trows = "".join(
        '<tr><td>%s</td><td class="num">%.2f</td><td>%s</td><td class="num">%.2f</td>'
        '<td class="num %s">%+.2f</td><td class="num">%d</td></tr>'
        % (t["in_t"][5:], t["in_p"], t["out_t"][11:], t["out_p"], cls(t["pnl"]), t["pnl"], t["bars"])
        for t in tr)

    cards.append("""
    <section class="card" style="--c:%s">
      <header>
        <div><h3>%s <span class="code">%s</span></h3>
        <p>%s → %s · %d 个交易日 · %d 次做空 · 平均持仓 %.1f 根 30 分钟 K 线</p></div>
        <div class="kpi %s"><b>%+.2f</b><small>累计 USDC</small></div>
      </header>
      <div class="metrics">
        <div><b>%.0f%%</b><small>胜率</small></div>
        <div><b>%+.2f</b><small>单笔均值</small></div>
        <div><b>%+.2f / %+.2f</b><small>均盈 / 均亏</small></div>
        <div><b>%+.2f</b><small>最大单笔亏损</small></div>
        <div><b>%+.2f</b><small>最大回撤</small></div>
      </div>
      <div class="wrap">%s</div>
      <details><summary>逐笔明细（%d 笔）</summary>
        <table class="trades"><thead><tr><th>入场</th><th class="num">价格</th><th>收盘出场</th>
        <th class="num">价格</th><th class="num">盈亏 U</th><th class="num">持仓bar</th></tr></thead>
        <tbody>%s</tbody></table>
      </details>
    </section>""" % (c, name, s["code"], s["from"][:10], s["to"][:10], s["days"], s["trades"],
                     s["avg_hold"], cls(s["total"]), s["total"], s["win_rate"], s["avg"],
                     aw, al, s["worst"], s["mdd"], chart(series, c), len(tr), trows))

    for x in v["sens"]:
        sens_rows.append((name, x))

sens_html = ""
for name in D:
    items = [x for n, x in sens_rows if n == name]
    sens_html += '<tr><td class="nm">%s</td>' % name
    for it in items:
        sens_html += '<td class="num %s">%+.1f<small>%d笔 · %.0f%%</small></td>' % (
            cls(it["total"]), it["total"], it["trades"], it["win_rate"])
    sens_html += "</tr>"

ab_html = ""
for name in D:
    a = AB[name]
    d = a["new"] - a["old"]
    ab_html += """<tr><td class="nm"><span class="dot" style="background:%s"></span>%s</td>
      <td class="num %s">%+.2f</td><td class="num %s">%+.2f</td>
      <td class="num"><b>%+.2f</b></td><td class="num %s">%+.2f</td><td class="num">%+.2f</td></tr>""" % (
        COLORS[name], name, cls(a["old"]), a["old"], cls(a["new"]), a["new"], d,
        cls(a["zone"]), a["zone"], a["hold"])

tot_new = sum(D[k]["stats"]["total"] for k in D)
tot_old = sum(AB[k]["old"] for k in D)
tot_zone = sum(AB[k]["zone"] for k in D)
tot_hold = sum(AB[k]["hold"] for k in D)
tot_tr = sum(D[k]["stats"]["trades"] for k in D)
tot_days = sum(D[k]["stats"]["in_days"] for k in D)

html = """<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>30分钟RSI超买做空 · 当日收盘平仓回测</title>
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
  .sub{color:var(--onv);font-size:13.5px;margin:0 0 22px}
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
  table.big td small,table.big td b{display:block;color:var(--onv);font-size:10.5px;font-weight:400}
  table.big td b{color:inherit;font-size:13px;font-weight:700}
  .dot{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:7px}
  .nm{white-space:nowrap;font-weight:600}
  .note{background:var(--surf2);border-left:3px solid var(--pri);border-radius:0 10px 10px 0;
    padding:12px 16px;font-size:13.5px;color:var(--onv)}
  .note b{color:var(--on)}
  ul{padding-left:20px}li{margin:6px 0}
  .foot{margin-top:32px;font-size:12px;color:var(--onv);border-top:1px solid var(--out);padding-top:14px}
  .scroll{overflow-x:auto}
  .hero{display:flex;gap:10px;flex-wrap:wrap;margin:0 0 18px}
  .hero>div{flex:1 1 140px;background:var(--surf);border:1px solid var(--out);
    border-radius:16px;padding:12px 14px}
  .hero b{display:block;font-size:21px;font-variant-numeric:tabular-nums;margin-bottom:2px}
  .hero small{color:var(--onv);font-size:11.5px}
</style></head><body><div class="page">

<h1>30 分钟 RSI 超买做空，当日收盘平仓</h1>
<p class="sub">宇树科技 688836 · 智谱 02513.HK · 中际旭创 300308 ｜ 每次做空 400 USDC ｜ 数据截至 2026-12-07 上午收盘</p>

<div class="hero">
  <div><b class="{{TOT_CLS}}">{{TOT_NEW}}</b><small>合计盈亏 USDC</small></div>
  <div><b>{{TOT_TR}}</b><small>总交易笔数</small></div>
  <div><b>{{TOT_DAYS}} / {{ALL_DAYS}}</b><small>有信号天数 / 总交易日</small></div>
  <div><b class="down">{{TOT_HOLD}}</b><small>"一直做空"基准</small></div>
</div>

<div class="note">
<b>一句话结论：换成"收盘平仓"后，合计从 −92.25 变成 {{TOT_NEW}}，三个标的全都有改善，但依然远远跑输"什么都不看、一直拿着空单"（{{TOT_HOLD}}）。</b>
改善的来源很明确——原来"RSI 回落就平"把赢利单在一根 K 线内就砍掉了，现在让仓位在日内跑完，平均持仓从 2–5 根拉长到 5–9 根。
但真正的差距还在：这套规则只在 {{TOT_DAYS}} 个交易日里开了 {{TOT_TR}} 笔仓（占全部交易日的 {{IN_PCT}}），而中际那段 129 天跌了 67%，只在 10 天做空，等于把大部分跌幅让掉了。
</div>

<h2>策略定义</h2>
<div class="card">
<table class="big">
<tr><td>周期</td><td>30 分钟 K 线（A 股每日 8 根，港股 11 根）</td></tr>
<tr><td>指标</td><td>RSI(14)，Wilder 平滑，取 K 线收盘价</td></tr>
<tr><td>入场</td><td>RSI 由 ≤70 上穿 70 的那根 K 线收盘价做空（不做当日最后一根）</td></tr>
<tr><td><b>出场</b></td><td><b>当日最后一根 30 分钟 K 线的收盘价平仓，不留隔夜仓</b></td></tr>
<tr><td>仓位</td><td>每次 400 USDC 名义，不加杠杆，同时只持一笔，每日最多一笔</td></tr>
<tr><td>成本</td><td>不含手续费、滑点、融券利息；按收盘价理想成交</td></tr>
<tr><td>盈亏</td><td>400 ×（入场价 − 出场价）÷ 入场价，单位 USDC</td></tr>
</table>
</div>

<h2>三个标的的净值曲线</h2>
{{CARDS}}

<h2>横向对比</h2>
<div class="card"><div class="wrap">{{MULTI}}</div></div>

<h2>与旧规则（RSI 回落平仓）的 A/B</h2>
<div class="card scroll">
<table class="big">
<thead><tr><th>标的</th><th class="num">旧：RSI 回落平仓</th><th class="num">新：当日收盘平仓</th>
<th class="num">改善</th><th class="num">区间触发 / 收盘平</th><th class="num">一直做空</th></tr></thead>
<tbody>{{AB}}</tbody>
<tfoot><tr><td class="nm">合计</td>
<td class="num {{OLD_CLS}}">{{TOT_OLD}}</td><td class="num {{TOT_CLS}}">{{TOT_NEW}}</td>
<td class="num"><b>{{DELTA}}</b></td>
<td class="num {{ZONE_CLS}}">{{TOT_ZONE}}</td><td class="num">{{TOT_HOLD}}</td></tr></tfoot>
</table>
<p class="sub" style="margin:10px 0 0">同一份数据、同一个入场信号，只改出场规则。<b>三行全是正改善</b>，合计从 −92.25 抬到 {{TOT_NEW}}，说明问题确实在出场。"区间触发"一列是把入场放宽为"RSI 已在 70 以上就开空"（不必从下方上穿），中际因此多抓 4 次、翻身转正。</p>
</div>

<h2>关键指标</h2>
<div class="card scroll">
<table class="big">
<thead><tr><th>标的</th><th>区间</th><th class="num">次数</th><th class="num">胜率</th>
<th class="num">累计 U</th><th class="num">均盈 / 均亏</th><th class="num">盈亏比</th>
<th class="num">平均持仓</th><th class="num">一直做空</th></tr></thead>
<tbody>{{ROWS}}</tbody></table>
</div>

<h2>超买阈值敏感性（出场固定为收盘平）</h2>
<div class="card scroll">
<table class="big">
<thead><tr><th>标的</th><th class="num">RSI 65</th><th class="num">RSI 70</th>
<th class="num">RSI 75</th><th class="num">RSI 80</th></tr></thead>
<tbody>{{SENS}}</tbody></table>
<p class="sub" style="margin:10px 0 0">单元格为累计盈亏与交易笔数。<b>阈值越高，笔数越少、单笔越极端</b>：宇树在 80 档只剩 4 笔却仍是 −19.28，说明它的问题不是"筛得不够严"，而是这段行情本身在涨。</p>
</div>

<h2>为什么还是跑输基准</h2>
<div class="card">
<ul>
<li><b>信号太稀疏。</b>三个标的合计 %d 笔交易，摊在 %d 个交易日里，中际 129 个交易日只做了 10 天。原因是下跌行情里 RSI 很少上到 70——它掉在 30 附近。所以"超买做空"天然只覆盖反弹日，把趋势段全错过了。</li>
<li><b>400 USDC 固定名义，等于越跌仓位越"重"。</b>股价从 1286 跌到 417 的过程中，同样的 400 USDC 在 1286 时只对应 0.31 股，在 417 时对应 0.96 股——后半段的波动被放大两倍，而前半段的趋势被缩小。</li>
<li><b>日内平仓放弃了隔夜跳空。</b>中际 11-27 那笔，11:30 空在 466.58，收盘 516.15，单笔亏 42.50——那天是反弹日，如果扛到第二天反而会赚。收盘平仓是"截断利润也截断亏损"，对错各半，统计上只是把分布压窄了。</li>
<li><b>宇树的问题最根本：它是唯一在窗口内整体上涨的标的。</b>区间内一直做空能赚 87.60（因为从 898 跌到 700 附近），但它中间从 450 涨回 834，所有超买信号都出现在这段反弹里，10 笔亏 6 笔。方向对了、节奏全错。</li>
</ul>
</div>

<h2>如果要继续改</h2>
<div class="card">
<ul>
<li><b>加趋势过滤，这是最值得试的一步。</b>只在收盘价低于 60 日均线时接受做空信号。中际和宇树的大部分亏损单都出现在均线上方的反弹段，这一条能直接砍掉。</li>
<li><b>把固定名义改成固定风险。</b>按 400 USDC 反推股数会让高位轻、低位重。改成"每笔最多亏 5 USDC"倒推名义，波动大的标的自动缩小仓位。</li>
<li><b>允许过夜，用 2N 或前一日低点做止损。</b>日内平仓抹掉了趋势收益，而趋势恰恰是这三个标的唯一稳定的东西。</li>
</ul>
</div>

<h2>数据与局限</h2>
<div class="note">
<ul style="margin:0">
<li><b>窗口长度差很多</b>：中际 129 个交易日、宇树 73 个、智谱只有 23。智谱的 +88.39 建立在 4 笔交易上，统计上没有意义。</li>
<li><b>宇树 2026-08-19 至 08-25 上市前 5 日不设涨跌幅</b>，首日 1100 → 898，这段波动不代表常态。</li>
<li><b>做空可行性差别很大</b>：中际是两融标的但券源紧张；宇树上市首日即可融券但券源极少；智谱须在港股可沽空名单内，且有提价规则。本回测是统计检验，不代表可执行。</li>
<li>数据来自新浪财经（A 股）与东方财富（港股）30 分钟 K 线，前复权；港股半小时数据仅能取到 2026-11-05 之后。</li>
</ul>
</div>

<p class="foot">脚本：backtest/run_daily.py ｜ 结果：backtest/result_daily.json ｜ 生成时间 2026-12-07<br>
本页为量化统计与风险识别，不构成投资建议。市场有风险，决策需独立判断。</p>
</div></body></html>
"""

TOK = {
    "TOT_CLS": cls(tot_new), "TOT_NEW": "%+.2f" % tot_new,
    "TOT_TR": str(tot_tr), "TOT_DAYS": str(tot_days),
    "ALL_DAYS": str(sum(D[k]["stats"]["days"] for k in D)),
    "TOT_HOLD": "%+.2f" % tot_hold,
    "IN_PCT": "%.0f%%" % (tot_days / sum(D[k]["stats"]["days"] for k in D) * 100),
    "OLD_CLS": cls(tot_old), "TOT_OLD": "%+.2f" % tot_old,
    "DELTA": "%+.2f" % (tot_new - tot_old),
    "ZONE_CLS": cls(tot_zone), "TOT_ZONE": "%+.2f" % tot_zone,
}
for k, v in TOK.items():
    html = html.replace("{{%s}}" % k, v)

html = (html.replace("{{CARDS}}", "".join(cards))
            .replace("{{MULTI}}", multi_chart(all_series))
            .replace("{{ROWS}}", "".join(rows))
            .replace("{{SENS}}", sens_html)
            .replace("{{AB}}", ab_html))

path = os.path.join(HERE, "backtest-daily.html")
open(path, "w", encoding="utf-8").write(html)
print("wrote", path, len(html), "bytes | 新规则合计 %+.2f | 旧 %+.2f | 区间 %+.2f | 基准 %+.2f"
      % (tot_new, tot_old, tot_zone, tot_hold))
