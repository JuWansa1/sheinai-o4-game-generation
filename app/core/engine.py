"""Prize engine: the only place that decides who wins what.

Concurrency model (single process, single instance):
- Each live activity has one lock. Checking chances, rolling the tier, checking the win cap and
  stock, and writing the counters all happen inside that lock, so two requests can never read the
  same "chances used" or "stock issued" value.
- Every successful draw is appended to a SQLite journal by a background writer (WAL mode, batched
  commits). On restart the engine replays the journal, so counters and user records survive.
  Up to one batch (~50 ms) of the most recent draws can be lost on a hard crash.
- Optional `request_id` makes a draw idempotent: retrying the same request returns the original
  result instead of spending another chance.
"""
import json
import os
import queue
import random
import sqlite3
import threading
import time
from datetime import datetime, timezone

from .sites import parse_ts, tzinfo_for

MAX_HISTORY = 50


def parse_runtime_config(cfg):
    """Accept the full config or the checker's minimal config. Raises ValueError when invalid."""
    if not isinstance(cfg, dict):
        raise ValueError("config must be a JSON object")
    lim = cfg.get("limits") or {}
    pud = cfg.get("per_user_draws", lim.get("per_user_draws"))
    puw = cfg["per_user_wins"] if "per_user_wins" in cfg else lim.get("per_user_wins")
    if not isinstance(pud, int) or isinstance(pud, bool) or pud < 1:
        raise ValueError("per_user_draws must be an integer >= 1")
    if puw is not None and (not isinstance(puw, int) or isinstance(puw, bool) or puw < 0):
        raise ValueError("per_user_wins must be an integer >= 0 or null")
    reset_period = cfg.get("reset_period", lim.get("reset_period", "none")) or "none"
    if reset_period not in ("none", "daily"):
        raise ValueError("reset_period must be none or daily")
    raw = cfg.get("tiers")
    if not isinstance(raw, list) or not raw:
        raise ValueError("tiers must be a non-empty array")
    tiers = []
    for t in raw:
        if not isinstance(t, dict):
            raise ValueError("each tier must be an object")
        pid, p, s = t.get("prize_id"), t.get("probability"), t.get("stock_total")
        if not isinstance(pid, str) or not pid:
            raise ValueError("prize_id must be a non-empty string")
        if isinstance(p, bool) or not isinstance(p, (int, float)) or not (0 <= p <= 1):
            raise ValueError("probability must be a number in [0, 1]")
        if isinstance(s, bool) or not isinstance(s, int) or s < 0:
            raise ValueError("stock_total must be an integer >= 0")
        tiers.append({"prize_id": pid, "probability": float(p), "stock_total": s})
    if len({t["prize_id"] for t in tiers}) != len(tiers):
        raise ValueError("prize_id must be unique")
    if sum(t["probability"] for t in tiers) > 1 + 1e-9:
        raise ValueError("sum of probabilities must not exceed 1")
    tw = cfg.get("time_window") or {}
    try:
        start, end = parse_ts(tw.get("start")), parse_ts(tw.get("end"))
    except (TypeError, ValueError):
        raise ValueError("time_window.start / end must be RFC 3339 times with an offset")
    if start >= end:
        raise ValueError("time_window.start must be before end")
    rules = cfg.get("gameplay_rules") or {}
    bonus_caps = {}
    for kind, key in (("share", "share_bonus_draws"), ("leader", "leader_bonus_draws")):
        v = rules.get(key)
        if isinstance(v, int) and not isinstance(v, bool) and v > 0:
            bonus_caps[kind] = v
    return {"activity_id": str(cfg.get("activity_id") or "unnamed"), "per_user_draws": pud,
            "per_user_wins": puw, "reset_period": reset_period, "tiers": tiers,
            "start": start, "end": end, "tz": tzinfo_for(tw.get("timezone"), start.utcoffset()),
            "bonus_caps": bonus_caps}


class UserRecord(object):
    __slots__ = ("day", "base_used", "bonus_used", "bonus_granted", "wins", "total", "history")

    def __init__(self):
        self.day = None
        self.base_used = 0
        self.bonus_used = 0
        self.bonus_granted = {}
        self.wins = 0
        self.total = 0
        self.history = []


