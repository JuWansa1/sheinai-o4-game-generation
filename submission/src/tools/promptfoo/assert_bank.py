"""promptfoo python assertion: the quiz bank must pass our own normalize() structure check."""
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, ROOT)
from app.ai.quizgen import normalize, BankError  # noqa: E402


def get_assert(output, context):
    text = output if isinstance(output, str) else json.dumps(output, ensure_ascii=False)
    m = re.search(r"\{.*\}", text, re.S)
    if not m:
        return {"pass": False, "score": 0, "reason": "没有返回 JSON"}
    try:
        raw = json.loads(m.group(0))
    except ValueError as e:
        return {"pass": False, "score": 0, "reason": "JSON 解析失败：%s" % e}
    try:
        normalize(raw, "bench")
    except BankError as e:
        return {"pass": False, "score": 0, "reason": "结构校验未通过：%s" % e}
    except Exception as e:  # any crash in validation is a failure of the output, not of the harness
        return {"pass": False, "score": 0, "reason": "校验异常：%s" % e}
    return {"pass": True, "score": 1, "reason": "题库结构校验通过"}
