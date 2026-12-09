"""List the models a provider key can use. Usage: python3 tools/promptfoo/list_models.py doubao|qwen|kimi|deepseek|openai"""
import json
import sys
import urllib.error
import urllib.request

URLS = {"doubao": "https://ark.cn-beijing.volces.com/api/v3", "qwen": "https://dashscope.aliyuncs.com/compatible-mode/v1",
        "kimi": "https://api.moonshot.cn/v1", "deepseek": "https://api.deepseek.com/v1", "openai": "https://api.openai.com/v1"}
name = (sys.argv[1] if len(sys.argv) > 1 else "doubao").lower()
env = {}
for line in open(".env.local", encoding="utf-8"):
    if "=" in line and not line.lstrip().startswith("#"):
        k, v = line.split("=", 1)
        env[k.strip()] = v.strip().strip('"').strip("'")
key = env.get("BENCH_%s_KEY" % name.upper(), "")
if not key:
    sys.exit(".env.local 里没有 BENCH_%s_KEY" % name.upper())
url = env.get("BENCH_%s_URL" % name.upper(), URLS[name]).rstrip("/") + "/models"
try:
    data = json.load(urllib.request.urlopen(urllib.request.Request(url, headers={"Authorization": "Bearer " + key}), timeout=30))
except urllib.error.HTTPError as e:
    sys.exit("HTTP %d：%s" % (e.code, e.read().decode("utf-8", "replace")[:300]))
ids = sorted(m.get("id", "") for m in data.get("data", []))
print("\n".join(ids) if ids else data)
