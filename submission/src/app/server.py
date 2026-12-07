"""O4 server: unified prize API + player API + operator console API + static pages.

Run from the project root:  python run.py   (or: python -m app.server --port 8000)
"""
import argparse
import json
import mimetypes
import os
import re
import threading
import uuid
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

from .ai.llm import LLM, load_env_file
from .ai.pipeline import Pipeline
from .core import configkit as ck
from .core.engine import Engine
from .core.sites import ALLOWED_CURRENCIES, ALLOWED_LOCALES
from .seed import demo_config, extra_demo_configs
from .store import Store, now_iso

HERE = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.join(HERE, "web")
CONTENT = os.path.join(HERE, "content")
MAX_BODY = 256 * 1024
MAX_USER_ID = 128
EVENT_TYPES = {"view", "quiz_start", "quiz_done", "result_view", "share", "poster_save", "retake", "rules_open", "not_for_me", "relation"}


class PlayState(object):
    """Per-user gameplay progress that is not a draw (check-in days). Draws stay in the engine."""

    def __init__(self, path):
        self.path, self.lock = path, threading.Lock()
        try:
            with open(path, encoding="utf-8") as f:
                self.data = json.load(f)
        except (OSError, ValueError):
            self.data = {}

    def _save(self):
        tmp = self.path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(self.data, f, ensure_ascii=False)
        os.replace(tmp, self.path)

    def checkin_view(self, cfg, uid, today):
        rules = cfg.get("gameplay_rules") or {}
        need = int(rules.get("checkin_days_required") or 7)
        mode = rules.get("checkin_mode") or "consecutive"
        with self.lock:
            days = sorted(set(self.data.get("checkin", {}).get(cfg["activity_id"], {}).get(uid, [])))
        streak = 0
        if mode == "consecutive":
            d = today if today.isoformat() in days else today - timedelta(days=1)
            while d.isoformat() in days:
                streak += 1
                d -= timedelta(days=1)
        else:
            streak = len(days)
        return {"days": days, "count": streak, "required": need, "mode": mode, "today": today.isoformat(),
                "checked_today": today.isoformat() in days, "unlocked": streak >= need}

    def checkin(self, aid, uid, today, backfill=0):
        with self.lock:
            per = self.data.setdefault("checkin", {}).setdefault(aid, {})
            days = set(per.get(uid, []))
            for i in range(1, backfill + 1):
                days.add((today - timedelta(days=i)).isoformat())
            if not backfill:
                days.add(today.isoformat())
            per[uid] = sorted(days)[-60:]
            self._save()


def site_today(cfg):
    from .core.sites import tzinfo_for, parse_ts
    tw = cfg.get("time_window") or {}
    try:
        off = parse_ts(tw.get("start")).utcoffset()
    except (TypeError, ValueError):
        off = None
    return datetime.now(tzinfo_for(tw.get("timezone"), off)).date()


PATCHABLE = ("sites", "tiers", "start", "end", "timezone", "per_user_wins", "wins_unlimited", "per_user_draws", "draws_scope")


def merge_slots(slots, patch):
    out = json.loads(json.dumps(slots))
    for k in PATCHABLE:
        if k in patch:
            out[k] = patch[k]
    if "tiers" in patch:
        out["tier_count"] = len(patch["tiers"] or [])
        out["tier_order"] = "explicit"
    return out


def parse_view(pl, sid, sess):
    from .core.sites import SITES
    status, issues, questions, regions = pl.precheck(sess["slots"])
    sites = [{"region": r, "name_zh": v[0], "currency": v[2], "timezone": v[5],
              "locale": v[3] if v[3] in ALLOWED_LOCALES else None} for r, v in sorted(SITES.items())
             if v[2] in ALLOWED_CURRENCIES]
    return {"session": sid, "slots": sess["slots"], "directions": sess.get("dirs") or [],
            "currency": pl.currency_choice(sess["text"], sess["slots"], regions),
            "locale": pl.locale_choice(sess["slots"], regions),
            "precheck": {"status": status, "issues": issues, "questions": questions},
            "sites": sites}


