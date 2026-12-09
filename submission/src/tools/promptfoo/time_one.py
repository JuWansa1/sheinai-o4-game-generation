"""Time one provider directly, without promptfoo: python3 tools/promptfoo/time_one.py deepseek [runs]
Sends the real quiz-bank prompt, measures wall-clock time per request, and checks the output with our own validator.
Keys come from .env.local (BENCH_<NAME>_KEY / _URL / _MODEL) and are never printed."""
import json
import os
import sys
import time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(os.path.dirname(HERE)))
from run_promptfoo import PROVIDERS, env_file  # noqa: E402
from app.ai.quizgen import BANK_SYSTEM, normalize, BankError  # noqa: E402

name = (sys.argv[1] if len(sys.argv) > 1 else "deepseek").lower()
runs = int(sys.argv[2]) if len(sys.argv) > 2 else 3
env = env_file()
row = [p for p in PROVIDERS if p[0] == name]
if not row:
    sys.exit("unknown provider %s" % name)
_, label, url, model = row[0]
up = name.upper()
key = env.get("BENCH_%s_KEY" % up)
url = env.get("BENCH_%s_URL" % up, url).rstrip("/") + "/chat/completions"
model = env.get("BENCH_%s_MODEL" % up) or model
if not key:
    sys.exit("no BENCH_%s_KEY in .env.local" % up)

print("%s  model=%s  endpoint=%s\n" % (label, model, url))
for theme, text in [("黑五", "美国站黑五做一个购物人格测试，答完 6 道题开盲盒"),
                    ("返校季", "美国站返校季做一个开学人格测试，答完 6 道题开盲盒")][:2]:
    for i in range(runs):
        # a nonce at the start of the user message rules out any server-side reply cache
        user = "[run %s-%d-%d]\nOperator request: %s\nOccasion: %s" % (theme, i, time.time_ns(), text, theme)
        body = json.dumps({"model": model, "max_tokens": 8192,
                           "messages": [{"role": "system", "content": BANK_SYSTEM}, {"role": "user", "content": user}]}).encode()
        req = urllib.request.Request(url, body, {"Content-Type": "application/json", "Authorization": "Bearer " + key})
        t0 = time.time()
        with urllib.request.urlopen(req, timeout=300) as r:
            resp = json.loads(r.read())
        dt = time.time() - t0
        out = resp["choices"][0]["message"]["content"] or ""
        n = (resp.get("usage") or {}).get("completion_tokens", 0)
        try:
            raw = out[out.index("{"): out.rindex("}") + 1]
            normalize(json.loads(raw), "t")
            ok = "结构通过"
        except (ValueError, BankError) as e:
            ok = "未通过：%s" % str(e)[:60]
        print("%s #%d  %.1fs  输出 %d tokens（%.0f tokens/s）  返回模型 %s  %s"
              % (theme, i + 1, dt, n, n / dt if dt else 0, resp.get("model"), ok))