class Runtime(object):
    """Live state of one activity."""

    def __init__(self, conf, journal=None):
        self.conf = conf
        self.lock = threading.Lock()
        self.issued = {t["prize_id"]: 0 for t in conf["tiers"]}
        self.users = {}
        self.total_draws = 0
        self.idem = {}
        self.events = {}
        self.journal = journal
        self.rng = random.Random(int.from_bytes(os.urandom(16), "big"))

    # -- helpers (call with lock held)
    def _day_key(self, now):
        if self.conf["reset_period"] != "daily":
            return "all"
        return now.astimezone(self.conf["tz"]).date().isoformat()

    def _user(self, uid, day):
        u = self.users.get(uid)
        if u is None:
            u = self.users[uid] = UserRecord()
        if u.day != day:
            u.day = day
            u.base_used = 0
        return u

    def _remaining(self, u):
        base_left = max(0, self.conf["per_user_draws"] - u.base_used)
        bonus_left = max(0, sum(u.bonus_granted.values()) - u.bonus_used)
        return base_left + bonus_left

    def _pick(self):
        r = self.rng.random()
        acc = 0.0
        for t in self.conf["tiers"]:
            acc += t["probability"]
            if r < acc:
                return t
        return None

    def window_status(self, now=None):
        now = now or datetime.now(timezone.utc)
        if now < self.conf["start"]:
            return "not_started"
        if now > self.conf["end"]:
            return "ended"
        return "open"

    # -- public API
    def draw(self, uid, request_id=None, now=None):
        now = now or datetime.now(timezone.utc)
        with self.lock:
            if request_id is not None:
                prev = self.idem.get((uid, request_id))
                if prev is not None:
                    out = dict(prev)
                    out["replayed"] = True
                    return 200, out
            status = self.window_status(now)
            if status != "open":
                return 403, {"error": "activity_" + status,
                             "message": "Activity has not started" if status == "not_started" else "Activity has ended"}
            day = self._day_key(now)
            u = self._user(uid, day)
            if self._remaining(u) <= 0:
                return 429, {"error": "no_chances_left", "remaining_chances": 0}
            pool = "base" if u.base_used < self.conf["per_user_draws"] else "bonus"
            tier = self._pick()
            reason = None
            if tier is not None:
                cap = self.conf["per_user_wins"]
                if cap is not None and u.wins >= cap:
                    tier, reason = None, "win_cap_reached"
                elif self.issued[tier["prize_id"]] >= tier["stock_total"]:
                    tier, reason = None, "tier_sold_out"
            pid = tier["prize_id"] if tier else None
            self._apply(u, pid, pool, now, request_id)
            out = {"prize_id": pid, "remaining_chances": self._remaining(u), "draw_no": u.total}
            if reason:
                out["no_prize_reason"] = reason
            if request_id is not None:
                out["request_id"] = request_id
                self.idem[(uid, request_id)] = out
            if self.journal:
                self.journal.put(("draw", self.conf["activity_id"], uid, request_id, pid, now.isoformat(), day, pool))
            return 200, out

    def _apply(self, u, pid, pool, now, request_id):
        if pool == "base":
            u.base_used += 1
        else:
            u.bonus_used += 1
        u.total += 1
        self.total_draws += 1
        if pid is not None:
            u.wins += 1
            self.issued[pid] = self.issued.get(pid, 0) + 1
        u.history.append({"at": now.isoformat(), "prize_id": pid})
        if len(u.history) > MAX_HISTORY:
            del u.history[0]

    def grant_bonus(self, uid, kind, now=None):
        """Grant one extra chance of `kind` if the config allows it. Returns (granted, remaining)."""
        now = now or datetime.now(timezone.utc)
        with self.lock:
            cap = self.conf["bonus_caps"].get(kind, 0)
            u = self._user(uid, self._day_key(now))
            got = u.bonus_granted.get(kind, 0)
            if got >= cap:
                return False, self._remaining(u)
            u.bonus_granted[kind] = got + 1
            if self.journal:
                self.journal.put(("bonus", self.conf["activity_id"], uid, kind, now.isoformat()))
            return True, self._remaining(u)

    def me(self, uid, now=None):
        now = now or datetime.now(timezone.utc)
        with self.lock:
            u = self.users.get(uid)
            if u is None:
                return {"user_id": uid, "remaining_chances": self.conf["per_user_draws"], "draws_used": 0,
                        "wins": 0, "history": [], "per_user_draws": self.conf["per_user_draws"]}
            if u.day != self._day_key(now):
                base_used = 0
            else:
                base_used = u.base_used
            bonus_left = max(0, sum(u.bonus_granted.values()) - u.bonus_used)
            return {"user_id": uid, "remaining_chances": max(0, self.conf["per_user_draws"] - base_used) + bonus_left,
                    "draws_used": u.total, "wins": u.wins, "history": list(u.history),
                    "per_user_draws": self.conf["per_user_draws"], "bonus_granted": dict(u.bonus_granted)}

    def record_event(self, kind):
        with self.lock:
            self.events[kind] = self.events.get(kind, 0) + 1
        if self.journal:
            self.journal.put(("event", self.conf["activity_id"], kind))

    def stats(self):
        with self.lock:
            return {"activity_id": self.conf["activity_id"],
                    "tiers": [{"prize_id": t["prize_id"], "stock_total": t["stock_total"],
                               "issued": self.issued.get(t["prize_id"], 0)} for t in self.conf["tiers"]],
                    "total_draws": self.total_draws,
                    "unique_users": sum(1 for u in self.users.values() if u.total > 0)}

    def events_snapshot(self):
        with self.lock:
            return dict(self.events)

    def update_config(self, conf):
        """In-progress change: swap rules, keep every issued count and user record."""
        with self.lock:
            for t in conf["tiers"]:
                if t["stock_total"] < self.issued.get(t["prize_id"], 0):
                    raise ValueError("%s: new stock %d is below the %d already issued"
                                     % (t["prize_id"], t["stock_total"], self.issued.get(t["prize_id"], 0)))
            for t in conf["tiers"]:
                self.issued.setdefault(t["prize_id"], 0)
            self.conf = conf
        if self.journal:
            self.journal.put(("config", conf["activity_id"]))


