#!/usr/bin/env python3
"""Offline tests for the code-side steps of the pipeline (no model calls).

Slots below are hand-written stand-ins for what the extractor should return; they test precheck,
defaults, assumptions, validation, change ops and reuse localisation. They are NOT eval outputs.
"""
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

from app.ai.pipeline import Pipeline, refresh_assumption_values  # noqa: E402
from app.core import configkit as ck  # noqa: E402


class NoLLM(object):
    model = "offline-test"
    available = False

    def json_call(self, *a, **k):
        from app.ai.llm import AIUnavailable
        raise AIUnavailable("offline test")


G01 = {"sites": [{"region": "MENA"}], "gameplay": "wheel", "event": "年末大促", "locales": ["ar", "en"], "default_locale": None,
       "timezone": None, "start": {"date": "2026-11-20", "time": None}, "end": {"date": "2026-12-05", "time": None},
       "per_user_draws": 3, "draws_scope": "whole", "per_user_wins": 1, "wins_unlimited": False, "tier_count": 4,
       "tier_order": "explicit", "gameplay_rules": {},
       "tiers": [{"label": "50 美元券", "reward_type": "coupon", "value": 50, "currency": "USD"},
                 {"label": "15 美元券", "reward_type": "coupon", "value": 15, "currency": "USD"},
                 {"label": "免邮", "reward_type": "free_shipping", "value": 1},
                 {"label": "100 积分", "reward_type": "points", "value": 100}]}
G03 = {"sites": [{"region": "US"}], "gameplay": "scratch", "event": "黑五", "locales": None, "timezone": "America/New_York",
       "start": {"date": "2026-11-27", "time": "00:00:00"}, "end": {"date": "2026-11-30", "time": None},
       "per_user_draws": 2, "draws_scope": "daily", "per_user_wins": 1, "wins_unlimited": False, "tier_count": 3,
       "tier_order": "explicit", "gameplay_rules": {},
       "tiers": [{"reward_type": "coupon", "value": 50, "stock_total": 100}, {"reward_type": "coupon", "value": 10, "stock_total": 500},
                 {"reward_type": "free_shipping", "value": 1, "stock_total": 2000}]}
X01 = {"sites": [{"region": "DE"}], "gameplay": "wheel", "event": "双12", "per_user_draws": 3,
       "start": {"date": "2026-12-10"}, "end": {"date": "2026-12-12"}, "tier_count": 3,
       "tiers": [{"label": "头奖", "probability": 0.6}, {"label": "二等奖", "probability": 0.3}, {"label": "三等奖", "probability": 0.2}]}
X02 = {"sites": [{"region": "CA"}, {"region": "FR"}], "gameplay": "wheel", "event": "黑五", "locales": ["fr", "en"],
       "per_user_draws": 3, "tiers": []}


def show(name, cfg):
    v = ck.validate(cfg)
    print("== %s  ok=%s errors=%s" % (name, v["ok"], [e["message"] for e in v["errors"]]))
    print("   warnings:", [w["message"] for w in v["warnings"]])
    print("   tw:", cfg["time_window"])
    print("   limits:", cfg["limits"], "rules:", cfg["gameplay_rules"])
    for t in cfg["tiers"]:
        print("   tier:", t["prize_id"], t["probability"], t["stock_total"], t["reward"])
    for a in cfg["assumptions"]:
        print("   assume: %-26s = %s" % (a["path"], a["value"]))
    print("   minimal:", json.dumps(ck.to_minimal(cfg))[:160])


def main():
    pl = Pipeline(NoLLM())
    failures = 0
    for name, slots in (("G01", G01), ("G03", G03)):
        st, issues, qs, regions = pl.precheck(slots)
        assert st is None, (name, issues)
        cfg = pl.build_config("test", slots, regions[0])
        pl._merge_copy(cfg, {})
        pl._finish(cfg, [])
        show(name, cfg)
        print(ck.rule_summary_zh(cfg))
    for name, slots, want in (("X01", X01, "blocked"), ("X02", X02, "clarification_required")):
        st, issues, qs, regions = pl.precheck(slots)
        print("== %s -> %s" % (name, st))
        for i in issues:
            print("   issue:", i)
        for q in qs:
            print("   ask:", q)
        if st != want:
            failures += 1
            print("   !! expected", want)
    # change ops + assumption sync (M01-style)
    slots = dict(G01)
    cfg = pl.build_config("test", slots, "MENA")
    pl._merge_copy(cfg, {})
    pl._finish(cfg, [])
    new, applied, errs = ck.apply_ops(cfg, [{"op": "increase", "path": "tiers[0].stock_total", "by": 30}])
    refresh_assumption_values(new)
    ch = ck.diff(cfg, new)
    print("== M01-style diff:", ch)
    print("   risk:", ck.classify_risk(ch))
    assert new["tiers"][0]["stock_total"] == cfg["tiers"][0]["stock_total"] + 30
    bad = dict(cfg, tiers=[dict(t) for t in cfg["tiers"]])
    bad["tiers"][0]["probability"] = 0.9
    print("== probability sum check:", [e["message"] for e in ck.validate(bad)["errors"]][:2])
    copy_bad = json.loads(json.dumps(cfg))
    copy_bad["copy"] = {"en": {"title": "Spin and win $500 guaranteed!"}}
    print("== copy check:", [e["message"] for e in ck.check_copy(copy_bad)])
    failures += rule_mode_eval(pl)
    print("FAILURES:", failures)
    return failures


def rule_mode_eval(pl):
    """Console rule mode (no AI) over the official create inputs: status, validation, copy check."""
    path = os.path.join(ROOT, "O4_一键小游戏_资料包", "06_需求评测集", "inputs.json")
    if not os.path.exists(path):
        return 0
    with open(path, encoding="utf-8") as f:
        items = json.load(f)
    fails = 0
    print("== rule mode over official create inputs")
    for it in items:
        if it["task_id"][0] not in "GX":
            continue
        res = pl.create(it["input_text"])
        want = {"X01": "blocked", "X02": "clarification_required"}.get(it["task_id"], "generated")
        cfg = res.get("config")
        bad = res["status"] != want or (cfg and (not res["validation"]["passed"] or ck.check_copy(cfg)))
        fails += bool(bad)
        line = "%s %s %s" % ("!!" if bad else "ok", it["task_id"], res["status"])
        if cfg:
            line += " | %s %s %s | %s | %s" % (cfg["region"], cfg["gameplay"], cfg["locales"], cfg["limits"],
                                             [(t["reward"]["type"], t["reward"]["value"], t["stock_total"], t["probability"]) for t in cfg["tiers"]])
            line += " | %s~%s rules=%s" % (cfg["time_window"]["start"], cfg["time_window"]["end"], cfg["gameplay_rules"])
            if bad:
                line += " | errors=%s copy=%s" % (res["validation"]["errors"], ck.check_copy(cfg))
        print("  " + line)
    return fails


if __name__ == "__main__":
    sys.exit(main())
