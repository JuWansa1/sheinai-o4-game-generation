#!/usr/bin/env python3
"""Time the operator console's generation step: one sentence -> previewable draft.

It calls the same two endpoints the console page calls when the operator clicks
"解析" and then "生成": /api/console/directions and /api/console/create.

Usage (server already running):
  python3 tools/time_generation.py                       # 8 G-type requests from the official set
  python3 tools/time_generation.py --base-url http://127.0.0.1:8000 --repeat 2
"""
import argparse
import json
import os
import statistics
import sys
import time
import urllib.error
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_INPUTS = os.path.join("O4_一键小游戏_资料包", "06_需求评测集", "inputs.json")


def post(base, path, body):
    req = urllib.request.Request(base + path, data=json.dumps(body).encode("utf-8"),
                                 headers={"Content-Type": "application/json"}, method="POST")
    t = time.perf_counter()
    try:
        with urllib.request.urlopen(req, timeout=180) as r:
            out = json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        raise RuntimeError("%s %s" % (e.code, e.read().decode("utf-8", "replace")[:200]))
    return out, time.perf_counter() - t


def get(base, path):
    with urllib.request.urlopen(base + path, timeout=30) as r:
        return json.loads(r.read().decode("utf-8"))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base-url", default="http://127.0.0.1:8000")
    ap.add_argument("--inputs", default=DEFAULT_INPUTS)
    ap.add_argument("--repeat", type=int, default=1)
    a = ap.parse_args()
    base = a.base_url.rstrip("/")

    try:
        health = get(base, "/api/console/health")
    except Exception as e:
        sys.exit("连不上服务 %s：%s（先运行 python run.py）" % (base, e))
    print("服务：%s   AI 模式：%s" % (base, json.dumps(health.get("ai", health.get("mode")), ensure_ascii=False)))

    data = json.load(open(a.inputs, encoding="utf-8"))
    tasks = data["tasks"] if isinstance(data, dict) else data
    tasks = [t for t in tasks if t["task_id"].startswith("G")]

    rows = []
    for rnd in range(a.repeat):
        for t in tasks:
            try:
                d, t1 = post(base, "/api/console/directions", {"text": t["input_text"]})
                dirs = [x for x in d.get("directions") or [] if x.get("implemented")]
                if not dirs:
                    print("%s  解析后没有可生成的方向，跳过" % t["task_id"])
                    continue
                x = dirs[0]
                cur, loc = d.get("currency") or {}, d.get("locale") or {}
                # 运营在页面上会手动补选；这里按第一个可选项代填，和页面行为一致
                body = {"session": d.get("session"), "gameplay": x.get("gameplay"), "bank": x.get("bank"), "budget": None,
                        "currency": cur.get("value") or (cur.get("options") or [None])[0],
                        "locale": loc.get("value") or (loc.get("options") or [None])[0]}
                _, t2 = post(base, "/api/console/create", body)
            except Exception as e:
                print("%s  出错：%s" % (t["task_id"], e))
                continue
            rows.append((t["task_id"], t1, t2, t1 + t2))
            print("%s  解析 %.2fs + 生成 %.2fs = %.2fs" % (t["task_id"], t1, t2, t1 + t2))

    if rows:
        tot = [r[3] for r in rows]
        print("-" * 48)
        print("共 %d 次   一句话到可预览草稿：中位数 %.2fs，最快 %.2fs，最慢 %.2fs"
              % (len(tot), statistics.median(tot), min(tot), max(tot)))
        print("其中 解析 中位数 %.2fs，生成 中位数 %.2fs"
              % (statistics.median(r[1] for r in rows), statistics.median(r[2] for r in rows)))


if __name__ == "__main__":
    main()
