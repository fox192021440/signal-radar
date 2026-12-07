# -*- coding: utf-8 -*-
"""30分钟RSI超买做空 + 单笔止损（当日停手）+ 当日收盘平仓"""
import json, os, time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, "bars_cache.json")
NOTIONAL = 400.0
RSI_N = 14
OB = 70.0
STOP_U = 10.0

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
            time.sleep(1.5)
        raise


def sina(symbol):
    u = ("https://quotes.sina.cn/cn/api/json_v2.php/CN_MarketDataService.getKLineData"
         "?symbol=%s&scale=30&ma=no&datalen=1023" % symbol)
    raw = json.loads(get(u))
    return [{"t": k["day"][:16], "o": float(k["open"]), "c": float(k["close"]),
             "h": float(k["high"]), "l": float(k["low"])} for k in raw]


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
    res = [None] * len(closes)
    if len(closes) <= n:
        return res
    g = l = 0.0
    for i in range(1, n + 1):
        ch = closes[i] - closes[i - 1]
        g += max(ch, 0.0)
        l += max(-ch, 0.0)
    ag, al = g / n, l / n
    res[n] = 100.0 if al == 0 else 100 - 100 / (1 + ag / al)
    for i in range(n + 1, len(closes)):
        ch = closes[i] - closes[i - 1]
        ag = (ag * (n - 1) + max(ch, 0.0)) / n
        al = (al * (n - 1) + max(-ch, 0.0)) / n
        res[i] = 100.0 if al == 0 else 100 - 100 / (1 + ag / al)
    return res


def day_flags(bars):
    f = [False] * len(bars)
    for i in range(len(bars)):
        if i == len(bars) - 1 or bars[i + 1]["t"][:10] != bars[i]["t"][:10]:
            f[i] = True
    return f


def backtest(bars, stop_u=None, ob=OB, notional=NOTIONAL):
    """stop_u: 单笔止损金额（USDC）。触发后当日不再入场。"""
    closes = [b["c"] for b in bars]
    r = rsi(closes)
    last = day_flags(bars)
    trades, equity = [], []
    realized = 0.0
    pos = None
    blocked = set()          # 触发止损后停手的日期

    def pnl(entry, px):
        return (entry - px) / entry * notional

    for i, b in enumerate(bars):
        cur = r[i]
        prev = r[i - 1] if i > 0 else None
        day = b["t"][:10]

        if pos is not None:
            stop_px = pos["entry"] * (1 + stop_u / notional) if stop_u else None
            # 1) 盘中止损：用最高价判断，成交价取 max(开盘价, 止损价) 更保守
            if stop_px is not None and b["h"] >= stop_px:
                fill = max(stop_px, b["o"])
                p = pnl(pos["entry"], fill)
                realized += p
                trades.append({"in_t": pos["t"], "in_p": pos["entry"], "out_t": b["t"], "out_p": fill,
                               "pnl": p, "bars": i - pos["idx"] + 1, "day": day, "why": "止损",
                               "rsi_in": pos["rsi"]})
                pos = None
                blocked.add(day)
            # 2) 当日收盘平仓
            elif last[i]:
                p = pnl(pos["entry"], b["c"])
                realized += p
                trades.append({"in_t": pos["t"], "in_p": pos["entry"], "out_t": b["t"], "out_p": b["c"],
                               "pnl": p, "bars": i - pos["idx"] + 1, "day": day, "why": "收盘",
                               "rsi_in": pos["rsi"]})
                pos = None

        if pos is None and not last[i] and day not in blocked \
                and cur is not None and prev is not None and prev <= ob < cur:
            pos = {"entry": b["c"], "idx": i, "t": b["t"], "rsi": cur}

        unreal = 0.0 if pos is None else pnl(pos["entry"], b["c"])
        equity.append({"t": b["t"], "eq": realized + unreal, "rsi": cur, "px": b["c"]})

    open_pos = None
    if pos is not None:
        open_pos = {"pnl": pnl(pos["entry"], bars[-1]["c"]), "t": pos["t"], "entry": pos["entry"]}
    return {"trades": trades, "equity": equity, "realized": realized, "open": open_pos}