class Journal(object):
    """Append-only SQLite journal written by one background thread."""

    def __init__(self, path):
        self.path = path
        os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
        self.conn = sqlite3.connect(path, check_same_thread=False, isolation_level=None)
        self.conn.execute("PRAGMA journal_mode=WAL")
        self.conn.execute("PRAGMA synchronous=NORMAL")
        self.conn.executescript("""
            CREATE TABLE IF NOT EXISTS activity (activity_id TEXT PRIMARY KEY, config TEXT, updated_at TEXT);
            CREATE TABLE IF NOT EXISTS draw (id INTEGER PRIMARY KEY AUTOINCREMENT, activity_id TEXT, user_id TEXT,
                request_id TEXT, prize_id TEXT, at TEXT, day TEXT, pool TEXT);
            CREATE INDEX IF NOT EXISTS draw_act ON draw(activity_id);
            CREATE TABLE IF NOT EXISTS bonus (activity_id TEXT, user_id TEXT, kind TEXT, at TEXT);
            CREATE TABLE IF NOT EXISTS event (activity_id TEXT, kind TEXT, n INTEGER, PRIMARY KEY(activity_id, kind));
            CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT);
        """)
        self.q = queue.Queue()
        self.t = threading.Thread(target=self._run, name="journal", daemon=True)
        self.t.start()

    def put(self, op):
        self.q.put(op)

    def _run(self):
        while True:
            op = self.q.get()
            batch = [op]
            deadline = time.time() + 0.05
            while time.time() < deadline:
                try:
                    batch.append(self.q.get(timeout=max(0.0, deadline - time.time())))
                except queue.Empty:
                    break
            try:
                self._write(batch)
            except Exception as e:  # keep serving even if the disk misbehaves
                print("journal write failed:", e)
            for _ in batch:
                self.q.task_done()

    def _write(self, batch):
        c = self.conn
        c.execute("BEGIN")
        for op in batch:
            kind = op[0]
            if kind == "draw":
                c.execute("INSERT INTO draw(activity_id,user_id,request_id,prize_id,at,day,pool) VALUES (?,?,?,?,?,?,?)", op[1:])
            elif kind == "bonus":
                c.execute("INSERT INTO bonus(activity_id,user_id,kind,at) VALUES (?,?,?,?)", op[1:])
            elif kind == "event":
                c.execute("INSERT INTO event(activity_id,kind,n) VALUES (?,?,1) ON CONFLICT(activity_id,kind) DO UPDATE SET n=n+1", op[1:])
            elif kind == "activity":
                c.execute("INSERT INTO activity(activity_id,config,updated_at) VALUES (?,?,?) "
                          "ON CONFLICT(activity_id) DO UPDATE SET config=excluded.config, updated_at=excluded.updated_at", op[1:])
            elif kind == "clear":
                for table in ("draw", "bonus", "event"):
                    c.execute("DELETE FROM %s WHERE activity_id=?" % table, (op[1],))
            elif kind == "meta":
                c.execute("INSERT INTO meta(k,v) VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", op[1:])
        c.execute("COMMIT")

    def flush(self):
        self.q.join()

    def load(self):
        c = self.conn
        acts = {r[0]: json.loads(r[1]) for r in c.execute("SELECT activity_id, config FROM activity")}
        draws = c.execute("SELECT activity_id,user_id,request_id,prize_id,at,day,pool FROM draw ORDER BY id").fetchall()
        bonus = c.execute("SELECT activity_id,user_id,kind,at FROM bonus").fetchall()
        events = c.execute("SELECT activity_id,kind,n FROM event").fetchall()
        meta = dict(c.execute("SELECT k,v FROM meta").fetchall())
        return acts, draws, bonus, events, meta


