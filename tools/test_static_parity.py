#!/usr/bin/env python3
"""Compares the Python pipeline with the browser port used by the static build.

The static build (docs/) re-implements the server-side algorithms in JS so the pages can run
with no backend. Data, word lists and prompts are dumped out of the Python modules at build
time, but the algorithms themselves are hand-ported, so they can drift. This runs both on the
same inputs, in rules mode (no model calls on either side), and diffs the results field by field.

    python3 tools/build_static.py && python3 tools/test_static_parity.py

Needs node (only for this test; the site itself needs nothing). Skips with a message if node
or docs/ is missing.
"""
import json
import os
import shutil
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

from datetime import datetime  # noqa: E402

from app.ai import offline  # noqa: E402
from app.ai.llm import AIUnavailable  # noqa: E402
from app.ai.pipeline import Pipeline  # noqa: E402
from app import seed  # noqa: E402
from app.core.engine import Runtime, parse_runtime_config  # noqa: E402


class NoLLM(object):
    """Both sides run with no key, so every step takes its rules path."""
    model = "offline-parity"
    available = False

    def json_call(self, *a, **k):
        raise AIUnavailable("parity test")


SENTENCES = [
    "给美国站做一个黑五购物人格测试，6 道题测完抽盲盒，11 月 27 日到 11 月 30 日，每人每天 2 次，"
    "一等奖 50 美元券 100 份，二等奖 10 美元券 500 份，三等奖免邮 2000 份",
    "美国站黑五刮刮卡，11 月 27 日零点开始，到 11 月 30 日结束，每人每天 2 次，"
    "头奖 50 美元券 100 份，二等奖 10 美元券 500 份，三等奖免邮券 2000 份",
    "澳大利亚站年中清仓转盘，6 月 15 日到 6 月 20 日，每人一共 3 次机会，"
    "一等奖 100 澳元券 50 份，二等奖 20 澳元券 300 份，三等奖 500 积分 2000 份",
    "墨西哥站返校季做一个惊喜盲盒，每人每天可以开 2 个，8 月 1 日到 8 月 15 日，"
    "头奖 500 比索券 100 份，二等奖免邮 1000 份",
    "德国站双 12 转盘，12 月 10 日到 12 月 14 日，每人每天 1 次，整场最多中 1 次，"
    "一等奖 30 欧元券 80 份，二等奖 5 欧元券 600 份",
    "加拿大和法国站一起做黑五转盘，法语和英语，每人每天 2 次，奖品一模一样",
    "给美国站做一个黑五购物人格测试，12月15日到12月25日，每人每天2次，"
    "一等奖满99减20美元券20份，二等奖免邮券500份",
    "美国站做一个转盘，头奖 60%，二等奖 30%，三等奖 20%",
]
CURRENCY = ["USD", "USD", "AUD", "MXN", "EUR", "CAD", "USD", "USD"]
LOCALE = [None, "en", "en", "es", "en", "en", None, "en"]

MODIFY = ["头奖库存追加 30 份", "每人参与次数改为 3 次", "活动延长到 12 月 28 日",
          "二等奖概率改为 10%", "头奖面值改成 30 美元", "下线三等奖"]
REUSE = ["复制一份给英国站用于新年倒计时，12 月 26 日到 12 月 31 日，伦敦时间",
         "复制到澳大利亚站，币种换成澳元，时间保持不变"]

def engine_config(aid, **over):
    """A tiny activity with no randomness left in it: tier 0 at p=1 always wins, p=0 never does."""
    cfg = {"activity_id": aid, "region": "US", "gameplay": "wheel",
           "time_window": {"start": "2026-12-01T00:00:00-05:00", "end": "2026-12-31T23:59:59-05:00",
                           "timezone": "America/New_York"},
           "limits": {"per_user_draws": 3, "per_user_wins": None, "reset_period": "daily"},
           "gameplay_rules": {"share_bonus_draws": 1},
           "tiers": [{"prize_id": "T1", "probability": 1.0, "stock_total": 2,
                      "reward": {"type": "coupon", "value": 10, "currency": "USD"}}]}
    cfg.update(over)
    return cfg


D1 = "2026-12-10T15:00:00Z"      # 10:00 in New York
D1b = "2026-12-10T22:00:00Z"     # same New York day
D2 = "2026-12-11T15:00:00Z"      # next New York day
BEFORE = "2026-11-01T15:00:00Z"
AFTER = "2027-01-15T15:00:00Z"