def stats(res, bars, label):
    tr = res["trades"]
    wins = [t["pnl"] for t in tr if t["pnl"] > 0]
    eq = [e["eq"] for e in res["equity"]]
    peak, mdd = -1e9, 0.0
    for v in eq:
        peak = max(peak, v)
        mdd = min(mdd, v - peak)
    total = res["realized"] + (res["open"]["pnl"] if res["open"] else 0.0)
    stops = [t for t in tr if t.get("why") == "止损"]
    return {
        "label": label, "bars": len(bars), "from": bars[0]["t"], "to": bars[-1]["t"],
        "days": len({b["t"][:10] for b in bars}),
        "trades": len(tr), "wins": len(wins), "win_rate": (len(wins) / len(tr) * 100) if tr else 0.0,
        "total": total, "realized": res["realized"],
        "avg": (sum(t["pnl"] for t in tr) / len(tr)) if tr else 0.0,
        "best": max([t["pnl"] for t in tr], default=0.0),
        "worst": min([t["pnl"] for t in tr], default=0.0),
        "mdd": mdd, "stops": len(stops),
        "stop_rate": (len(stops) / len(tr) * 100) if tr else 0.0,
        "avg_hold": (sum(t["bars"] for t in tr) / len(tr)) if tr else 0.0,
        "avg_win": (sum(wins) / len(wins)) if wins else 0.0,
        "avg_loss": (sum(t["pnl"] for t in tr if t["pnl"] <= 0) / max(1, len(tr) - len(wins))),
        "hold_short": NOTIONAL * (bars[0]["c"] - bars[-1]["c"]) / bars[0]["c"],
        "in_days": len({t["day"] for t in tr}),
    }


def load_all():
    if os.path.exists(CACHE):
        d = json.load(open(CACHE, encoding="utf-8"))
        if all(len(v) > 100 for v in d.values()):
            return d
    specs = {"宇树科技": ("sina", "sh688836"), "智谱": ("hk", "116.02513"),
             "中际旭创": ("sina", "sz300308")}
    d = {}
    for name, (kind, arg) in specs.items():
        for k in range(6):
            try:
                bars = sina(arg) if kind == "sina" else em_hk(arg)
                bars = [b for b in bars if b["c"] > 0]
                if bars:
                    d[name] = bars
                    print(name, len(bars), "bars")
                    break
            except Exception as e:
                print("retry", name, k, e.__class__.__name__)
                time.sleep(2.5)
        time.sleep(0.4)
    json.dump(d, open(CACHE, "w", encoding="utf-8"))
    return d


def main():
    data = load_all()
    out = {}
    print("\n%-8s %-24s %-24s %-24s" % ("标的", "无止损(收盘平)", "止损10U(当日停)", "止损5U"))
    for name, bars in data.items():
        r0 = backtest(bars, stop_u=None)
        s0 = stats(r0, bars, name)
        r1 = backtest(bars, stop_u=STOP_U)
        s1 = stats(r1, bars, name)
        r5 = backtest(bars, stop_u=5.0)
        s5 = stats(r5, bars, name)
        print("%-8s %+8.2f (%2d笔 %.0f%%) %+8.2f (%2d笔 %.0f%% 止损%d) %+8.2f (%2d笔 %.0f%%)" % (
            name, s0["total"], s0["trades"], s0["win_rate"],
            s1["total"], s1["trades"], s1["win_rate"], s1["stops"],
            s5["total"], s5["trades"], s5["win_rate"]))

        out[name] = {"no_stop": {"stats": s0, "trades": r0["trades"], "equity": r0["equity"]},
                     "stop10": {"stats": s1, "trades": r1["trades"], "equity": r1["equity"]},
                     "sens": []}
        for su in (5, 10, 15, 20, 25, None):
            rr = backtest(bars, stop_u=su)
            ss = stats(rr, bars, name)
            out[name]["sens"].append({"stop": su, "total": ss["total"], "trades": ss["trades"],
                                      "win_rate": ss["win_rate"], "stops": ss["stops"],
                                      "mdd": ss["mdd"]})

    json.dump(out, open(os.path.join(HERE, "result_stop.json"), "w", encoding="utf-8"), ensure_ascii=False)
    print("\nwrote result_stop.json")


if __name__ == "__main__":
    main()
