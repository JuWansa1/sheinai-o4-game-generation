#!/usr/bin/env python3
"""Build a promptfoo config from our real prompts and run it across every provider that has a key.

  python3 tools/promptfoo/run_promptfoo.py            # eval, then print a summary
  npx promptfoo@latest view                           # open the web report afterwards

Keys come from .env.local (BENCH_<NAME>_KEY / _MODEL / _URL, same as tools/bench_models.py).
The main OPENAI_* settings are used for Claude when BENCH_CLAUDE_KEY is empty. Keys are passed to
promptfoo through environment variables only; they are never written into the config file.
"""
import json
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, ROOT)
from app.ai.pipeline import EXTRACT_SYSTEM  # noqa: E402
from app.ai.quizgen import BANK_SYSTEM  # noqa: E402

PROVIDERS = [  # name, label, base URL, default model ("" = must be set in .env.local)
    ("openai", "OpenAI", "https://api.openai.com/v1", "gpt-5.4-mini"),
    ("claude", "Claude", "https://api.anthropic.com/v1", "claude-haiku-5-5"),
    ("deepseek", "DeepSeek", "https://api.deepseek.com/v1", "deepseek-chat"),
    ("kimi", "Kimi", "https://api.moonshot.cn/v1", ""),
    ("qwen", "通义千问", "https://dashscope.aliyuncs.com/compatible-mode/v1", ""),
    ("doubao", "豆包", "https://ark.cn-beijing.volces.com/api/v3", ""),
    ("glm", "智谱 GLM", "https://ark.cn-beijing.volces.com/api/v3", "glm-5-3-flash-260828"),
]
PACKS = [os.path.join(ROOT, "O4_一键小游戏_资料包"), os.path.expanduser("~/Downloads/O4_一键小游戏_资料包")]
PROMPT = '[{"role":"system","content":{{ system | dump }}},{"role":"user","content":{{ user | dump }}}]'


def preflight(url, key, model):
    import urllib.error
    import urllib.request
    lim = "max_completion_tokens" if "api.openai.com" in url else "max_tokens"
    body = json.dumps({"model": model, lim: 16, "messages": [{"role": "user", "content": "say ok"}]}).encode()
    req = urllib.request.Request(url.rstrip("/") + "/chat/completions", data=body,
                                 headers={"Authorization": "Bearer " + key, "Content-Type": "application/json"})
    try:
        urllib.request.urlopen(req, timeout=60).read()
        return True, ""
    except urllib.error.HTTPError as e:
        detail = e.read().decode("utf-8", "replace")
        hint = {401: "key 无效", 403: "没有该模型的权限（可能需要在控制台开通）", 404: "模型名不存在",
                429: "额度用完或被限流（检查余额）"}.get(e.code, "")
        return False, "HTTP %d %s %s" % (e.code, hint, detail[:120].replace("\n", " "))
    except Exception as e:
        return False, str(e)[:120]


def env_file():
    out = {}
    p = os.path.join(ROOT, ".env.local")
    if os.path.exists(p):
        for line in open(p, encoding="utf-8"):
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                out[k.strip()] = v.strip().strip('"').strip("'")
    return out


def inputs():
    if os.environ.get("PF_INPUTS"):
        d = json.load(open(os.environ["PF_INPUTS"], encoding="utf-8"))
        return {t["task_id"]: t for t in (d["tasks"] if isinstance(d, dict) else d)}
    for base in PACKS:
        p = os.path.join(base, "06_需求评测集", "inputs.json")
        if os.path.exists(p):
            d = json.load(open(p, encoding="utf-8"))
            return {t["task_id"]: t for t in (d["tasks"] if isinstance(d, dict) else d)}
    sys.exit("找不到 inputs.json")


def expected(tid):
    p = os.path.join(ROOT, "submission", "eval_outputs", tid + ".json")
    cfg = (json.load(open(p, encoding="utf-8")).get("config") or {}) if os.path.exists(p) else {}
    return cfg.get("region"), cfg.get("gameplay")


def iife(code):
    """promptfoo evaluates inline JS as one expression; wrap multi-statement checks in an IIFE."""
    return "(() => { %s })()" % code


