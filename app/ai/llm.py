"""Minimal OpenAI Chat Completions client (standard library only)."""
import json
import os
import re
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DEFAULT_BASE_URL = "https://api.openai.com/v1"


def api_url():
    """Read at call time: .env.local is loaded after this module is imported."""
    return (os.environ.get("OPENAI_BASE_URL") or DEFAULT_BASE_URL).rstrip("/") + "/chat/completions"


def load_env_file(path=os.path.join(ROOT, ".env.local")):
    """Read KEY=VALUE lines into os.environ without overriding variables that are already set."""
    if not os.path.exists(path):
        return
    with open(path, encoding="utf-8") as f:
        for line in f:
            m = re.match(r"\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$", line)
            if m and m.group(1) not in os.environ:
                os.environ[m.group(1)] = m.group(2).strip().strip('"').strip("'")


class AIUnavailable(Exception):
    pass


class BadJSON(AIUnavailable):
    """The model answered, but not with valid JSON. Callers may retry with the parse error."""


class LLM(object):
    def __init__(self, model=None):
        load_env_file()
        self.key = os.environ.get("OPENAI_API_KEY") or ""
        self.url = api_url()
        self.model = model or os.environ.get("O4_AI_MODEL") or os.environ.get("OPENAI_MODEL") or "gpt-5.4-mini"
        self._extra = {"reasoning_effort": "low"}
        self.disabled = ""

    @property
    def available(self):
        return bool(self.key) and not self.disabled

    def json_call(self, system, user, purpose, calls, timeout=90):
        """Ask for a JSON object. Appends {called_at, model, purpose, raw_output} to `calls`."""
        if not self.key:
            raise AIUnavailable("OPENAI_API_KEY is not set")
        body = {"model": self.model,
                "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}]}
        if not getattr(self, "_no_response_format", False):
            body["response_format"] = {"type": "json_object"}
        body.update(self._extra)
        last = None
        for attempt in range(3):
            called_at = datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")
            req = urllib.request.Request(self.url, data=json.dumps(body).encode("utf-8"),
                                         headers={"Authorization": "Bearer " + self.key,
                                                  "Content-Type": "application/json"})
            try:
                with urllib.request.urlopen(req, timeout=timeout) as r:
                    resp = json.load(r)
            except urllib.error.HTTPError as e:
                detail = e.read().decode("utf-8", "replace")[:400]
                if e.code == 400 and "reasoning_effort" in detail and "reasoning_effort" in body:
                    body.pop("reasoning_effort")
                    self._extra = {}
                    continue
                if e.code == 400 and "response_format" in detail and "response_format" in body:
                    # Some OpenAI-compatible endpoints reject {"type": "json_object"}; the prompt already
                    # asks for JSON and the reply is parsed below, so retry without the field.
                    body.pop("response_format")
                    self._no_response_format = True
                    continue
                last = "HTTP %d: %s" % (e.code, detail)
                if "insufficient_quota" in detail or "credit_balance" in detail or e.code in (401, 403):
                    self.disabled = "AI 账户不可用（额度用完或 key 无效）"
                    raise AIUnavailable(self.disabled)
                if e.code in (429, 500, 502, 503, 504):
                    time.sleep(1.5 * (attempt + 1))
                    continue
                raise AIUnavailable(last)
            except (urllib.error.URLError, TimeoutError, OSError) as e:
                last = str(e)
                time.sleep(1.0 * (attempt + 1))
                continue
            raw = resp["choices"][0]["message"]["content"] or ""
            calls.append({"called_at": called_at, "model": resp.get("model", self.model), "purpose": purpose,
                          "raw_output": raw})
            try:
                return json.loads(raw)
            except ValueError:
                m = re.search(r"\{.*\}", raw, re.S)
                if not m:
                    raise BadJSON("model did not return JSON")
                try:
                    return json.loads(m.group(0))
                except ValueError as e:  # e.g. a missing comma; must not escape as a 500
                    raise BadJSON("invalid JSON: %s" % e)
        raise AIUnavailable(last or "AI call failed")
