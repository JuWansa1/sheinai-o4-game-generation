#!/usr/bin/env python3
"""Run the 14 official eval requests against several LLM providers and compare them.

Results go to model_bench/<provider>/ (same layout as submission/) plus model_bench/summary.md.
The official submission/ folder is never touched.

Keys are read from .env.local, one line per provider (only the providers you fill in are run):
  BENCH_OPENAI_KEY=...      BENCH_CLAUDE_KEY=...     BENCH_DEEPSEEK_KEY=...
  BENCH_KIMI_KEY=...        BENCH_QWEN_KEY=...       BENCH_DOUBAO_KEY=...
Optional overrides (use the model names your account actually has):
  BENCH_<NAME>_MODEL=...    BENCH_<NAME>_URL=...

Usage:
  python3 tools/bench_models.py                      # every provider that has a key
  python3 tools/bench_models.py --only deepseek,kimi
"""
import argparse
import datetime
import hashlib
import json
import os
import statistics
import subprocess
import sys
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HOME = os.path.expanduser("~")
PACK_CANDIDATES = [os.path.join(ROOT, "O4_一键小游戏_资料包"), os.path.join(HOME, "Downloads", "O4_一键小游戏_资料包")]

# name, label, default base URL, default model ("" = you must set BENCH_<NAME>_MODEL)
PROVIDERS = [
    ("openai", "OpenAI", "https://api.openai.com/v1", "gpt-5.4-mini"),
    ("claude", "Claude", "https://api.anthropic.com/v1", "claude-haiku-5-5"),
    ("deepseek", "DeepSeek", "https://api.deepseek.com/v1", "deepseek-chat"),
    ("kimi", "Kimi", "https://api.moonshot.cn/v1", ""),
    ("qwen", "通义千问", "https://dashscope.aliyuncs.com/compatible-mode/v1", ""),
    ("doubao", "豆包", "https://ark.cn-beijing.volces.com/api/v3", ""),
]
ORDER = ["G01", "G02", "G03", "G04", "G05", "G06", "G07", "G08", "M01", "M02", "M03", "M04", "X01", "X02"]
EXPECTED = {"M01": {"modified"}, "M02": {"modified"}, "M03": {"reused"}, "M04": {"reused"},
            "X01": {"blocked", "clarification_required"}, "X02": {"blocked", "clarification_required"}}
MIN_CALLS = {"G": 2, "M": 1, "X": 1}  # fewer real model calls than this means a step fell back to rules


def read_env_file(path):
    out = {}
    if os.path.exists(path):
        for line in open(path, encoding="utf-8"):
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                out[k.strip()] = v.strip().strip('"').strip("'")
    return out


def find(rel):
    for base in PACK_CANDIDATES:
        p = os.path.join(base, rel)
        if os.path.exists(p):
            return p
    return None


def child_env(base_url, key, model):
    env = dict(os.environ)
    for k in list(env):
        if k.startswith("OPENAI_") or k in ("O4_AI_MODEL", "O4_AI_MODE"):
            env.pop(k)
    env.update({"OPENAI_BASE_URL": base_url, "OPENAI_API_KEY": key, "O4_AI_MODEL": model, "OPENAI_MODEL": model})
    return env


def preflight(env):
    code = ("from app.ai.llm import LLM\n"
            "c=LLM()\n"
            "try:\n"
            "    r=c.json_call('Return a JSON object {\"ok\": true}.','hi','preflight',[])\n"
            "    print('OK' if isinstance(r,dict) else 'BAD')\n"
            "except Exception as e:\n"
            "    print('FAIL', str(e)[:160])\n")
    p = subprocess.run([sys.executable, "-c", code], cwd=ROOT, env=env, capture_output=True, text=True, timeout=120)
    return (p.stdout.strip() or p.stderr.strip()[-200:])


def analyse(out_dir, tid):
    o_path = os.path.join(out_dir, "eval_outputs", tid + ".json")
    l_path = os.path.join(out_dir, "ai_log", tid + ".json")
    if not (os.path.exists(o_path) and os.path.exists(l_path)):
        return {"status": "missing", "ok": False, "calls": 0, "retries": 0, "fallback": True, "models": []}
    o = json.load(open(o_path, encoding="utf-8"))
    log = json.load(open(l_path, encoding="utf-8"))
    calls = log.get("calls") or []
    sha_ok = hashlib.sha256(open(o_path, "rb").read()).hexdigest() == log.get("output_sha256")
    status = o.get("status")
    expected = EXPECTED.get(tid, {"generated"})
    fallback = len(calls) < MIN_CALLS[tid[0]]
    retries = sum(1 for c in calls if "retry" in str(c.get("purpose", "")))
    return {"status": status, "ok": status in expected and sha_ok and not fallback, "calls": len(calls),
            "retries": retries, "fallback": fallback, "sha_ok": sha_ok,
            "models": sorted({str(c.get("model")) for c in calls})}