def js_extract(region, gameplay):
    return iife("const m=String(output).match(/\\{[\\s\\S]*\\}/); if(!m) return {pass:false,score:0,reason:'没有返回 JSON'};"
            "let o; try{o=JSON.parse(m[0]);}catch(e){return {pass:false,score:0,reason:'JSON 解析失败'};}"
            "const regs=(o.sites||[]).map(s=>String((s||{}).region||'').toUpperCase());"
            "const okR=regs.includes(%s); const okG=String(o.gameplay||'')===%s;"
            "return {pass:okR&&okG,score:(okR+okG)/2,reason:'站点'+(okR?'对':'错('+regs.join(',')+')')+'，玩法'+(okG?'对':'错('+o.gameplay+')')};"
            % (json.dumps(region), json.dumps(gameplay)))


JS_X01 = iife("const m=String(output).match(/\\{[\\s\\S]*\\}/); if(!m) return false; let o; try{o=JSON.parse(m[0]);}catch(e){return false;}"
          "const s=(o.tiers||[]).reduce((a,t)=>a+(Number((t||{}).probability)||0),0);"
          "return {pass:s>1.0001,score:s>1.0001?1:0,reason:'抽到的概率合计 '+(s*100).toFixed(0)+'%（应识别出超过 100%）'};")
JS_X02 = iife("const m=String(output).match(/\\{[\\s\\S]*\\}/); if(!m) return false; let o; try{o=JSON.parse(m[0]);}catch(e){return false;}"
          "const n=new Set((o.sites||[]).map(s=>String((s||{}).region||''))).size;"
          "return {pass:n>=2,score:n>=2?1:0,reason:'抽到 '+n+' 个站点（应识别出同时点名 2 个）'};")


