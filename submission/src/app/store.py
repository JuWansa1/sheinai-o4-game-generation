"""Console storage: drafts, approvals and published versions (JSON file, single process)."""
import copy
import json
import os
import threading
import uuid
from datetime import datetime, timezone


def now_iso():
    return datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")


class Store(object):
    def __init__(self, path):
        self.path = path
        self.lock = threading.RLock()
        self.drafts = {}
        self.activities = {}
        if os.path.exists(path):
            try:
                with open(path, encoding="utf-8") as f:
                    data = json.load(f)
                self.drafts = data.get("drafts", {})
                self.activities = data.get("activities", {})
            except (OSError, ValueError):
                pass

    def save(self):
        with self.lock:
            tmp = self.path + ".tmp"
            os.makedirs(os.path.dirname(os.path.abspath(self.path)), exist_ok=True)
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump({"drafts": self.drafts, "activities": self.activities}, f, ensure_ascii=False, indent=1)
            os.replace(tmp, self.path)

    # -- drafts
    def add_draft(self, kind, text, result, base_activity=None, base_version=None):
        with self.lock:
            did = uuid.uuid4().hex[:10]
            res = copy.deepcopy(result)
            res.pop("check", None)
            by = ("（AI）" if res.get("calls") else "（规则模式，未调用 AI）") if kind in ("create", "modify", "reuse") else ""
            self.drafts[did] = {"id": did, "kind": kind, "text": text, "result": res, "base_activity": base_activity,
                                "base_version": base_version, "created_at": now_iso(), "state": "draft",
                                "approval": None, "history": [{"at": now_iso(), "event": "生成草稿" + by}]}
            self.save()
            return self.drafts[did]

    def draft(self, did):
        with self.lock:
            return self.drafts.get(did)

    def update_draft(self, did, **kw):
        with self.lock:
            d = self.drafts[did]
            event = kw.pop("event", None)
            d.update(kw)
            if event:
                d["history"].append({"at": now_iso(), "event": event})
            self.save()
            return d

    # -- activities
    def publish(self, cfg, note, changes=None, draft_id=None, approver=None):
        with self.lock:
            aid = cfg["activity_id"]
            a = self.activities.setdefault(aid, {"activity_id": aid, "versions": [], "live_version": None,
                                                 "created_at": now_iso()})
            v = len(a["versions"]) + 1
            a["versions"].append({"v": v, "config": copy.deepcopy(cfg), "published_at": now_iso(), "note": note,
                                  "changes": changes or [], "draft_id": draft_id, "approver": approver})
            a["live_version"] = v
            self.save()
            return v

    def activity(self, aid):
        with self.lock:
            return self.activities.get(aid)

    def live_config(self, aid):
        with self.lock:
            a = self.activities.get(aid)
            if not a or not a["live_version"]:
                return None
            return a["versions"][a["live_version"] - 1]["config"]

    def list(self):
        with self.lock:
            out = []
            for a in self.activities.values():
                cfg = a["versions"][a["live_version"] - 1]["config"] if a["live_version"] else {}
                out.append({"activity_id": a["activity_id"], "live_version": a["live_version"], "versions": len(a["versions"]),
                            "gameplay": cfg.get("gameplay"), "region": cfg.get("region"),
                            "title": ((cfg.get("copy") or {}).get("zh") or {}).get("title") or ((cfg.get("copy") or {}).get(cfg.get("default_locale")) or {}).get("title"),
                            "time_window": cfg.get("time_window"), "updated_at": a["versions"][-1]["published_at"],
                            "seed": len(a["versions"]) == 1 and a["versions"][0].get("note") == "示例活动（手写种子配置）"})
            return sorted(out, key=lambda x: x["updated_at"], reverse=True)
