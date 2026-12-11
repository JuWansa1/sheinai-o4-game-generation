/* Browser port of app/core/engine.py: the only place that decides who wins what.
 *
 * DEMO MODE. The server engine is a single process with one lock per activity and a SQLite
 * journal, so counters are shared by every shopper and survive a restart. Here the same rules run
 * in one visitor's browser and the journal is localStorage, which means:
 *
 *   - chances used, stock issued and win caps are per browser profile, not per activity;
 *   - clearing site data resets the activity;
 *   - there is no cross-visitor contention, so the lock is not needed (JS is single-threaded).
 *
 * What is kept identical, because it is what the mechanic is about: spend a chance before rolling,
 * roll against the published odds, never swap in a different prize when a tier is sold out, honour
 * the per-user win cap, the daily reset in the activity's own timezone, and make `request_id`
 * idempotent so a retry after a lost response never costs a second chance.
 */
(function (O4) {
  "use strict";
  var KEY = "o4static:engine";
  var MAX_HISTORY = 50;
  var E = {};

  function load() {
    try {
      var raw = JSON.parse(localStorage.getItem(KEY) || "null");
      if (raw && raw.activities) return raw;
    } catch (e) { /* fall through to a fresh store */ }
    return { current: null, activities: {}, state: {} };
  }

  var DB = load();

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(DB)); } catch (e) { /* private mode / quota: stay in memory */ }
  }

  function isInt(x) { return typeof x === "number" && isFinite(x) && x % 1 === 0; }
  function isNum(x) { return typeof x === "number" && isFinite(x); }

  E.parseRuntimeConfig = function (cfg) {
    if (cfg === null || typeof cfg !== "object" || Array.isArray(cfg)) throw new Error("config must be a JSON object");
    var lim = cfg.limits || {};
    var pud = cfg.per_user_draws !== undefined ? cfg.per_user_draws : lim.per_user_draws;
    var puw = Object.prototype.hasOwnProperty.call(cfg, "per_user_wins") ? cfg.per_user_wins : lim.per_user_wins;
    if (!isInt(pud) || pud < 1) throw new Error("per_user_draws must be an integer >= 1");
    if (puw !== null && puw !== undefined && (!isInt(puw) || puw < 0)) throw new Error("per_user_wins must be an integer >= 0 or null");
    if (puw === undefined) puw = null;
    var reset = (cfg.reset_period !== undefined ? cfg.reset_period : lim.reset_period) || "none";
    if (reset !== "none" && reset !== "daily") throw new Error("reset_period must be none or daily");
    var raw = cfg.tiers;
    if (!Array.isArray(raw) || !raw.length) throw new Error("tiers must be a non-empty array");
    var tiers = [], ids = {};
    for (var i = 0; i < raw.length; i++) {
      var t = raw[i];
      if (t === null || typeof t !== "object" || Array.isArray(t)) throw new Error("each tier must be an object");
      var pid = t.prize_id, p = t.probability, s = t.stock_total;
      if (typeof pid !== "string" || !pid) throw new Error("prize_id must be a non-empty string");
      if (!isNum(p) || p < 0 || p > 1) throw new Error("probability must be a number in [0, 1]");
      if (!isInt(s) || s < 0) throw new Error("stock_total must be an integer >= 0");
      tiers.push({ prize_id: pid, probability: p, stock_total: s });
      ids[pid] = 1;
    }
    if (Object.keys(ids).length !== tiers.length) throw new Error("prize_id must be unique");
    var psum = 0;
    tiers.forEach(function (t) { psum += t.probability; });
    if (psum > 1 + 1e-9) throw new Error("sum of probabilities must not exceed 1");
    var tw = cfg.time_window || {}, start, end;
    try { start = O4.sites.parseTs(tw.start); end = O4.sites.parseTs(tw.end); }
    catch (e) { throw new Error("time_window.start / end must be RFC 3339 times with an offset"); }
    if (start >= end) throw new Error("time_window.start must be before end");
    var bonus = {};
    var rules = cfg.gameplay_rules || {};
    [["share", "share_bonus_draws"], ["leader", "leader_bonus_draws"]].forEach(function (pair) {
      var v = rules[pair[1]];
      if (isInt(v) && v > 0) bonus[pair[0]] = v;
    });
    var tzFallback = 0;
    try { tzFallback = O4.sites.tsOffsetMin(tw.start); } catch (e) { tzFallback = 0; }
    return { activity_id: String(cfg.activity_id || "unnamed"), per_user_draws: pud, per_user_wins: puw,
             reset_period: reset, tiers: tiers, start: start, end: end,
             tz: O4.sites.validTz(tw.timezone) ? tw.timezone : null, tz_offset: tzFallback, bonus_caps: bonus };
  };

  function blankUser() {
    return { day: null, base_used: 0, bonus_used: 0, bonus_granted: {}, wins: 0, total: 0, history: [] };
  }

  function Runtime(conf) {
    this.conf = conf;
    var st = DB.state[conf.activity_id];
    if (!st) st = DB.state[conf.activity_id] = { issued: {}, users: {}, total_draws: 0, idem: {}, events: {} };
    conf.tiers.forEach(function (t) { if (st.issued[t.prize_id] === undefined) st.issued[t.prize_id] = 0; });
    this.st = st;
  }

  Runtime.prototype.dayKey = function (now) {
    if (this.conf.reset_period !== "daily") return "all";
    var off = this.conf.tz ? O4.sites.tzOffsetMin(this.conf.tz, now) : this.conf.tz_offset;
    return new Date(now.getTime() + off * 60000).toISOString().slice(0, 10);
  };

  Runtime.prototype.user = function (uid, day) {
    var u = this.st.users[uid];
    if (!u) u = this.st.users[uid] = blankUser();
    if (u.day !== day) { u.day = day; u.base_used = 0; }
    return u;
  };

  Runtime.prototype.remaining = function (u) {
    var granted = 0;
    Object.keys(u.bonus_granted || {}).forEach(function (k) { granted += u.bonus_granted[k]; });
    return Math.max(0, this.conf.per_user_draws - u.base_used) + Math.max(0, granted - u.bonus_used);
  };

  Runtime.prototype.pick = function () {
    var r = Math.random(), acc = 0;
    for (var i = 0; i < this.conf.tiers.length; i++) {
      acc += this.conf.tiers[i].probability;
      if (r < acc) return this.conf.tiers[i];
    }
    return null;
  };

  Runtime.prototype.windowStatus = function (now) {
    now = now || new Date();
    if (now < this.conf.start) return "not_started";
    if (now > this.conf.end) return "ended";
    return "open";
  };

  Runtime.prototype.draw = function (uid, requestId, now) {
    now = now || new Date();
    if (requestId !== null && requestId !== undefined) {
      var prev = this.st.idem[uid + "\u0000" + requestId];
      if (prev) {
        var replay = JSON.parse(JSON.stringify(prev));
        replay.replayed = true;
        return [200, replay];
      }
    }
    var status = this.windowStatus(now);
    if (status !== "open") {
      return [403, { error: "activity_" + status,
                     message: status === "not_started" ? "Activity has not started" : "Activity has ended" }];
    }
    var day = this.dayKey(now), u = this.user(uid, day);
    if (this.remaining(u) <= 0) return [429, { error: "no_chances_left", remaining_chances: 0 }];
    var pool = u.base_used < this.conf.per_user_draws ? "base" : "bonus";
    var tier = this.pick(), reason = null;
    if (tier) {
      var cap = this.conf.per_user_wins;
      if (cap !== null && cap !== undefined && u.wins >= cap) { tier = null; reason = "win_cap_reached"; }
      else if ((this.st.issued[tier.prize_id] || 0) >= tier.stock_total) { tier = null; reason = "tier_sold_out"; }
    }
    var pid = tier ? tier.prize_id : null;
    this.apply(u, pid, pool, now);
    var out = { prize_id: pid, remaining_chances: this.remaining(u), draw_no: u.total };
    if (reason) out.no_prize_reason = reason;
    if (requestId !== null && requestId !== undefined) {
      out.request_id = requestId;
      this.st.idem[uid + "\u0000" + requestId] = JSON.parse(JSON.stringify(out));
    }
    save();
    return [200, out];
  };

  Runtime.prototype.apply = function (u, pid, pool, now) {
    if (pool === "base") u.base_used += 1; else u.bonus_used += 1;
    u.total += 1;
    this.st.total_draws += 1;
    if (pid !== null) {
      u.wins += 1;
      this.st.issued[pid] = (this.st.issued[pid] || 0) + 1;
    }
    u.history.push({ at: now.toISOString(), prize_id: pid });
    if (u.history.length > MAX_HISTORY) u.history.shift();
  };

  Runtime.prototype.grantBonus = function (uid, kind, now) {
    now = now || new Date();
    var cap = this.conf.bonus_caps[kind] || 0;
    var u = this.user(uid, this.dayKey(now));
    var got = u.bonus_granted[kind] || 0;
    if (got >= cap) return [false, this.remaining(u)];
    u.bonus_granted[kind] = got + 1;
    save();
    return [true, this.remaining(u)];
  };

  Runtime.prototype.me = function (uid, now) {
    now = now || new Date();
    var u = this.st.users[uid];
    if (!u) {
      return { user_id: uid, remaining_chances: this.conf.per_user_draws, draws_used: 0, wins: 0, history: [],
               per_user_draws: this.conf.per_user_draws };
    }
    var baseUsed = u.day === this.dayKey(now) ? u.base_used : 0;
    var granted = 0;
    Object.keys(u.bonus_granted || {}).forEach(function (k) { granted += u.bonus_granted[k]; });
    return { user_id: uid,
             remaining_chances: Math.max(0, this.conf.per_user_draws - baseUsed) + Math.max(0, granted - u.bonus_used),
             draws_used: u.total, wins: u.wins, history: u.history.slice(),
             per_user_draws: this.conf.per_user_draws, bonus_granted: JSON.parse(JSON.stringify(u.bonus_granted || {})) };
  };

  Runtime.prototype.recordEvent = function (kind) {
    this.st.events[kind] = (this.st.events[kind] || 0) + 1;
    save();
  };

  Runtime.prototype.stats = function () {
    var st = this.st;
    var users = 0;
    Object.keys(st.users).forEach(function (k) { if (st.users[k].total > 0) users += 1; });
    return { activity_id: this.conf.activity_id,
             tiers: this.conf.tiers.map(function (t) {
               return { prize_id: t.prize_id, stock_total: t.stock_total, issued: st.issued[t.prize_id] || 0 };
             }),
             total_draws: st.total_draws, unique_users: users };
  };

  Runtime.prototype.eventsSnapshot = function () { return JSON.parse(JSON.stringify(this.st.events)); };

  Runtime.prototype.updateConfig = function (conf) {
    var st = this.st;
    conf.tiers.forEach(function (t) {
      if (t.stock_total < (st.issued[t.prize_id] || 0)) {
        throw new Error(t.prize_id + ": new stock " + t.stock_total + " is below the " + (st.issued[t.prize_id] || 0) + " already issued");
      }
    });
    conf.tiers.forEach(function (t) { if (st.issued[t.prize_id] === undefined) st.issued[t.prize_id] = 0; });
    this.conf = conf;
  };

  // ------------------------------------------------------------------ registry
  var runtimes = {};

  E.get = function (activityId) {
    var id = activityId || DB.current;
    if (!id) return null;
    if (runtimes[id]) return runtimes[id];
    var cfg = DB.activities[id];
    if (!cfg) return null;
    try { runtimes[id] = new Runtime(E.parseRuntimeConfig(cfg)); } catch (e) { return null; }
    return runtimes[id];
  };

  E.currentId = function () { return DB.current; };

  E.reset = function (cfg, makeCurrent) {
    var conf = E.parseRuntimeConfig(cfg);
    delete DB.state[conf.activity_id];
    DB.activities[conf.activity_id] = JSON.parse(JSON.stringify(cfg));
    var rt = runtimes[conf.activity_id] = new Runtime(conf);
    if (makeCurrent !== false) DB.current = conf.activity_id;
    save();
    return rt;
  };

  E.publish = function (cfg, makeCurrent) {
    var conf = E.parseRuntimeConfig(cfg);
    var rt = E.get(conf.activity_id);
    if (!rt) return E.reset(cfg, makeCurrent);
    rt.updateConfig(conf);
    DB.activities[conf.activity_id] = JSON.parse(JSON.stringify(cfg));
    if (makeCurrent === true) DB.current = conf.activity_id;
    save();
    return rt;
  };

  E.clearAll = function () {
    DB = { current: null, activities: {}, state: {} };
    runtimes = {};
    save();
  };

  O4.engine = E;
})(window.O4 = window.O4 || {});
