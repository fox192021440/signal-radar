# -*- coding: utf-8 -*-
"""30 分钟 RSI 超买做空回测：宇树科技 / 智谱 / 中际旭创"""
import json, os, sys, time
import urllib.request

OUT = os.path.dirname(os.path.abspath(__file__))
NOTIONAL = 400.0          # 每次做空名义 400 USDC
RSI_N = 14
OB = 70.0                 # 超买阈值
EXIT = 70.0               # 回落阈值

UA = {"User-Agent": "Mozilla/5.0", "Referer": "https://finance.sina.com.cn"}

def get(url):
    try:
        req = urllib.request.Request(url, headers=UA)
        with urllib.request.urlopen(req, timeout=25) as r:
            return r.read().decode("utf-8", "ignore")
    except Exception:
        import subprocess
        for _ in range(3):
            p = subprocess.run(["curl", "-s", "-m", "25", "-A", UA["User-Agent"], url],
                               capture_output=True, text=True, encoding="utf-8", errors="ignore")
            if p.stdout and p.stdout.strip():
                return p.stdout
            time.sleep(1.0)
        raise

def sina(symbol):
    u = ("https://quotes.sina.cn/cn/api/json_v2.php/CN_MarketDataService.getKLineData"
         "?symbol=%s&scale=30&ma=no&datalen=1023" % symbol)
    raw = json.loads(get(u))
    out = []
    for k in raw:
        out.append({"t": k["day"][:16], "c": float(k["close"]),
                    "o": float(k["open"]), "h": float(k["high"]), "l": float(k["low"])})
    return out

def em_hk(secid):
    u = ("https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=%s"
         "&fields1=f1,f2,f3&fields2=f51,f52,f53,f54,f55,f56&klt=30&fqt=1&beg=0&end=20500101&lmt=100000"
         % secid)
    d = json.loads(get(u))["data"]
    out = []
    for line in d["klines"]:
        p = line.split(",")
        out.append({"t": p[0][:16], "o": float(p[1]), "c": float(p[2]),
                    "h": float(p[3]), "l": float(p[4])})
    return out

def rsi(closes, n=RSI_N):
    """Wilder RSI，返回与 closes 等长的列表，前 n 个为 None"""
    res = [None] * len(closes)
    if len(closes) <= n:
        return res
    gains, losses = 0.0, 0.0
    for i in range(1, n + 1):
        ch = closes[i] - closes[i - 1]
        gains += max(ch, 0.0)
        losses += max(-ch, 0.0)
    ag, al = gains / n, losses / n
    res[n] = 100.0 if al == 0 else 100 - 100 / (1 + ag / al)
    for i in range(n + 1, len(closes)):
        ch = closes[i] - closes[i - 1]
        ag = (ag * (n - 1) + max(ch, 0.0)) / n
        al = (al * (n - 1) + max(-ch, 0.0)) / n
        res[i] = 100.0 if al == 0 else 100 - 100 / (1 + ag / al)
    return res

def backtest(bars, ob=OB, ex=EXIT, notional=NOTIONAL):
    closes = [b["c"] for b in bars]
    r = rsi(closes)
    trades, equity, daily = [], [], {}
    pos = None       # dict(entry, idx, t)
    realized = 0.0

    for i, b in enumerate(bars):
        cur = r[i]
        prev = r[i - 1] if i > 0 else None
        # 出场：持空且 RSI 回落到阈值下方
        if pos and cur is not None and cur < ex:
            pnl = notional * (pos["entry"] - b["c"]) / pos["entry"]
            realized += pnl
            trades.append({"in_t": pos["t"], "in_p": pos["entry"], "out_t": b["t"],
                           "out_p": b["c"], "pnl": pnl, "bars": i - pos["idx"]})
            pos = None
        # 入场：RSI 上穿超买线
        if pos is None and cur is not None and prev is not None and prev <= ob < cur:
            pos = {"entry": b["c"], "idx": i, "t": b["t"], "rsi": cur}
        unreal = 0.0 if not pos else notional * (pos["entry"] - b["c"]) / pos["entry"]
        eq = realized + unreal
        equity.append({"t": b["t"], "eq": eq, "rsi": cur, "px": b["c"]})
        daily[b["t"][:10]] = eq      # 同一日期不断覆盖，最后一天即当日收盘值

    open_pos = None
    if pos:
        open_pos = {"in_t": pos["t"], "in_p": pos["entry"], "out_t": bars[-1]["t"],
                    "out_p": bars[-1]["c"],
                    "pnl": notional * (pos["entry"] - bars[-1]["c"]) / pos["entry"],
                    "bars": len(bars) - 1 - pos["idx"], "open": True}
    return {"trades": trades, "equity": equity, "daily": daily,
            "realized": realized, "open": open_pos, "rsi": r}

def stats(res, bars, label):
    tr = res["trades"]
    wins = [t for t in tr if t["pnl"] > 0]
    losses = [t for t in tr if t["pnl"] <= 0]
    eq = [e["eq"] for e in res["equity"]]
    peak, mdd = -1e9, 0.0
    for v in eq:
        peak = max(peak, v)
        mdd = min(mdd, v - peak)
    tot = res["realized"] + (res["open"]["pnl"] if res["open"] else 0.0)
    hold = NOTIONAL * (bars[0]["c"] - bars[-1]["c"]) / bars[0]["c"]
    return {
        "label": label, "bars": len(bars), "from": bars[0]["t"], "to": bars[-1]["t"],
        "days": len({b["t"][:10] for b in bars}),
        "trades": len(tr), "wins": len(wins), "losses": len(losses),
        "win_rate": (len(wins) / len(tr) * 100) if tr else 0.0,
        "total": tot, "realized": res["realized"],
        "open_pnl": res["open"]["pnl"] if res["open"] else None,
        "avg": (sum(t["pnl"] for t in tr) / len(tr)) if tr else 0.0,
        "best": max([t["pnl"] for t in tr], default=0.0),
        "worst": min([t["pnl"] for t in tr], default=0.0),
        "mdd": mdd,
        "hold_short": hold,
        "avg_rsi_in": (sum(t["bars"] for t in tr) / len(tr)) if tr else 0.0,
    }

def main():
    specs = [
        ("宇树科技", "688836.SH", lambda: sina("sh688836")),
        ("智谱", "02513.HK", lambda: em_hk("116.02513")),
        ("中际旭创", "300308.SZ", lambda: sina("sz300308")),
    ]
    all_data = {}
    for name, code, fetch in specs:
        bars = fetch()
        bars = [b for b in bars if b["c"] > 0]
        res = backtest(bars)
        st = stats(res, bars, name)
        st["code"] = code
        all_data[name] = {"stats": st, "trades": res["trades"], "open": res["open"],
                          "equity": res["equity"], "daily": res["daily"]}
        print("%-8s %-11s bars=%-4d %s → %s  交易%d 累计%+.2fU 胜率%.0f%%"
              % (name, code, len(bars), st["from"], st["to"], st["trades"], st["total"], st["win_rate"]))
        # 参数敏感性
        for ob in (70, 75, 80):
            for ex in (70, 50):
                r2 = backtest(bars, ob=ob, ex=ex)
                s2 = stats(r2, bars, name)
                all_data[name].setdefault("sens", []).append(
                    {"ob": ob, "ex": ex, "total": s2["total"], "trades": s2["trades"],
                     "win_rate": s2["win_rate"]})
        time.sleep(0.4)

    with open(os.path.join(OUT, "result.json"), "w", encoding="utf-8") as f:
        json.dump(all_data, f, ensure_ascii=False)
    print("\nwrote result.json")

if __name__ == "__main__":
    main()