ENGINE_CASES = [
    ("stock runs out, never substitutes", engine_config("p_stock"),
     [["draw", "u1", "a", D1], ["draw", "u1", "b", D1], ["draw", "u1", "c", D1],
      ["stats"], ["me", "u1", D1]]),
    ("per-user win cap", engine_config("p_cap", limits={"per_user_draws": 3, "per_user_wins": 1,
                                                        "reset_period": "daily"}),
     [["draw", "u1", "a", D1], ["draw", "u1", "b", D1], ["draw", "u1", "c", D1], ["me", "u1", D1]]),
    ("out of chances", engine_config("p_chances"),
     [["draw", "u1", "a", D1], ["draw", "u1", "b", D1], ["draw", "u1", "c", D1],
      ["draw", "u1", "d", D1], ["me", "u1", D1]]),
    ("same request_id is replayed, not redrawn", engine_config("p_idem"),
     [["draw", "u1", "same", D1], ["draw", "u1", "same", D1], ["draw", "u1", "same", D1b],
      ["me", "u1", D1], ["stats"]]),
    ("daily reset in the activity's timezone", engine_config("p_daily"),
     [["draw", "u1", "a", D1], ["draw", "u1", "b", D1], ["draw", "u1", "c", D1b],
      ["me", "u1", D1b], ["draw", "u1", "d", D2], ["me", "u1", D2]]),
    ("whole-event chances do not reset", engine_config(
        "p_whole", limits={"per_user_draws": 2, "per_user_wins": None, "reset_period": "none"}),
     [["draw", "u1", "a", D1], ["draw", "u1", "b", D1], ["draw", "u1", "c", D2], ["me", "u1", D2]]),
    ("window not open", engine_config("p_window"),
     [["window", BEFORE], ["draw", "u1", "a", BEFORE], ["window", AFTER],
      ["draw", "u1", "b", AFTER], ["window", D1]]),
    ("bonus chance, granted once", engine_config("p_bonus"),
     [["draw", "u1", "a", D1], ["draw", "u1", "b", D1], ["draw", "u1", "c", D1],
      ["draw", "u1", "d", D1], ["bonus", "u1", "share", D1], ["bonus", "u1", "share", D1],
      ["draw", "u1", "e", D1], ["me", "u1", D1]]),
    ("no prize configured at all", engine_config(
        "p_none", tiers=[{"prize_id": "T1", "probability": 0.0, "stock_total": 100,
                          "reward": {"type": "coupon", "value": 10, "currency": "USD"}}]),
     [["draw", "u1", "a", D1], ["me", "u1", D1], ["stats"]]),
]


def run_engine_py(config, script):
    rt = Runtime(parse_runtime_config(config))
    log = []
    for step in script:
        kind, args = step[0], step[1:]
        if kind == "draw":
            uid, rid, at = args
            status, body = rt.draw(uid, rid, datetime.fromisoformat(at.replace("Z", "+00:00")))
            log.append({"step": kind, "status": status, "body": body})
        elif kind == "me":
            log.append({"step": kind, "body": rt.me(args[0], datetime.fromisoformat(args[1].replace("Z", "+00:00")))})
        elif kind == "bonus":
            uid, bkind, at = args
            granted, remaining = rt.grant_bonus(uid, bkind, datetime.fromisoformat(at.replace("Z", "+00:00")))
            log.append({"step": kind, "body": {"granted": granted, "remaining": remaining}})
        elif kind == "stats":
            log.append({"step": kind, "body": rt.stats()})
        elif kind == "window":
            log.append({"step": kind, "body": rt.window_status(datetime.fromisoformat(args[0].replace("Z", "+00:00")))})
        else:
            raise ValueError(kind)
    return log


def strip_times(log):
    """history timestamps are the same instant, spelled Python-style vs JS-style."""
    for entry in log:
        body = entry.get("body")
        if isinstance(body, dict):
            for h in body.get("history") or []:
                if "at" in h:
                    h["at"] = "<at>"
    return log


# Differences that are by design, blanked on both sides before diffing.
#   - quiz bank ids: sha1 in Python, FNV-1a in the browser (no sha1 without a crypto dependency).
#     The bank *content* is compared; only the id is masked.
MASK = ["gameplay_rules.quiz_bank", "meta.quiz_bank_id", "quiz_bank"]


