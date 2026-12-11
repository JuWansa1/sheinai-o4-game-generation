/* Browser port of app/store.py plus app/server.py's App._bootstrap and PlayState.
 *
 * Drafts, approvals, published versions and check-in days, in localStorage instead of
 * data/console.json. The demo activities come from app/seed.py via data.js; their time window is
 * recomputed from today's date on every load (as long as the operator has not published over them),
 * so a demo that was built months ago is still open when someone opens the link.
 */
(function (O4) {
  "use strict";
  var KEY = "o4static:store";
  var SEED_NOTE = "示例活动（手写种子配置）";
  var S = {};

  function nowIso() {
    var d = new Date(), off = -d.getTimezoneOffset();
    var sign = off < 0 ? "-" : "+", a = Math.abs(off);
    function p(n) { return (n < 10 ? "0" : "") + n; }
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + "T" +
           p(d.getHours()) + ":" + p(d.getMinutes()) + ":" + p(d.getSeconds()) +
           sign + p(Math.floor(a / 60)) + ":" + p(a % 60);
  }
  S.nowIso = nowIso;

  function load() {
    try {
      var raw = JSON.parse(localStorage.getItem(KEY) || "null");
      if (raw && raw.activities) {
        raw.drafts = raw.drafts || {};
        raw.banks = raw.banks || {};
        raw.checkin = raw.checkin || {};
        return raw;
      }
    } catch (e) { /* fresh store */ }
    return { drafts: {}, activities: {}, banks: {}, checkin: {}, featured: null };
  }

  var DB = load();

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(DB)); } catch (e) { /* private mode / quota */ }
  }
  S.save = save;

  function newId() {
    return (Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4)).slice(0, 10);
  }

  // ------------------------------------------------------------------ drafts
  S.addDraft = function (kind, text, result, baseActivity, baseVersion) {
    var did = newId();
    var res = JSON.parse(JSON.stringify(result));
    delete res.check;
    var by = ["create", "modify", "reuse"].indexOf(kind) >= 0
      ? ((res.calls && res.calls.length) ? "（AI）" : "（规则模式，未调用 AI）") : "";
    DB.drafts[did] = { id: did, kind: kind, text: text, result: res,
                       base_activity: baseActivity === undefined ? null : baseActivity,
                       base_version: baseVersion === undefined ? null : baseVersion,
                       created_at: nowIso(), state: "draft", approval: null,
                       history: [{ at: nowIso(), event: "生成草稿" + by }] };
    save();
    return DB.drafts[did];
  };

  S.draft = function (did) { return DB.drafts[did] || null; };

  S.updateDraft = function (did, kw) {
    var d = DB.drafts[did];
    if (!d) return null;
    var event = kw.event;
    Object.keys(kw).forEach(function (k) { if (k !== "event") d[k] = kw[k]; });
    if (event) d.history.push({ at: nowIso(), event: event });
    save();
    return d;
  };

  // ------------------------------------------------------------------ activities
  S.publish = function (cfg, note, changes, draftId, approver) {
    var aid = cfg.activity_id;
    var a = DB.activities[aid];
    if (!a) a = DB.activities[aid] = { activity_id: aid, versions: [], live_version: null, created_at: nowIso() };
    var v = a.versions.length + 1;
    a.versions.push({ v: v, config: JSON.parse(JSON.stringify(cfg)), published_at: nowIso(), note: note,
                      changes: changes || [], draft_id: draftId === undefined ? null : draftId,
                      approver: approver === undefined ? null : approver });
    a.live_version = v;
    save();
    return v;
  };

  S.activity = function (aid) { return DB.activities[aid] || null; };

  S.liveConfig = function (aid) {
    var a = DB.activities[aid];
    if (!a || !a.live_version) return null;
    return a.versions[a.live_version - 1].config;
  };

  S.list = function () {
    var out = [];
    Object.keys(DB.activities).forEach(function (aid) {
      var a = DB.activities[aid];
      var cfg = a.live_version ? a.versions[a.live_version - 1].config : {};
      var copy = cfg.copy || {};
      out.push({ activity_id: a.activity_id, live_version: a.live_version, versions: a.versions.length,
                 gameplay: cfg.gameplay === undefined ? null : cfg.gameplay,
                 region: cfg.region === undefined ? null : cfg.region,
                 title: ((copy.zh || {}).title) || ((copy[cfg.default_locale] || {}).title) || null,
                 time_window: cfg.time_window === undefined ? null : cfg.time_window,
                 updated_at: a.versions[a.versions.length - 1].published_at,
                 seed: a.versions.length === 1 && a.versions[0].note === SEED_NOTE });
    });
    out.sort(function (x, y) { return x.updated_at < y.updated_at ? 1 : x.updated_at > y.updated_at ? -1 : 0; });
    return out;
  };

  // ------------------------------------------------------------------ generated quiz banks
  S.saveBank = function (bank) {
    if (!bank || !bank.id) return;
    DB.banks[bank.id] = JSON.parse(JSON.stringify(bank));
    save();
  };

  S.bank = function (id) {
    return DB.banks[id] || (window.O4_DATA.banks || {})[id] || null;
  };

  // ------------------------------------------------------------------ check-in (app/server.py PlayState)
  S.checkinView = function (cfg, uid, today) {
    var rules = cfg.gameplay_rules || {};
    var need = parseInt(rules.checkin_days_required, 10) || 7;
    var mode = rules.checkin_mode || "consecutive";
    var per = ((DB.checkin || {})[cfg.activity_id] || {})[uid] || [];
    var days = [];
    per.slice().sort().forEach(function (d) { if (days.indexOf(d) < 0) days.push(d); });
    var streak = 0;
    if (mode === "consecutive") {
      var d = days.indexOf(today) >= 0 ? today : O4.sites.addDays(today, -1);
      while (days.indexOf(d) >= 0) { streak += 1; d = O4.sites.addDays(d, -1); }
    } else streak = days.length;
    return { days: days, count: streak, required: need, mode: mode, today: today,
             checked_today: days.indexOf(today) >= 0, unlocked: streak >= need };
  };

  S.checkin = function (aid, uid, today, backfill) {
    if (!DB.checkin[aid]) DB.checkin[aid] = {};
    var days = (DB.checkin[aid][uid] || []).slice();
    function add(d) { if (days.indexOf(d) < 0) days.push(d); }
    for (var i = 1; i <= (backfill || 0); i++) add(O4.sites.addDays(today, -i));
    if (!backfill) add(today);
    days.sort();
    DB.checkin[aid][uid] = days.slice(-60);
    save();
  };

  // ------------------------------------------------------------------ featured + bootstrap
  S.featured = function () { return DB.featured; };
  S.setFeatured = function (aid) { DB.featured = aid; save(); };

  /* Put the seed's window on today's calendar, keeping its local time of day. */
  function freshWindow(cfg) {
    var tw = cfg.time_window, tz = tw.timezone;
    var days = cfg._window_days || [0, 14];
    var today = O4.sites.siteToday(cfg);
    return { start: O4.sites.localIso(O4.sites.addDays(today, days[0]), tw.start.slice(11, 19), tz),
             end: O4.sites.localIso(O4.sites.addDays(today, days[1]), tw.end.slice(11, 19), tz),
             timezone: tz };
  }

  S.bootstrap = function () {
    var seeds = (window.O4_DATA.activities || []).map(function (c) { return JSON.parse(JSON.stringify(c)); });
    seeds.forEach(function (cfg) {
      cfg.time_window = freshWindow(cfg);
      delete cfg._window_days;
      var a = DB.activities[cfg.activity_id];
      if (!a) {
        S.publish(cfg, SEED_NOTE);
        return;
      }
      // the operator never published over this one: keep it in step with the build (copy + window)
      if (a.versions.length === 1 && a.versions[0].note === SEED_NOTE) {
        a.versions[0].config = cfg;
      }
    });
    save();
    Object.keys(DB.activities).forEach(function (aid) {
      var cfg = S.liveConfig(aid);
      if (cfg && !O4.engine.get(aid)) O4.engine.publish(cfg, O4.engine.currentId() === null);
    });
    var quiz = S.list().filter(function (x) { return x.gameplay === "quiz"; });
    var all = S.list();
    var pick = (quiz.length ? quiz[quiz.length - 1] : (all[0] || {})).activity_id;
    DB.featured = pick || null;
    if (S.activity("us_blackfriday_quiz_2026")) DB.featured = "us_blackfriday_quiz_2026";
    save();
  };

  S.reset = function () {
    DB = { drafts: {}, activities: {}, banks: {}, checkin: {}, featured: null };
    save();
    O4.engine.clearAll();
  };

  S.sessions = {};   // console parse sessions, in memory only (app.sessions)
  S.newId = newId;

  O4.store = S;
})(window.O4 = window.O4 || {});