class Engine(object):
    """Registry of live activities. `/api/draw` without an activity_id goes to the current one."""

    def __init__(self, db_path=None):
        self.lock = threading.Lock()
        self.runtimes = {}
        self.current_id = None
        self.journal = Journal(db_path) if db_path else None
        if self.journal:
            self._restore()

    def _restore(self):
        acts, draws, bonus, events, meta = self.journal.load()
        for aid, cfg in acts.items():
            try:
                self.runtimes[aid] = Runtime(parse_runtime_config(cfg), self.journal)
            except ValueError:
                continue
        for aid, uid, rid, pid, at, day, pool in draws:
            rt = self.runtimes.get(aid)
            if rt is None:
                continue
            u = rt.users.get(uid)
            if u is None:
                u = rt.users[uid] = UserRecord()
            if u.day != day:
                u.day, u.base_used = day, 0
            rt._apply(u, pid, pool, parse_ts(at), rid)
            if rid is not None:
                rt.idem[(uid, rid)] = {"prize_id": pid, "remaining_chances": rt._remaining(u), "draw_no": u.total,
                                       "request_id": rid}
        for aid, uid, kind, at in bonus:
            rt = self.runtimes.get(aid)
            if rt is not None:
                u = rt.users.setdefault(uid, UserRecord())
                u.bonus_granted[kind] = u.bonus_granted.get(kind, 0) + 1
        for aid, kind, n in events:
            rt = self.runtimes.get(aid)
            if rt is not None:
                rt.events[kind] = n
        cur = meta.get("current")
        self.current_id = cur if cur in self.runtimes else None

    def get(self, activity_id=None):
        with self.lock:
            return self.runtimes.get(activity_id or self.current_id)

    def reset(self, cfg, make_current=True):
        """Replace the activity with a fresh one (all of its user records and stats cleared)."""
        conf = parse_runtime_config(cfg)
        rt = Runtime(conf, self.journal)
        with self.lock:
            self.runtimes[conf["activity_id"]] = rt
            if make_current:
                self.current_id = conf["activity_id"]
        if self.journal:
            self.journal.put(("clear", conf["activity_id"]))
            self.journal.put(("activity", conf["activity_id"], json.dumps(cfg, ensure_ascii=False),
                              datetime.now(timezone.utc).isoformat()))
            if make_current:
                self.journal.put(("meta", "current", conf["activity_id"]))
        return rt

    def publish(self, cfg, make_current=True):
        """Go live with a config. If the activity is already running, keep its data."""
        conf = parse_runtime_config(cfg)
        with self.lock:
            rt = self.runtimes.get(conf["activity_id"])
        if rt is None:
            return self.reset(cfg, make_current)
        rt.update_config(conf)
        with self.lock:
            if make_current:
                self.current_id = conf["activity_id"]
        if self.journal:
            self.journal.put(("activity", conf["activity_id"], json.dumps(cfg, ensure_ascii=False),
                              datetime.now(timezone.utc).isoformat()))
            if make_current:
                self.journal.put(("meta", "current", conf["activity_id"]))
        return rt