def mask(obj):
    for path in MASK:
        cur = obj
        parts = path.split(".")
        for p in parts[:-1]:
            cur = cur.get(p) if isinstance(cur, dict) else None
            if cur is None:
                break
        if isinstance(cur, dict) and isinstance(cur.get(parts[-1]), str) and cur[parts[-1]].startswith("gen_"):
            cur[parts[-1]] = "gen_<id>"
    return obj


def trim(res):
    """Keep the parts both sides are supposed to agree on."""
    if not isinstance(res, dict):
        return res
    out = {k: json.loads(json.dumps(res.get(k)))
           for k in ("status", "mode", "issues", "questions", "notes", "slots", "ops", "changes") if k in res}
    if isinstance(out.get("slots"), dict):
        mask(out["slots"])
    cfg = res.get("config")
    if cfg is not None:
        out["config"] = mask(json.loads(json.dumps(cfg)))
    v = res.get("validation")
    if v is not None:
        out["validation"] = v
    return out


def walk(a, b, path, bad):
    if type(a) is not type(b) and not (isinstance(a, (int, float)) and isinstance(b, (int, float))):
        bad.append((path, repr(a)[:120], repr(b)[:120]))
        return
    if isinstance(a, dict):
        for k in sorted(set(a) | set(b)):
            if k not in a or k not in b:
                bad.append((path + "." + k, "<missing>" if k not in a else repr(a[k])[:120],
                            "<missing>" if k not in b else repr(b[k])[:120]))
            else:
                walk(a[k], b[k], path + "." + k, bad)
    elif isinstance(a, list):
        if len(a) != len(b):
            bad.append((path + ".length", len(a), len(b)))
            return
        for i, (x, y) in enumerate(zip(a, b)):
            walk(x, y, "%s[%d]" % (path, i), bad)
    elif a != b:
        bad.append((path, repr(a)[:120], repr(b)[:120]))


def main():
    if not shutil.which("node"):
        print("SKIP: node not found (needed only for this parity test)")
        return 0
    if not os.path.exists(os.path.join(ROOT, "docs", "data.js")):
        print("SKIP: docs/ not built -- run `python3 tools/build_static.py` first")
        return 0

    base = seed.demo_config()
    cases, pys, labels = [], [], []
    pl = Pipeline(NoLLM())

    for text in SENTENCES:
        cases.append({"op": "extract", "text": text})
        pys.append(offline.extract(text))
        labels.append("extract: " + text[:28])

    for text, cur, loc in zip(SENTENCES, CURRENCY, LOCALE):
        slots = dict(offline.extract(text), quiz_bank="ai")   # direction A, as the console sends it
        cases.append({"op": "create", "text": text, "currency": cur, "locale": loc, "slots": slots})
        pys.append(pl.create(text, slots=json.loads(json.dumps(slots)), currency=cur, locale=loc))
        labels.append("create: " + text[:28])

    for text in MODIFY:
        cases.append({"op": "modify", "base": base, "text": text})
        pys.append(pl.modify(json.loads(json.dumps(base)), text))
        labels.append("modify: " + text[:28])

    for text in REUSE:
        cases.append({"op": "reuse", "base": base, "text": text})
        pys.append(pl.reuse(json.loads(json.dumps(base)), text))
        labels.append("reuse: " + text[:28])

    for label, cfg, script in ENGINE_CASES:
        cases.append({"op": "engine", "config": cfg, "script": script})
        pys.append(run_engine_py(cfg, script))
        labels.append("engine: " + label)

    proc = subprocess.run(["node", os.path.join(ROOT, "tools", "parity_runner.mjs")],
                          input=json.dumps(cases, ensure_ascii=False).encode(),
                          stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if proc.returncode:
        print("node runner failed:\n" + proc.stderr.decode()[-2000:])
        return 1
    js = json.loads(proc.stdout.decode())

    failures = 0
    for label, p, j in zip(labels, pys, js):
        bad = []
        if label.startswith("engine: "):
            walk(strip_times(json.loads(json.dumps(p))), strip_times(j), "", bad)
        else:
            walk(trim(json.loads(json.dumps(p))), trim(j), "", bad)
        if bad:
            failures += 1
            print("FAIL %s" % label)
            for path, x, y in bad[:12]:
                print("   %-46s python=%s  js=%s" % (path, x, y))
            if len(bad) > 12:
                print("   ... %d more" % (len(bad) - 12))
        else:
            print("ok   %s" % label)
    print("\n%d cases, FAILURES: %d" % (len(labels), failures))
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
