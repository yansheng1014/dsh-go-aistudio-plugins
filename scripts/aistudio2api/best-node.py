#!/usr/bin/env python3
"""自动测速并选定 Google + GitHub 双通、低延迟、支持 AI Studio 地区的最优 mihomo 节点。"""
import concurrent.futures
import json
import os
import time
import urllib.parse
import urllib.request

DSH_HOME = os.environ.get("DSH_HOME") or os.path.join(os.path.expanduser("~"), ".dsh")
META_FILE = os.path.join(DSH_HOME, "agy-mihomo", "meta.json")
STATE_FILE = os.path.join(DSH_HOME, "agy-mihomo", "state.json")
PIN_FILE = os.path.join(DSH_HOME, "aistudio2api", "pinned-node.txt")
AUTH_DIR = os.path.join(DSH_HOME, "aistudio2api", "auth")
ENTRY_PROXY = os.environ.get("AGY_PROXY_ENTRY", "http://127.0.0.1:17890")
GROUP = "AGY代理"
LOCALE_MAP = {"JP": "ja-JP", "SG": "en-SG", "TW": "zh-TW", "US": "en-US"}


def main():
    meta = json.load(open(META_FILE, encoding="utf-8"))
    base = meta["controller"].rstrip("/")
    headers = {"Authorization": "Bearer " + meta["secret"]}

    # 先访问一次 17890 触发唤醒（如果 mihomo 处于休眠）
    opener = urllib.request.build_opener(
        urllib.request.ProxyHandler({"http": ENTRY_PROXY, "https": ENTRY_PROXY})
    )
    try:
        opener.open("https://www.gstatic.com/generate_204", timeout=4).read()
    except Exception:
        pass

    req = urllib.request.Request(
        f"{base}/proxies/{urllib.parse.quote(GROUP, safe='')}", headers=headers
    )
    all_nodes = json.loads(urllib.request.urlopen(req, timeout=5).read()).get("all", [])
    candidates = [
        n
        for n in all_nodes
        if any(k in n for k in ("日本", "新加坡", "台湾", "美国"))
        and not any(bad in n for bad in ("直连", "0.2倍率", "实验入口"))
    ]

    def test_delay(node):
        url = (
            f"{base}/proxies/{urllib.parse.quote(node, safe='')}/delay"
            f"?timeout=2500&url={urllib.parse.quote('https://www.gstatic.com/generate_204', safe='')}"
        )
        try:
            d = json.loads(
                urllib.request.urlopen(
                    urllib.request.Request(url, headers=headers), timeout=3.5
                ).read()
            )
            return (d.get("delay", 9999), node)
        except Exception:
            return (9999, node)

    with concurrent.futures.ThreadPoolExecutor(max_workers=10) as ex:
        top = [x for x in sorted(ex.map(test_delay, candidates)) if x[0] < 9999][:6]

    scored = []
    for g_delay, node in top:
        u = f"{base}/proxies/{urllib.parse.quote(GROUP, safe='')}"
        urllib.request.urlopen(
            urllib.request.Request(
                u,
                data=json.dumps({"name": node}).encode("utf-8"),
                headers={**headers, "Content-Type": "application/json"},
                method="PUT",
            ),
            timeout=3,
        ).read()
        try:
            opener.open("https://aistudio.google.com/prompts/new_chat", timeout=5).read(256)
            t0 = time.monotonic()
            opener.open(
                urllib.request.Request(
                    "https://api.github.com/zen", headers={"User-Agent": "dsh-probe"}
                ),
                timeout=5,
            ).read()
            gh_ms = int((time.monotonic() - t0) * 1000)
            info = json.loads(
                opener.open("https://ipinfo.io/json", timeout=5).read().decode("utf-8")
            )
            country = info.get("country", "")
            tz = info.get("timezone", "")
            if country in LOCALE_MAP:
                # 综合评分：Google 延迟权重更高，兼顾 GitHub 开发速度
                score = g_delay * 2 + gh_ms
                scored.append((score, g_delay, gh_ms, country, tz, node))
                print(f"OK   | score={score:4d} | g={g_delay:3d}ms gh={gh_ms:4d}ms | {country}/{tz} | {node}")
        except Exception:
            print(f"SKIP | g={g_delay:3d}ms | TLS/HTTPS 不稳定 | {node}")

    if not scored:
        raise SystemExit("未找到同时满足 Google 与 GitHub 稳定连通的节点")

    scored.sort()
    _, g_delay, gh_ms, country, tz, winner = scored[0]
    u = f"{base}/proxies/{urllib.parse.quote(GROUP, safe='')}"
    urllib.request.urlopen(
        urllib.request.Request(
            u,
            data=json.dumps({"name": winner}).encode("utf-8"),
            headers={**headers, "Content-Type": "application/json"},
            method="PUT",
        ),
        timeout=3,
    ).read()

    os.makedirs(os.path.dirname(PIN_FILE), exist_ok=True)
    open(PIN_FILE, "w", encoding="utf-8").write(winner + "\n")
    if os.path.exists(STATE_FILE):
        st = json.load(open(STATE_FILE, encoding="utf-8"))
        st["selected"] = winner
        json.dump(st, open(STATE_FILE, "w", encoding="utf-8"), ensure_ascii=False, indent=2)

    # 同步对齐所有已导入账户的 locale 与 timezone，降低封控风险
    if os.path.isdir(AUTH_DIR):
        for entry in os.listdir(AUTH_DIR):
            acc_path = os.path.join(AUTH_DIR, entry, "account.json")
            if os.path.isfile(acc_path):
                acc = json.load(open(acc_path, encoding="utf-8"))
                acc["timezone"] = tz
                acc["locale"] = LOCALE_MAP.get(country, "en-US")
                json.dump(acc, open(acc_path, "w", encoding="utf-8"), ensure_ascii=False, indent=2)

    print(f"SELECTED: {winner} (Google={g_delay}ms, GitHub={gh_ms}ms, {country}/{tz})")


if __name__ == "__main__":
    main()