class App(object):
    def __init__(self, data_dir):
        load_env_file()
        self.engine = Engine(os.path.join(data_dir, "engine.db"))
        self.store = Store(os.path.join(data_dir, "console.json"))
        self.pipeline = Pipeline(LLM())
        self.pipeline.bank_dir = os.path.join(data_dir, "banks")   # AI 按活动现写的题库，和活动数据放在一起
        self.sessions = {}
        self.reset_token = os.environ.get("O4_RESET_TOKEN") or None
        self.featured = None
        self.play = PlayState(os.path.join(data_dir, "play_state.json"))
        self.demo = os.environ.get("O4_DEMO", "1") != "0"
        self._bootstrap()

    def _bootstrap(self):
        if not self.store.activities:
            cfg = demo_config()
            self.store.publish(cfg, "示例活动（手写种子配置）")
        for cfg in extra_demo_configs():   # 每种玩法一场示例活动，缺了就补
            if not self.store.activity(cfg["activity_id"]):
                self.store.publish(cfg, "示例活动（手写种子配置）")
        # 示例活动的文案改过时：运营从没改过（只有种子那一个版本）的，就同步成最新文案。只动文案，不动奖品和库存
        changed = False
        for seed_cfg in [demo_config()] + extra_demo_configs():
            a = self.store.activity(seed_cfg["activity_id"])
            if a and len(a["versions"]) == 1 and a["versions"][0].get("note") == "示例活动（手写种子配置）":
                live = a["versions"][0]["config"]
                if live.get("copy") != seed_cfg["copy"]:
                    live["copy"] = seed_cfg["copy"]
                    changed = True
        if changed:
            self.store.save()
        for aid, a in self.store.activities.items():
            cfg = self.store.live_config(aid)
            if cfg and self.engine.get(aid) is None:
                self.engine.publish(cfg, make_current=self.engine.current_id is None)
        quiz = [x for x in self.store.list() if x["gameplay"] == "quiz"]
        self.featured = (quiz[-1] if quiz else (self.store.list() or [{}])[0]).get("activity_id")
        seed = "us_blackfriday_quiz_2026"
        if self.store.activity(seed):
            self.featured = seed

    def public_activity(self, aid=None, draft=None):
        preview = False
        if draft:
            d = self.store.draft(draft)
            if not d or not (d["result"].get("config")):
                return None
            cfg, preview = d["result"]["config"], True
            stats = None
        else:
            aid = aid or self.featured
            cfg = self.store.live_config(aid)
            if cfg is None:
                return None
            rt = self.engine.get(aid)
            stats = rt.stats() if rt else None
        issued = {t["prize_id"]: t["issued"] for t in (stats or {}).get("tiers", [])}
        now = datetime.now(timezone.utc)
        try:
            from .core.sites import parse_ts
            st, en = parse_ts(cfg["time_window"]["start"]), parse_ts(cfg["time_window"]["end"])
            status = "not_started" if now < st else ("ended" if now > en else "open")
        except (KeyError, ValueError):
            status = "open"
        tiers = []
        for t in cfg.get("tiers") or []:
            left = t["stock_total"] - issued.get(t["prize_id"], 0)
            tiers.append(dict(t, remaining=max(0, left)))
        out = dict(cfg, tiers=tiers)
        out["status"] = "open" if preview else status
        out["preview"] = preview
        out["server_time"] = now.isoformat()
        out["sold_out"] = all(t["remaining"] <= 0 for t in tiers) and not preview
        return out


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "O4/1.0"

    def log_message(self, fmt, *args):
        pass

    @property
    def app(self):
        return self.server.app

    # ------------------------------------------------------------------ io
    def send_json(self, status, obj):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def read_json(self):
        try:
            n = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            return None, "invalid Content-Length"
        if n < 0 or n > MAX_BODY:
            return None, "request body too large"
        raw = self.rfile.read(n) if n else b""
        try:
            return json.loads(raw.decode("utf-8")), None
        except (UnicodeDecodeError, ValueError):
            return None, "request body must be UTF-8 JSON"

    def send_file(self, path):
        if not os.path.isfile(path):
            return self.send_json(404, {"error": "not_found"})
        with open(path, "rb") as f:
            data = f.read()
        ctype = mimetypes.guess_type(path)[0] or "application/octet-stream"
        if ctype.startswith("text/") or ctype in ("application/javascript", "application/json"):
            ctype += "; charset=utf-8"
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(data)

    # ------------------------------------------------------------------ GET
    def do_GET(self):
        u = urlparse(self.path)
        p, q = u.path, {k: v[0] for k, v in parse_qs(u.query).items()}
        if p == "/api/stats":
            rt = self.app.engine.get(q.get("activity_id"))
            if rt is None:
                return self.send_json(404, {"error": "no_activity"})
            return self.send_json(200, rt.stats())
        if p == "/api/me":
            rt = self.app.engine.get(q.get("activity_id") or self.app.featured)
            uid = q.get("user_id") or ""
            if rt is None or not (1 <= len(uid) <= MAX_USER_ID):
                return self.send_json(400, {"error": "bad_request"})
            return self.send_json(200, rt.me(uid))
        if p == "/api/public/activity":
            a = self.app.public_activity(q.get("activity_id"), q.get("draft"))
            return self.send_json(200, a) if a else self.send_json(404, {"error": "no_activity"})
        if p == "/api/public/quizzes":
            out = []
            for a in self.app.store.list():
                if a["gameplay"] != "quiz":
                    continue
                cfg = self.app.store.live_config(a["activity_id"]) or {}
                out.append({"activity_id": a["activity_id"], "copy": {k: {"title": v.get("title")} for k, v in (cfg.get("copy") or {}).items()},
                            "default_locale": cfg.get("default_locale"), "time_window": cfg.get("time_window"),
                            "quiz_bank": (cfg.get("gameplay_rules") or {}).get("quiz_bank") or "bf_persona_v1",
                            "event_en": (cfg.get("meta") or {}).get("event_en")})
            out.sort(key=lambda x: (x["time_window"] or {}).get("start") or "", reverse=True)
            return self.send_json(200, {"quizzes": out})
        if p == "/api/checkin":
            cfg = self.app.store.live_config(q.get("activity_id") or "")
            uid = q.get("user_id") or ""
            if not cfg or cfg.get("gameplay") != "checkin" or not (1 <= len(uid) <= MAX_USER_ID):
                return self.send_json(400, {"error": "bad_request"})
            return self.send_json(200, self.app.play.checkin_view(cfg, uid, site_today(cfg)))
        if p == "/api/public/persona_stats":
            rt = self.app.engine.get(q.get("activity_id") or self.app.featured)
            ev = rt.events_snapshot() if rt else {}
            return self.send_json(200, {k.split(":", 1)[1]: v for k, v in ev.items() if k.startswith("persona:")})
        if p.startswith("/api/content/"):
            name = re.sub(r"[^a-z0-9_]", "", p.rsplit("/", 1)[-1])
            gen = os.path.join(self.app.pipeline.bank_dir, name + ".json")
            return self.send_file(gen if name.startswith("gen_") and os.path.exists(gen) else os.path.join(CONTENT, name + ".json"))
        if p == "/api/console/health":
            pl = self.app.pipeline
            return self.send_json(200, {"ai_available": pl.use_ai, "mode": pl.mode, "model": pl.llm.model if pl.use_ai else None,
                                        "featured": self.app.featured, "showcase": demo_config()["activity_id"]})
        if p == "/api/console/activities":
            return self.send_json(200, {"activities": self.app.store.list(), "featured": self.app.featured})
        m = re.match(r"^/api/console/activities/([\w\-]+)$", p)
        if m:
            return self.console_activity(m.group(1))
        m = re.match(r"^/api/console/drafts/(\w+)$", p)
        if m:
            d = self.app.store.draft(m.group(1))
            return self.send_json(200, self.draft_view(d)) if d else self.send_json(404, {"error": "no_draft"})
        if p in ("/", "/play", "/play/"):
            return self.send_file(os.path.join(WEB, "play.html"))
        if p in ("/console", "/console/"):
            return self.send_file(os.path.join(WEB, "console.html"))
        if p.startswith("/static/"):
            rel = os.path.normpath(p[len("/static/"):]).replace("\\", "/")
            if rel.startswith(".."):
                return self.send_json(404, {"error": "not_found"})
            return self.send_file(os.path.join(WEB, rel))
        self.send_json(404, {"error": "not_found"})

    # ------------------------------------------------------------------ POST
    def do_POST(self):
        p = urlparse(self.path).path
        body, err = self.read_json()
        if p == "/api/draw":
            if err or not isinstance(body, dict):
                return self.send_json(400, {"error": "bad_request", "message": err or "body must be a JSON object"})
            uid = body.get("user_id")
            if not isinstance(uid, str) or not (1 <= len(uid) <= MAX_USER_ID):
                return self.send_json(400, {"error": "bad_request", "message": "user_id must be a 1-128 character string"})
            rid = body.get("request_id")
            if rid is not None and (not isinstance(rid, str) or not (1 <= len(rid) <= 64)):
                return self.send_json(400, {"error": "bad_request", "message": "request_id must be a 1-64 character string"})
            rt = self.app.engine.get(body.get("activity_id") if isinstance(body.get("activity_id"), str) else None)
            if rt is None:
                return self.send_json(403, {"error": "activity_not_open", "message": "No activity is running"})
            gate = self.app.store.live_config(rt.conf["activity_id"])
            if gate and gate.get("gameplay") == "checkin" and (gate.get("activity_id") == rt.conf["activity_id"]):
                # 签到玩法：连续签到天数达标才开放抽奖。只对后台发布的签到活动生效，checker 用 /api/reset 装入的配置不受影响
                if not self.app.play.checkin_view(gate, uid, site_today(gate))["unlocked"]:
                    return self.send_json(403, {"error": "checkin_required", "message": "Check in for the required days first"})
            try:
                status, obj = rt.draw(uid, rid)
            except Exception:
                return self.send_json(500, {"error": "internal_error"})
            return self.send_json(status, obj)
        if p == "/api/reset":
            tok = self.app.reset_token
            if tok and self.headers.get("X-Reset-Token") != tok:
                return self.send_json(401, {"error": "unauthorized"})
            if err:
                return self.send_json(400, {"error": "bad_request", "message": err})
            try:
                rt = self.app.engine.reset(body)
            except ValueError as e:
                return self.send_json(400, {"error": "invalid_config", "message": str(e)})
            return self.send_json(200, {"ok": True, "activity_id": rt.conf["activity_id"]})
        if err:
            return self.send_json(400, {"error": "bad_request", "message": err})
        body = body if isinstance(body, dict) else {}
        if p == "/api/bonus":
            rt = self.app.engine.get(body.get("activity_id") or self.app.featured)
            uid = body.get("user_id")
            if rt is None or not isinstance(uid, str) or not (1 <= len(uid) <= MAX_USER_ID):
                return self.send_json(400, {"error": "bad_request"})
            granted, remaining = rt.grant_bonus(uid, str(body.get("kind") or ""))
            return self.send_json(200, {"granted": granted, "remaining_chances": remaining})
        if p == "/api/checkin":
            cfg = self.app.store.live_config(str(body.get("activity_id") or ""))
            uid = body.get("user_id")
            if not cfg or cfg.get("gameplay") != "checkin" or not isinstance(uid, str) or not (1 <= len(uid) <= MAX_USER_ID):
                return self.send_json(400, {"error": "bad_request"})
            today = site_today(cfg)
            back = body.get("demo_backfill")
            if back is not None:   # 演示用：补上前 N 天的签到，方便录屏；O4_DEMO=0 时关闭
                if not self.app.demo or not isinstance(back, int) or not (0 < back < 60):
                    return self.send_json(403, {"error": "demo_disabled"})
                self.app.play.checkin(cfg["activity_id"], uid, today, backfill=back)
            else:
                pub = self.app.public_activity(cfg["activity_id"])
                if pub and pub["status"] != "open":
                    return self.send_json(403, {"error": "activity_not_open"})
                self.app.play.checkin(cfg["activity_id"], uid, today)
            return self.send_json(200, self.app.play.checkin_view(cfg, uid, today))
        if p == "/api/events":
            rt = self.app.engine.get(body.get("activity_id") or self.app.featured)
            kind = str(body.get("type") or "")
            if rt is None or not (kind in EVENT_TYPES or re.match(r"^persona:[a-z_]{1,40}$", kind)):
                return self.send_json(400, {"error": "bad_event"})
            rt.record_event(kind)
            return self.send_json(200, {"ok": True})
        try:
            return self.console_post(p, body)
        except Exception as e:  # surface pipeline errors to the operator instead of a blank 500
            return self.send_json(500, {"error": "internal_error", "message": "%s: %s" % (type(e).__name__, e)})

    # ------------------------------------------------------------------ console
    def draft_view(self, d):
        res = d["result"]
        cfg = res.get("config")
        view = dict(d)
        if cfg:
            live = self.app.engine.get(cfg["activity_id"])
            view["rule_summary"] = ck.rule_summary_zh(cfg)
            view["cost"] = ck.cost_estimate(cfg)
            view["minimal"] = ck.to_minimal(cfg)
            view["live"] = bool(live and self.app.store.live_config(cfg["activity_id"]))
            view["live_stats"] = live.stats() if live else None
            check = ck.validate(cfg, live_stats=view["live_stats"] if view["live"] else None)
            view["check"] = check
        return view

    def console_activity(self, aid):
        a = self.app.store.activity(aid)
        if not a:
            return self.send_json(404, {"error": "no_activity"})
        cfg = self.app.store.live_config(aid)
        rt = self.app.engine.get(aid)
        stats = rt.stats() if rt else None
        events = rt.events_snapshot() if rt else {}
        issued_cost = {}
        tiers = {t["prize_id"]: t for t in cfg.get("tiers") or []}
        for t in (stats or {}).get("tiers", []):
            r = (tiers.get(t["prize_id"]) or {}).get("reward") or {}
            if r.get("type") == "coupon":
                issued_cost[r.get("currency")] = issued_cost.get(r.get("currency"), 0) + t["issued"] * r.get("value", 0)
        users = (stats or {}).get("unique_users") or 0
        views = events.get("result_view", 0)
        dash = {"stats": stats, "events": events,
                "share_rate": round(events.get("share", 0) / float(views), 4) if views else None,
                "issued_face_value": issued_cost,
                "cost_per_user": {k: round(v / float(users), 2) for k, v in issued_cost.items()} if users else {},
                "personas": {k.split(":", 1)[1]: v for k, v in events.items() if k.startswith("persona:")}}
        versions = []
        for v in a["versions"]:
            versions.append({k: v[k] for k in ("v", "published_at", "note", "changes", "draft_id", "approver")})
        return self.send_json(200, {"activity_id": aid, "config": cfg, "live_version": a["live_version"], "versions": versions,
                                    "rule_summary": ck.rule_summary_zh(cfg), "cost": ck.cost_estimate(cfg),
                                    "dashboard": dash, "minimal": ck.to_minimal(cfg),
                                    "window": rt.window_status() if rt else None,
                                    "featured": aid == self.app.featured})

    def console_post(self, p, body):
        app = self.app
        pl = app.pipeline
        if p == "/api/console/directions":
            text = (body.get("text") or "").strip()
            if not text:
                return self.send_json(400, {"error": "empty", "message": "请先输入一句话需求"})
            calls, box = [], {}

            def run_extract():
                try:
                    box["slots"] = pl.extract(text, calls)
                except Exception as e:
                    box["error"] = str(e)

            th = threading.Thread(target=run_extract)
            th.start()
            dcalls = []
            dirs = pl.directions(text, dcalls)
            th.join()
            if "error" in box:
                return self.send_json(503, {"error": "ai_unavailable", "message": "AI 服务暂时不可用：%s。发奖服务和已上线活动不受影响。" % box["error"]})
            sid = uuid.uuid4().hex[:10]
            app.sessions[sid] = {"text": text, "slots": box["slots"], "calls": calls + dcalls, "dirs": dirs}
            return self.send_json(200, parse_view(pl, sid, app.sessions[sid]))
        if p == "/api/console/recheck":
            # 运营在"补全信息"里直接改字段（站点、奖品、时间、中奖上限），不用回头重写整句需求
            sess = app.sessions.get(body.get("session") or "")
            if not sess:
                return self.send_json(400, {"error": "session_expired", "message": "解析结果已过期，请重新点一次“解析需求”"})
            sess["slots"] = merge_slots(sess["slots"], body.get("patch") or {})
            return self.send_json(200, parse_view(pl, body["session"], sess))
        if p == "/api/console/create":
            sess = app.sessions.get(body.get("session") or "")
            text = (body.get("text") or (sess or {}).get("text") or "").strip()
            if not text:
                return self.send_json(400, {"error": "empty", "message": "请先输入一句话需求"})
            budget = body.get("budget") if isinstance(body.get("budget"), (int, float)) else None
            currency = str(body.get("currency") or "").strip().upper()
            if currency not in ALLOWED_CURRENCIES:
                return self.send_json(400, {"error": "currency_required",
                                            "message": "请先在“我听懂的”里选择币种（网站支持的 %d 种之一）" % len(ALLOWED_CURRENCIES)})
            # 页面语言：测试导购的题库自带中英文，不受限；其他玩法必须选网站页面已支持的语言
            gp = body.get("gameplay") or ((sess or {}).get("slots") or {}).get("gameplay") or "quiz"  # 没说玩法时 build_config 默认测试导购
            locale = None
            if gp != "quiz":
                locale = str(body.get("locale") or "").strip().lower()
                if locale not in ALLOWED_LOCALES:
                    return self.send_json(400, {"error": "locale_required",
                                                "message": "请先在“我听懂的”里选择页面语言（目前支持：%s）" % "、".join(ALLOWED_LOCALES)})
            slots = None
            pre_calls = []
            if sess and not body.get("answers"):
                slots = json.loads(json.dumps(sess["slots"]))
                pre_calls = sess["calls"]
                if body.get("gameplay"):
                    slots["gameplay"] = body["gameplay"]
                if body.get("bank"):
                    slots["quiz_bank"] = body["bank"]
                if body.get("patch"):   # 一句话点名多个站点时，按站点拆成多场：每场带自己的站点
                    slots = merge_slots(slots, body["patch"])
            if body.get("answers"):
                text = text + "\n运营补充：" + body["answers"].strip()
            res = pl.create(text, budget=budget, slots=slots, currency=currency, locale=locale)
            res["calls"] = pre_calls + res.get("calls", [])
            d = app.store.add_draft("create", text, res)
            return self.send_json(200, self.draft_view(d))
        if p in ("/api/console/modify", "/api/console/reuse"):
            aid = body.get("activity_id")
            text = (body.get("text") or "").strip()
            base = app.store.live_config(aid)
            if base is None or not text:
                return self.send_json(400, {"error": "bad_request", "message": "需要选择活动并输入一句话"})
            a = app.store.activity(aid)
            if p.endswith("modify"):
                rt = app.engine.get(aid)
                live = bool(rt and rt.window_status() == "open" and rt.stats()["total_draws"] > 0)
                res = pl.modify(base, text, live_stats=rt.stats() if rt else None, live=live)
                res["in_progress"] = live
                d = app.store.add_draft("modify", text, res, aid, a["live_version"])
            else:
                res = pl.reuse(base, text)
                d = app.store.add_draft("reuse", text, res, aid, a["live_version"])
            return self.send_json(200, self.draft_view(d))
        m = re.match(r"^/api/console/activities/([\w\-]+)/rollback$", p)
        if m:
            aid = m.group(1)
            a = app.store.activity(aid)
            v = body.get("version")
            if not a or not isinstance(v, int) or not (1 <= v <= len(a["versions"])):
                return self.send_json(400, {"error": "bad_request", "message": "版本号不存在"})
            cur = app.store.live_config(aid)
            target = json.loads(json.dumps(a["versions"][v - 1]["config"]))
            changes = ck.diff(cur, target)
            rt = app.engine.get(aid)
            live = bool(rt and rt.window_status() == "open" and rt.stats()["total_draws"] > 0)
            check = ck.validate(target, live_stats=rt.stats() if rt else None)
            res = {"status": "rollback", "config": target, "changes": changes, "risk": ck.classify_risk(changes, live=live),
                   "summary": "回滚到 v%d（只回退配置，已发放数量和用户记录保留）" % v, "calls": [], "in_progress": live,
                   "validation": {"passed": check["ok"], "errors": [e["message"] for e in check["errors"]],
                                  "warnings": [w["message"] for w in check["warnings"]]}}
            d = app.store.add_draft("rollback", "回滚到 v%d" % v, res, aid, a["live_version"])
            return self.send_json(200, self.draft_view(d))
        m = re.match(r"^/api/console/drafts/(\w+)/revise$", p)
        if m:
            # 草稿页上"继续修改"：在这份（还没发布的）草稿配置上再改一句，生成下一版草稿；已发布的走 /api/console/modify
            d0 = app.store.draft(m.group(1))
            text = (body.get("text") or "").strip()
            base = ((d0 or {}).get("result") or {}).get("config")
            if not d0 or not base or not text:
                return self.send_json(400, {"error": "bad_request", "message": "需要一份有配置的草稿和一句修改"})
            res = pl.modify(base, text, live=False)
            res["revised_from"] = d0["id"]
            # 已发布活动的修改：审批和"改动"页永远看这一版 vs 线上的累计改动，不能只看最后一句，否则涉钱改动会被后面一句文案修改"带过"审批
            aid0 = d0.get("base_activity")
            live_cfg = app.store.live_config(aid0) if (aid0 and d0["kind"] == "modify") else None
            if live_cfg and res.get("config"):
                rt = app.engine.get(aid0)
                in_prog = bool(rt and rt.window_status() == "open" and rt.stats()["total_draws"] > 0)
                res["changes"] = ck.diff(live_cfg, res["config"])
                res["risk"] = ck.classify_risk(res["changes"], live=in_prog)
                res["in_progress"] = in_prog
                res["vs_live"] = True
            for k in ("assumptions", "notes"):
                if k in d0["result"] and k not in res:
                    res[k] = d0["result"][k]
            d = app.store.add_draft(d0["kind"] if d0["kind"] in ("create", "modify", "reuse") else "modify", text, res,
                                    d0.get("base_activity"), d0.get("base_version"))
            d["history"].insert(0, {"at": d["created_at"], "event": "基于草稿 %s 继续修改" % d0["id"]})
            app.store.save()
            return self.send_json(200, self.draft_view(d))
        m = re.match(r"^/api/console/drafts/(\w+)/(submit|approve|reject|feature)$", p)
        if m:
            return self.draft_action(m.group(1), m.group(2), body)
        if p == "/api/console/import":
            cfg = body.get("config")
            if not isinstance(cfg, dict) or not cfg.get("activity_id"):
                return self.send_json(400, {"error": "bad_request", "message": "需要一份带 activity_id 的完整配置"})
            check = ck.validate(cfg)
            res = {"status": "imported", "config": cfg, "changes": [], "calls": [], "summary": "导入已有配置",
                   "risk": {"approval": True, "confirm": True, "reasons": ["导入配置：奖品、概率、库存属于涉钱字段"]},
                   "validation": {"passed": check["ok"], "errors": [e["message"] for e in check["errors"]],
                                  "warnings": [w["message"] for w in check["warnings"]]}}
            d = app.store.add_draft("import", body.get("note") or "导入配置", res)
            return self.send_json(200, self.draft_view(d))
        if p == "/api/console/validate":
            cfg = body.get("config")
            return self.send_json(200, ck.validate(cfg) if isinstance(cfg, dict) else {"ok": False, "errors": [{"path": "", "message": "缺少 config"}]})
        m = re.match(r"^/api/console/activities/([\w\-]+)/feature$", p)
        if m and app.store.activity(m.group(1)):
            app.featured = m.group(1)
            return self.send_json(200, {"featured": app.featured})
        return self.send_json(404, {"error": "not_found"})

    def draft_action(self, did, action, body):
        app = self.app
        d = app.store.draft(did)
        if not d:
            return self.send_json(404, {"error": "no_draft"})
        res = d["result"]
        cfg = res.get("config")
        if action == "reject":
            app.store.update_draft(did, state="rejected", event="审核人驳回：%s" % (body.get("comment") or "无备注"),
                                   approval=dict(d.get("approval") or {}, decision="rejected", by=body.get("approver") or "审核人"))
            return self.send_json(200, self.draft_view(app.store.draft(did)))
        if not cfg:
            return self.send_json(400, {"error": "no_config", "message": "这份草稿没有可生效的配置"})
        live_stats = None
        rt = app.engine.get(cfg["activity_id"])
        if rt and app.store.live_config(cfg["activity_id"]):
            live_stats = rt.stats()
        check = ck.validate(cfg, live_stats=live_stats)
        if not check["ok"]:
            return self.send_json(409, {"error": "validation_failed", "message": "校验未通过，不能生效", "check": check})
        if action == "submit":
            if not body.get("confirm"):
                return self.send_json(400, {"error": "confirm_required", "message": "需要二次确认"})
            risk = res.get("risk") or {"approval": True, "reasons": ["新建活动涉及奖品与预算"]}
            if d["kind"] == "create":
                risk = {"approval": True, "confirm": True, "reasons": ["新建活动：奖品、概率、库存属于涉钱字段"]}
            elif d["kind"] == "reuse":   # 复用到别的站点 = 一场新活动，奖品和预算都是新的，和新建一样必须审批
                risk = {"approval": True, "confirm": True, "reasons": ["跨站点复用：在新站点新建活动，奖品与预算需要审批"]}
            else:   # 线上活动的任何改动（含时间、文案、回滚）都要审批；涉钱 / 进行中的原因照样列出来给审核人看
                why = list(risk.get("reasons") or [])
                risk = {"approval": True, "confirm": True, "reasons": why or ["修改线上活动：所有改动都需要审批后生效"]}
            if risk.get("approval"):
                card = {"title": "活动变更待审批", "activity_id": cfg["activity_id"], "kind": d["kind"], "text": d["text"],
                        "reasons": risk.get("reasons"), "changes": ck.scored_changes(res.get("changes") or [])[:20],
                        "cost": ck.cost_estimate(cfg), "submitted_at": now_iso(), "channel": "内部 IM（演示，未真实对接）"}
                app.store.update_draft(did, state="pending_approval", approval={"card": card, "decision": None},
                                       event="运营二次确认，提交审批")
                return self.send_json(200, self.draft_view(app.store.draft(did)))
            return self.publish(did, d, cfg, approver=None)
        if action == "approve":
            if d["state"] != "pending_approval":
                return self.send_json(409, {"error": "not_pending", "message": "这份草稿不在待审批状态"})
            approver = (body.get("approver") or "审核人").strip()[:40]
            app.store.update_draft(did, approval=dict(d["approval"], decision="approved", by=approver),
                                   event="%s +1 通过" % approver)
            return self.publish(did, d, cfg, approver=approver)
        if action == "feature":
            app.featured = cfg["activity_id"]
            return self.send_json(200, {"featured": app.featured})
        return self.send_json(404, {"error": "not_found"})

    def publish(self, did, d, cfg, approver):
        app = self.app
        try:
            app.engine.publish(cfg, make_current=False)
        except ValueError as e:
            return self.send_json(409, {"error": "engine_rejected", "message": str(e)})
        note = {"create": "新建发布", "modify": "一句话修改", "reuse": "跨站点复用", "rollback": res_summary(d)}.get(d["kind"], d["kind"])
        v = app.store.publish(cfg, note, changes=ck.scored_changes(d["result"].get("changes") or []) or d["result"].get("changes") or [],
                              draft_id=did, approver=approver)
        app.store.update_draft(did, state="published", published_version=v, event="发布生效 v%d" % v)
        if cfg.get("gameplay") == "quiz" and d["kind"] in ("create", "reuse"):
            app.featured = cfg["activity_id"]
        return self.send_json(200, self.draft_view(app.store.draft(did)))


def res_summary(d):
    return d["result"].get("summary") or "回滚"


class Server(ThreadingHTTPServer):
    request_queue_size = 1024
    daemon_threads = True


def make_server(host, port, data_dir):
    srv = Server((host, port), Handler)
    srv.daemon_threads = True
    srv.app = App(data_dir)
    return srv


def main():
    ap = argparse.ArgumentParser(description="O4 one-sentence promo game server")
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8000)
    ap.add_argument("--data", default=os.path.join(os.path.dirname(HERE), "data"), help="data directory (SQLite journal + console store)")
    a = ap.parse_args()
    srv = make_server(a.host, a.port, a.data)
    app = srv.app
    print("O4 server on http://%s:%d" % (a.host, a.port))
    print("  player:  http://%s:%d/play" % (a.host, a.port))
    print("  console: http://%s:%d/console" % (a.host, a.port))
    print("  console mode: %s   reset token: %s" % (
        "AI (%s), falls back to rules if the key fails" % app.pipeline.llm.model if app.pipeline.use_ai else "rules (no AI key needed)",
        "required" if app.reset_token else "not set"))
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        if app.engine.journal:
            app.engine.journal.flush()
        srv.server_close()


if __name__ == "__main__":
    main()