def run_provider(name, label, url, key, model, inputs, check_tool, out_root):
    out_dir = os.path.join(out_root, name)
    os.makedirs(out_dir, exist_ok=True)
    env = child_env(url, key, model)
    print("\n== %s（%s）" % (label, model))
    pf = preflight(env)
    if not pf.startswith("OK"):
        print("   预检失败，跳过：%s" % pf)
        return {"name": name, "label": label, "model": model, "skipped": pf}
    rows = []
    for tid in ORDER:
        t0 = time.perf_counter()
        p = subprocess.run([sys.executable, os.path.join(ROOT, "tools", "run_eval.py"), "--only", tid,
                            "--out", out_dir, "--inputs", inputs], cwd=ROOT, env=env, capture_output=True, text=True,
                           timeout=600)
        secs = time.perf_counter() - t0
        r = analyse(out_dir, tid)
        r.update({"task": tid, "seconds": round(secs, 2), "exit": p.returncode})
        if p.returncode != 0:
            r["ok"] = False
            r["error"] = (p.stderr or p.stdout).strip()[-200:]
        rows.append(r)
        flag = "✓" if r["ok"] else ("规则兜底" if r["fallback"] else "✗")
        print("   %s  %-24s %6.1fs  调用 %d 次%s  %s" % (tid, r["status"], secs, r["calls"],
              "（重写 %d）" % r["retries"] if r["retries"] else "", flag))
    check = None
    if check_tool:
        c = subprocess.run([sys.executable, check_tool, "--eval-only", "--inputs", inputs, out_dir],
                           capture_output=True, text=True, timeout=300)
        check = (c.stdout.strip().splitlines() or ["(无输出)"])[-1]
        print("   官方自检：%s" % check)
    g = [r["seconds"] for r in rows if r["task"].startswith("G") and r["ok"]]
    return {"name": name, "label": label, "model": model, "rows": rows, "check": check,
            "passed": sum(r["ok"] for r in rows), "fallback": sum(r["fallback"] for r in rows),
            "retries": sum(r["retries"] for r in rows),
            "g_median": round(statistics.median(g), 1) if g else None,
            "g_max": round(max(g), 1) if g else None,
            "models_seen": sorted({m for r in rows for m in r["models"]})}


def write_summary(results, out_root):
    lines = ["# 多模型对比：14 条官方评测需求", "",
             "生成时间：%s。每条需求单独运行 tools/run_eval.py，耗时含程序启动（约 0.3 秒）。" %
             datetime.datetime.now().astimezone().isoformat(timespec="seconds"),
             "“符合预期”= 状态正确（G 生成 / M 修改或复用 / X 拦截或追问）、哈希一致、且每一步都真实调用了模型（未退回规则兜底）。", "",
             "| 模型 | 实际返回的模型名 | 符合预期 | 规则兜底 | 文案重写次数 | 生成类耗时中位数 | 生成类最慢 | 官方自检 |",
             "|---|---|---|---|---|---|---|---|"]
    for r in results:
        if r.get("skipped"):
            lines.append("| %s（%s） | — | 未运行：%s | | | | | |" % (r["label"], r["model"], r["skipped"]))
            continue
        lines.append("| %s（%s） | %s | %d / 14 | %d | %d | %s | %s | %s |" % (
            r["label"], r["model"], ", ".join(r["models_seen"]) or "—", r["passed"], r["fallback"], r["retries"],
            "%.1fs" % r["g_median"] if r["g_median"] else "—", "%.1fs" % r["g_max"] if r["g_max"] else "—",
            r["check"] or "—"))
    lines += ["", "## 逐条结果", ""]
    for r in results:
        if r.get("skipped"):
            continue
        lines.append("### %s（%s）" % (r["label"], r["model"]))
        lines.append("| 需求 | 状态 | 耗时 | 模型调用 | 结果 |")
        lines.append("|---|---|---|---|---|")
        for x in r["rows"]:
            res = "✓" if x["ok"] else ("规则兜底" if x["fallback"] else "✗ " + x.get("error", ""))
            lines.append("| %s | %s | %.1fs | %d | %s |" % (x["task"], x["status"], x["seconds"], x["calls"], res))
        lines.append("")
    path = os.path.join(out_root, "summary.md")
    open(path, "w", encoding="utf-8").write("\n".join(lines) + "\n")
    json.dump(results, open(os.path.join(out_root, "summary.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=2)
    return path


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", default="", help="逗号分隔：openai,claude,deepseek,kimi,qwen,doubao")
    ap.add_argument("--inputs", default=None)
    ap.add_argument("--out", default=os.path.join(ROOT, "model_bench"))
    a = ap.parse_args()
    inputs = a.inputs or find(os.path.join("06_需求评测集", "inputs.json"))
    if not inputs:
        sys.exit("找不到 inputs.json，请用 --inputs 指定")
    check_tool = find(os.path.join("04_本地工具", "submission_check.py"))
    env_file = read_env_file(os.path.join(ROOT, ".env.local"))
    only = {x.strip() for x in a.only.split(",") if x.strip()}
    results = []
    for name, label, url, model in PROVIDERS:
        if only and name not in only:
            continue
        up = name.upper()
        key = env_file.get("BENCH_%s_KEY" % up, "")
        model = env_file.get("BENCH_%s_MODEL" % up, model)
        url = env_file.get("BENCH_%s_URL" % up, url)
        if not key:
            print("\n== %s：.env.local 里没有 BENCH_%s_KEY，跳过" % (label, up))
            continue
        if not model:
            print("\n== %s：请在 .env.local 里写 BENCH_%s_MODEL=你账号可用的模型名，跳过" % (label, up))
            continue
        results.append(run_provider(name, label, url, key, model, inputs, check_tool, a.out))
    if results:
        print("\n对比表：%s" % write_summary(results, a.out))


if __name__ == "__main__":
    main()
