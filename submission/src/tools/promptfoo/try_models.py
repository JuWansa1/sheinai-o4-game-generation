"""Try several model names for one provider and report which ones the key can call.
Usage: python3 tools/promptfoo/try_models.py qwen [model ...]"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import run_promptfoo as r  # noqa: E402

DEFAULTS = {"qwen": ["qwen3.8-flash", "qwen3.7-flash", "qwen3.7-plus", "qwen3.8-max", "qwen-plus", "qwen-turbo", "qwen-max"],
            "kimi": ["kimi-latest", "moonshot-v1-8k"], "deepseek": ["deepseek-chat"]}
name = (sys.argv[1] if len(sys.argv) > 1 else "qwen").lower()
models = sys.argv[2:] or DEFAULTS.get(name, [])
url = {p[0]: p[2] for p in r.PROVIDERS}[name]
env = r.env_file()
url = env.get("BENCH_%s_URL" % name.upper(), url)
key = env.get("BENCH_%s_KEY" % name.upper())
if not key:
    sys.exit(".env.local 里没有 BENCH_%s_KEY" % name.upper())
for m in models:
    ok, why = r.preflight(url, key, m)
    print("%-16s %s" % (m, "✓ 能用" if ok else "✗ " + why))