def main():
    env = env_file()
    run_env = dict(os.environ)
    run_env["PROMPTFOO_PYTHON"] = sys.executable  # python assertions import our own validator
    providers = []
    only = [x.strip().lower() for x in os.environ.get("PF_ONLY", "").split(",") if x.strip()]
    for name, label, url, model in PROVIDERS:
        up = name.upper()
        if only and name not in only:
            continue
        key = env.get("BENCH_%s_KEY" % up) or (env.get("OPENAI_API_KEY") if name == "claude" and "anthropic" in env.get("OPENAI_BASE_URL", "") else "")
        model = env.get("BENCH_%s_MODEL" % up) or (env.get("OPENAI_MODEL") if name == "claude" and not env.get("BENCH_CLAUDE_KEY") else "") or model
        url = env.get("BENCH_%s_URL" % up, url)
        if not key or not model:
            print("跳过 %s：%s" % (label, "没有 key" if not key else "没有模型名（BENCH_%s_MODEL）" % up))
            continue
        ok, why = preflight(url, key, model)
        if not ok:
            print("跳过 %s（%s）：预检失败，%s" % (label, model, why))
            continue
        var = "PF_%s_KEY" % up
        run_env[var] = key
        # showThinking=False: reasoning models (GLM, Doubao) would otherwise get "Thinking: ..." prepended to
        # the output, which the JSON assertions then parse. Our app reads message.content only, so this matches it.
        conf = {"apiBaseUrl": url, "apiKeyEnvar": var, "showThinking": False}
        if "api.openai.com" in url:
            conf["max_completion_tokens"] = 8192  # newer OpenAI models reject max_tokens and a custom temperature
        else:
            conf["max_tokens"] = 8192
            if model.lower().startswith("kimi"):
                conf["temperature"] = 1  # promptfoo defaults to 0, which Kimi on Ark rejects; app/ai/llm.py sends none
        providers.append({"id": "openai:chat:%s" % model, "label": "%s（%s）" % (label, model), "config": conf})
    if not providers:
        sys.exit("没有可用的模型：请在 .env.local 里填 BENCH_<NAME>_KEY")

    tasks = inputs()
    tests = []
    for tid in ["G01", "G02", "G03", "G04", "G05", "G06", "G07", "G08"]:
        region, gameplay = expected(tid)
        tests.append({"description": "解析 %s" % tid,
                      "vars": {"system": EXTRACT_SYSTEM, "user": "需求：" + tasks[tid]["input_text"]},
                      "assert": [{"type": "javascript", "value": js_extract(region, gameplay)}]})
    tests.append({"description": "解析 X01（概率超 100%）", "vars": {"system": EXTRACT_SYSTEM, "user": "需求：" + tasks["X01"]["input_text"]},
                  "assert": [{"type": "javascript", "value": JS_X01}]})
    tests.append({"description": "解析 X02（点名两个站点）", "vars": {"system": EXTRACT_SYSTEM, "user": "需求：" + tasks["X02"]["input_text"]},
                  "assert": [{"type": "javascript", "value": JS_X02}]})
    for theme, text in [("黑五", "美国站黑五做一个购物人格测试，答完 6 道题开盲盒"),
                        ("返校季", "美国站返校季做一个开学人格测试，答完 6 道题开盲盒")]:
        tests.append({"description": "现写题库：%s" % theme,
                      "vars": {"system": BANK_SYSTEM, "user": "Operator request: %s\nOccasion: %s" % (text, theme)},
                      "assert": [{"type": "python", "value": "file://" + os.path.join(HERE, "assert_bank.py")},
                                 {"type": "latency", "threshold": 60000}]})

    cfg = {"description": "O4 多模型对比：需求解析 + 题库生成（真实系统提示词）",
           "prompts": [PROMPT], "providers": providers, "tests": tests,
           }
    cfg_path = os.path.join(HERE, "promptfooconfig.json")
    json.dump(cfg, open(cfg_path, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
    out_json = os.path.join(HERE, "results.json")
    out_html = os.path.join(HERE, "report.html")
    print("模型：%s\n用例：%d 条 × %d 个模型\n" % ("、".join(p["label"] for p in providers), len(tests), len(providers)))
    cmd = ["npx", "-y", "promptfoo@latest", "eval", "-c", cfg_path, "-o", out_json, "-o", out_html, "-j", "4", "--no-cache"]  # no cache: latency must be measured, not replayed
    rc = subprocess.call(cmd, cwd=HERE, env=run_env)
    if os.path.exists(out_json):
        summarize(out_json)
        print("\n网页版报告：%s  （或运行 npx promptfoo@latest view）" % out_html)
    sys.exit(0 if rc in (0, 100) else rc)


def summarize(path):
    data = json.load(open(path, encoding="utf-8"))
    rows = (data.get("results") or {}).get("results") or []
    by = {}
    for r in rows:
        label = ((r.get("provider") or {}).get("label")) or (r.get("provider") or {}).get("id")
        b = by.setdefault(label, {"n": 0, "ok": 0, "lat": [], "parse": [0, 0], "bank": [0, 0]})
        b["n"] += 1
        ok = bool(r.get("success"))
        b["ok"] += ok
        if r.get("latencyMs") is not None:
            b["lat"].append(r["latencyMs"])
        k = "bank" if "题库" in str((r.get("testCase") or {}).get("description", "")) else "parse"
        if k == "bank":  # count structure separately from the 60 s latency limit
            comps = ((r.get("gradingResult") or {}).get("componentResults")) or []
            ok_struct = bool(comps) and all(c.get("pass") for c in comps if (c.get("assertion") or {}).get("type") != "latency")
            b.setdefault("bank_struct", 0)
            b["bank_struct"] += ok_struct
        b[k][0] += ok
        b[k][1] += 1
    print("\n| 模型 | 总通过 | 需求解析 | 题库生成（结构 / 含 60s 时限） | 延迟中位数 |\n|---|---|---|---|---|")
    for label, b in by.items():
        lat = sorted(b["lat"])
        med = (lat[len(lat) // 2] / 1000.0) if lat else 0
        print("| %s | %d/%d | %d/%d | %d / %d（共 %d） | %.1fs |" % (label, b["ok"], b["n"], b["parse"][0], b["parse"][1],
              b.get("bank_struct", 0), b["bank"][0], b["bank"][1], med))


if __name__ == "__main__":
    main()
