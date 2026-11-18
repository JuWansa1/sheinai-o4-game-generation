#!/usr/bin/env python3
"""Run the 14 official requests through the system and write submission/eval_outputs, ai_log, stats_snapshots.

  python tools/run_eval.py [--only G01,M01] [--out submission]

G and X items go through the same pipeline the console uses. M items modify or reuse our own G outputs.
M02 ("in progress") runs end-to-end on a real server instance: import G07 with a window covering now,
>= 100 real draws, GET /api/stats, one-sentence modify -> confirm -> approve -> live publish, GET /api/stats.
"""
import argparse
import copy
import hashlib
import json
import os
import shutil
import sys
import tempfile
import threading
import urllib.request
from datetime import datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

from app.ai.llm import LLM  # noqa: E402
from app.ai.pipeline import Pipeline, refresh_assumption_values  # noqa: E402
from app.core import configkit as ck  # noqa: E402
from app.core.sites import local_iso  # noqa: E402

INPUTS = os.path.join(ROOT, "O4_一键小游戏_资料包", "06_需求评测集", "inputs.json")


def now_iso():
    return datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")


def dump(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    data = (json.dumps(obj, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    with open(path, "wb") as f:
        f.write(data)
    return hashlib.sha256(data).hexdigest()


def clean_config(cfg):
    return cfg


def write_item(out_dir, item, res, extra=None):
    tid = item["task_id"]
    status = res["status"]
    out = {"task_id": tid, "input_text": item["input_text"], "status": status}
    if item.get("base_task"):
        out["base_task"] = item["base_task"]
    if status in ("blocked", "clarification_required"):
        out["config"] = None
        out["issues"] = res.get("issues") or []
        out["questions"] = res.get("questions") or []
    elif status == "failed":
        out["config"] = None
    else:
        out["config"] = clean_config(res["config"])
    if status in ("modified", "reused"):
        out["changes"] = [{"path": c["path"], "before": c["before"], "after": c["after"]} for c in res.get("changes") or []]
    out["manual_edits"] = []
    out["log_ref"] = "ai_log/%s.json" % tid
    if extra:
        out.update(extra)
    sha = dump(os.path.join(out_dir, "eval_outputs", tid + ".json"), out)
    log = {"task_id": tid, "input_text": item["input_text"],
           "calls": [{"called_at": c["called_at"], "model": c["model"], "purpose": c.get("purpose"),
                      "raw_output": c["raw_output"]} for c in res.get("calls") or []],
           "validation": {"passed": bool(res.get("validation", {}).get("passed")),
                          "errors": res.get("validation", {}).get("errors") or [],
                          "warnings": res.get("validation", {}).get("warnings") or []},
           "notes": res.get("notes") or [],
           "output_file": "eval_outputs/%s.json" % tid, "output_sha256": sha}
    dump(os.path.join(out_dir, "ai_log", tid + ".json"), log)
    v = res.get("validation", {})
    print("%-4s %-24s passed=%s errors=%d warnings=%d" % (tid, status, v.get("passed"), len(v.get("errors") or []),
                                                          len(v.get("warnings") or [])))
    for e in (v.get("errors") or [])[:6]:
        print("       error:", e)
    return out


def load_base(out_dir, tid):
    with open(os.path.join(out_dir, "eval_outputs", tid + ".json"), encoding="utf-8") as f:
        return json.load(f)["config"]


# ---------------------------------------------------------------------------- M02 on a live server
def http(base, method, path, body=None):
    req = urllib.request.Request(base + path, method=method,
                                 data=json.dumps(body).encode("utf-8") if body is not None else None,
                                 headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=180) as r:
            return r.status, json.load(r)
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read().decode("utf-8") or "{}")


def run_in_progress(out_dir, item, base_cfg):
    from app.server import make_server
    data_dir = tempfile.mkdtemp(prefix="o4_m02_")
    srv = make_server("127.0.0.1", 0, data_dir)
    port = srv.server_address[1]
    th = threading.Thread(target=srv.serve_forever, daemon=True)
    th.start()
    base = "http://127.0.0.1:%d" % port
    try:
        live = copy.deepcopy(base_cfg)
        tz = live["time_window"]["timezone"]
        today = datetime.now(timezone.utc).date()
        live["time_window"]["start"] = local_iso((today - timedelta(days=1)).isoformat(), "00:00:00", tz)
        live["time_window"]["end"] = local_iso((today + timedelta(days=2)).isoformat(), "23:59:59", tz)
        refresh_assumption_values(live)
        st, d = http(base, "POST", "/api/console/import", {"config": live, "note": "M02 快照：G07 配置（时间窗口临时覆盖当前时间）"})
        st, d = http(base, "POST", "/api/console/drafts/%s/submit" % d["id"], {"confirm": True})
        st, d = http(base, "POST", "/api/console/drafts/%s/approve" % d["id"], {"approver": "eval-runner"})
        assert d.get("state") == "published", d
        aid = live["activity_id"]
        ok = 0
        for i in range(130):
            s, r = http(base, "POST", "/api/draw", {"user_id": "m02_user_%03d" % i, "activity_id": aid, "request_id": "r%03d" % i})
            ok += s == 200
        s, before = http(base, "GET", "/api/stats?activity_id=" + aid)
        before_snap = {"task_id": item["task_id"], "taken_at": now_iso(), "stats": before}
        s, d = http(base, "POST", "/api/console/modify", {"activity_id": aid, "text": item["input_text"]})
        res = d["result"]
        s2, d2 = http(base, "POST", "/api/console/drafts/%s/submit" % d["id"], {"confirm": True})
        if d2.get("state") == "pending_approval":
            s2, d2 = http(base, "POST", "/api/console/drafts/%s/approve" % d["id"], {"approver": "eval-runner"})
        s, after = http(base, "GET", "/api/stats?activity_id=" + aid)
        after_snap = {"task_id": item["task_id"], "taken_at": now_iso(), "stats": after}
        s, me = http(base, "GET", "/api/me?activity_id=%s&user_id=m02_user_000" % aid)
        dump(os.path.join(out_dir, "stats_snapshots", item["task_id"] + "_before.json"), before_snap)
        dump(os.path.join(out_dir, "stats_snapshots", item["task_id"] + "_after.json"), after_snap)
        print("     M02 live: %d successful draws; published=%s; user m02_user_000 remaining after change=%s" % (
            ok, d2.get("state"), me.get("remaining_chances")))
        new, applied, errs = ck.apply_ops(base_cfg, res.get("ops") or [])
        refresh_assumption_values(new)
        v = ck.validate(new)
        out = dict(res, config=new, changes=ck.diff(base_cfg, new),
                   validation={"passed": v["ok"] and not errs, "errors": [e["message"] for e in errs + v["errors"]],
                               "warnings": [w["message"] for w in v["warnings"]]},
                   notes=(res.get("notes") or []) + [
                       "活动进行中修改在真实服务上执行：导入 G07（时间窗口临时覆盖当前时间）→ %d 次成功参与 → 快照 → 一句话修改 → 二次确认 → 审批 → 热更新发布 → 快照；"
                       "输出的 config 是把同一份改动清单应用到 G07 原配置的结果（时间窗口保持 G07 原值）" % ok])
        return out
    finally:
        srv.shutdown()
        srv.server_close()
        if srv.app.engine.journal:
            srv.app.engine.journal.flush()
            srv.app.engine.journal.conn.close()
        shutil.rmtree(data_dir, ignore_errors=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--inputs", default=INPUTS)
    ap.add_argument("--out", default=os.path.join(ROOT, "submission"))
    ap.add_argument("--only", default="")
    a = ap.parse_args()
    with open(a.inputs, encoding="utf-8") as f:
        items = json.load(f)
    only = {x.strip() for x in a.only.split(",") if x.strip()}
    pl = Pipeline(LLM())
    print("model:", pl.llm.model, "| AI available:", pl.use_ai)
    if not pl.use_ai:
        sys.exit("Eval outputs must come from a real AI run; set OPENAI_API_KEY (the console's rule mode is not used here).")
    for item in items:
        tid = item["task_id"]
        if only and tid not in only:
            continue
        text = item["input_text"]
        if tid[0] in "GX":
            res = pl.create(text)
        elif item.get("in_progress"):
            res = run_in_progress(a.out, item, load_base(a.out, item["base_task"]))
        else:
            base = load_base(a.out, item["base_task"])
            pre = []
            kind = pl.route(text, pre)
            res = pl.reuse(base, text) if kind == "reuse" else pl.modify(base, text)
            res["calls"] = pre + (res.get("calls") or [])
        write_item(a.out, item, res)


if __name__ == "__main__":
    main()
