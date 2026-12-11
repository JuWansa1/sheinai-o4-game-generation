/* Browser port of app/server.py's HTTP handlers, as a fetch() shim.
 *
 * play.js and console.js are copied from app/web/ untouched: they still call /api/... with fetch.
 * This file answers those calls in the page instead of over the network, with the same paths,
 * the same JSON shapes and the same status codes (403 not open, 429 out of chances, 409 validation
 * failed, ...), so the two front-ends have exactly one implementation.
 *
 * Anything that is not an /api/ path is passed straight to the real fetch.
 *
 * Demo switch, static build only: ?state=not_started | ended | sold_out patches the activity in
 * memory for this page load (never on disk) so the "not started", "ended" and "all claimed" screens
 * are reachable without a server to edit. The engine sees the same patch, so the page and the draw
 * result never disagree.
 */
(function (O4) {
  "use strict";
  var EVENT_TYPES = ["view", "quiz_start", "quiz_done", "result_view", "share", "poster_save", "retake",
                     "rules_open", "not_for_me", "relation"];
  var MAX_USER_ID = 128;
  var realFetch = window.fetch.bind(window);

  function ck() { return O4.ck; }
  function st() { return O4.store; }
  function eng() { return O4.engine; }
  function pl() { return O4.pipeline; }

  function json(status, obj) {
    return new Response(JSON.stringify(obj === undefined ? null : obj),
                        { status: status, headers: { "Content-Type": "application/json; charset=utf-8" } });
  }
  function okUid(uid) { return typeof uid === "string" && uid.length >= 1 && uid.length <= MAX_USER_ID; }

  // ------------------------------------------------------------------ demo state switch
  var OVERRIDE = (function () {
    try {
      var v = new URLSearchParams(location.search).get("state");
      return ["not_started", "ended", "sold_out"].indexOf(v) >= 0 ? v : null;
    } catch (e) { return null; }
  })();
  O4.stateOverride = OVERRIDE;

  function overrideWindow(kind) {
    var now = Date.now();
    var a = new Date(now + (kind === "not_started" ? 2 * 86400000 : -9 * 86400000));
    var b = new Date(now + (kind === "not_started" ? 9 * 86400000 : -2 * 86400000));
    return [a, b];
  }

  /* Patch the live runtime so a draw agrees with what the page shows, in memory only. */
  function patchRuntime(rt) {
    if (!OVERRIDE || !rt || rt._o4patched === OVERRIDE) return;
    if (OVERRIDE === "sold_out") {
      var stats = rt.stats(), issued = {};
      stats.tiers.forEach(function (t) { issued[t.prize_id] = t.issued; });
      rt.conf.tiers.forEach(function (t) { t.stock_total = issued[t.prize_id] || 0; });
    } else {
      var w = overrideWindow(OVERRIDE);
      rt.conf.start = w[0];
      rt.conf.end = w[1];
    }
    rt._o4patched = OVERRIDE;
  }

  /* The same patch applied to the config the page is shown. */
  function patchConfig(cfg, issued) {
    if (!OVERRIDE) return cfg;
    var out = JSON.parse(JSON.stringify(cfg));
    if (OVERRIDE === "sold_out") {
      out.tiers.forEach(function (t) { t.stock_total = issued[t.prize_id] || 0; });
    } else {
      var w = overrideWindow(OVERRIDE), tz = out.time_window.timezone;
      function wall(d) {
        var off = O4.sites.validTz(tz) ? O4.sites.tzOffsetMin(tz, d) : 0;
        var s = new Date(d.getTime() + off * 60000).toISOString();
        return [s.slice(0, 10), s.slice(11, 19)];
      }
      var a = wall(w[0]), b = wall(w[1]);
      out.time_window.start = O4.sites.localIso(a[0], a[1], tz);
      out.time_window.end = O4.sites.localIso(b[0], b[1], tz);
    }
    return out;
  }

  // ------------------------------------------------------------------ public activity
  function publicActivity(aid, draftId) {
    var preview = false, cfg = null, stats = null;
    if (draftId) {
      var d = st().draft(draftId);
      if (!d || !(d.result || {}).config) return null;
      cfg = d.result.config;
      preview = true;
    } else {
      aid = aid || st().featured();
      cfg = st().liveConfig(aid);
      if (!cfg) return null;
      var rt = eng().get(aid);
      if (rt) { patchRuntime(rt); stats = rt.stats(); }
    }
    var issued = {};
    ((stats || {}).tiers || []).forEach(function (t) { issued[t.prize_id] = t.issued; });
    if (!preview) cfg = patchConfig(cfg, issued);
    var now = new Date(), status;
    try {
      var s = O4.sites.parseTs(cfg.time_window.start), e = O4.sites.parseTs(cfg.time_window.end);
      status = now < s ? "not_started" : (now > e ? "ended" : "open");
    } catch (err) { status = "open"; }
    var tiers = (cfg.tiers || []).map(function (t) {
      var left = t.stock_total - (issued[t.prize_id] || 0);
      return Object.assign({}, t, { remaining: Math.max(0, left) });
    });
    var out = Object.assign({}, cfg, { tiers: tiers });
    out.status = preview ? "open" : status;
    out.preview = preview;
    out.server_time = now.toISOString();
    out.sold_out = tiers.every(function (t) { return t.remaining <= 0; }) && !preview;
    return out;
  }

  // ------------------------------------------------------------------ console views
  function draftView(d) {
    var res = d.result || {}, cfg = res.config;
    var view = Object.assign({}, d);
    if (cfg) {
      var live = eng().get(cfg.activity_id);
      view.rule_summary = ck().ruleSummaryZh(cfg);
      view.cost = ck().costEstimate(cfg);
      view.minimal = ck().toMinimal(cfg);
      view.live = !!(live && st().liveConfig(cfg.activity_id));
      view.live_stats = live ? live.stats() : null;
      view.check = ck().validate(cfg, { live_stats: view.live ? view.live_stats : null });
    }
    return view;
  }

  function consoleActivity(aid) {
    var a = st().activity(aid);
    if (!a) return [404, { error: "no_activity" }];
    var cfg = st().liveConfig(aid), rt = eng().get(aid);
    var stats = rt ? rt.stats() : null, events = rt ? rt.eventsSnapshot() : {};
    var issuedCost = {}, tiers = {};
    (cfg.tiers || []).forEach(function (t) { tiers[t.prize_id] = t; });
    ((stats || {}).tiers || []).forEach(function (t) {
      var r = (tiers[t.prize_id] || {}).reward || {};
      if (r.type === "coupon") issuedCost[r.currency] = (issuedCost[r.currency] || 0) + t.issued * (r.value || 0);
    });
    var users = (stats || {}).unique_users || 0, views = events.result_view || 0;
    var perUser = {};
    if (users) Object.keys(issuedCost).forEach(function (k) { perUser[k] = Math.round(issuedCost[k] / users * 100) / 100; });
    var personas = {};
    Object.keys(events).forEach(function (k) { if (k.indexOf("persona:") === 0) personas[k.slice(8)] = events[k]; });
    var dash = { stats: stats, events: events,
                 share_rate: views ? Math.round((events.share || 0) / views * 10000) / 10000 : null,
                 issued_face_value: issuedCost, cost_per_user: perUser, personas: personas };
    var versions = a.versions.map(function (v) {
      return { v: v.v, published_at: v.published_at, note: v.note, changes: v.changes, draft_id: v.draft_id, approver: v.approver };
    });
    return [200, { activity_id: aid, config: cfg, live_version: a.live_version, versions: versions,
                   rule_summary: ck().ruleSummaryZh(cfg), cost: ck().costEstimate(cfg), dashboard: dash,
                   minimal: ck().toMinimal(cfg), window: rt ? rt.windowStatus() : null,
                   featured: aid === st().featured() }];
  }

  var PATCHABLE = ["sites", "tiers", "start", "end", "timezone", "per_user_wins", "wins_unlimited",
                   "per_user_draws", "draws_scope"];

  function mergeSlots(slots, patch) {
    var out = JSON.parse(JSON.stringify(slots));
    PATCHABLE.forEach(function (k) { if (Object.prototype.hasOwnProperty.call(patch, k)) out[k] = patch[k]; });
    if (Object.prototype.hasOwnProperty.call(patch, "tiers")) {
      out.tier_count = (patch.tiers || []).length;
      out.tier_order = "explicit";
    }
    return out;
  }

  function parseView(sid, sess) {
    var pre = pl().precheck(sess.slots);
    var D = window.O4_DATA.tables;
    var sites = Object.keys(D.SITES).sort().filter(function (r) { return D.ALLOWED_CURRENCIES.indexOf(D.SITES[r][2]) >= 0; })
      .map(function (r) {
        var v = D.SITES[r];
        return { region: r, name_zh: v[0], currency: v[2], timezone: v[5],
                 locale: D.ALLOWED_LOCALES.indexOf(v[3]) >= 0 ? v[3] : null };
      });
    return { session: sid, slots: sess.slots, directions: sess.dirs || [],
             currency: pl().currencyChoice(sess.text, sess.slots, pre.regions),
             locale: pl().localeChoice(sess.slots, pre.regions),
             precheck: { status: pre.status, issues: pre.issues, questions: pre.questions },
             sites: sites };
  }

  function publishDraft(did, d, cfg, approver) {
    try { eng().publish(cfg, false); }
    catch (e) { return [409, { error: "engine_rejected", message: e.message }]; }
    var note = { create: "新建发布", modify: "一句话修改", reuse: "跨站点复用",
                 rollback: (d.result.summary || "回滚") }[d.kind] || d.kind;
    var changes = ck().scoredChanges(d.result.changes || []);
    var v = st().publish(cfg, note, changes.length ? changes : (d.result.changes || []), did, approver);
    st().updateDraft(did, { state: "published", published_version: v, event: "发布生效 v" + v });
    if (cfg.gameplay === "quiz" && ["create", "reuse"].indexOf(d.kind) >= 0) st().setFeatured(cfg.activity_id);
    return [200, draftView(st().draft(did))];
  }

  function draftAction(did, action, body) {
    var d = st().draft(did);
    if (!d) return [404, { error: "no_draft" }];
    var res = d.result || {}, cfg = res.config;
    if (action === "reject") {
      st().updateDraft(did, { state: "rejected",
                              event: "审核人驳回：" + (body.comment || "无备注"),
                              approval: Object.assign({}, d.approval || {}, { decision: "rejected", by: body.approver || "审核人" }) });
      return [200, draftView(st().draft(did))];
    }
    if (!cfg) return [400, { error: "no_config", message: "这份草稿没有可生效的配置" }];
    var liveStats = null, rt = eng().get(cfg.activity_id);
    if (rt && st().liveConfig(cfg.activity_id)) liveStats = rt.stats();
    var check = ck().validate(cfg, { live_stats: liveStats });
    if (!check.ok) return [409, { error: "validation_failed", message: "校验未通过，不能生效", check: check }];
    if (action === "submit") {
      if (!body.confirm) return [400, { error: "confirm_required", message: "需要二次确认" }];
      var risk = res.risk || { approval: true, reasons: ["新建活动涉及奖品与预算"] };
      if (d.kind === "create") {
        risk = { approval: true, confirm: true, reasons: ["新建活动：奖品、概率、库存属于涉钱字段"] };
      } else if (d.kind === "reuse") {
        risk = { approval: true, confirm: true, reasons: ["跳站点复用：在新站点新建活动，奖品与预算需要审批"] };
      } else {
        var why = (risk.reasons || []).slice();
        risk = { approval: true, confirm: true, reasons: why.length ? why : ["修改线上活动：所有改动都需要审批后生效"] };
      }
      if (risk.approval) {
        var card = { title: "活动变更待审批", activity_id: cfg.activity_id, kind: d.kind, text: d.text,
                     reasons: risk.reasons, changes: ck().scoredChanges(res.changes || []).slice(0, 20),
                     cost: ck().costEstimate(cfg), submitted_at: st().nowIso(),
                     channel: "内部 IM（演示，未真实对接）" };
        st().updateDraft(did, { state: "pending_approval", approval: { card: card, decision: null },
                                event: "运营二次确认，提交审批" });
        return [200, draftView(st().draft(did))];
      }
      return publishDraft(did, d, cfg, null);
    }
    if (action === "approve") {
      if (d.state !== "pending_approval") return [409, { error: "not_pending", message: "这份草稿不在待审批状态" }];
      var approver = String(body.approver || "审核人").trim().slice(0, 40);
      st().updateDraft(did, { approval: Object.assign({}, d.approval, { decision: "approved", by: approver }),
                              event: approver + " +1 通过" });
      return publishDraft(did, st().draft(did), cfg, approver);
    }
    if (action === "feature") {
      st().setFeatured(cfg.activity_id);
      return [200, { featured: st().featured() }];
    }
    return [404, { error: "not_found" }];
  }

  // ------------------------------------------------------------------ routes
  function handleGet(path, q) {
    var D = window.O4_DATA.tables;
    if (path === "/api/stats") {
      var rt = eng().get(q.activity_id);
      return rt ? [200, rt.stats()] : [404, { error: "no_activity" }];
    }
    if (path === "/api/me") {
      var r2 = eng().get(q.activity_id || st().featured());
      if (r2) patchRuntime(r2);
      if (!r2 || !okUid(q.user_id)) return [400, { error: "bad_request" }];
      return [200, r2.me(q.user_id)];
    }
    if (path === "/api/public/activity") {
      var a = publicActivity(q.activity_id, q.draft);
      return a ? [200, a] : [404, { error: "no_activity" }];
    }
    if (path === "/api/public/quizzes") {
      var out = [];
      st().list().forEach(function (x) {
        if (x.gameplay !== "quiz") return;
        var cfg = st().liveConfig(x.activity_id) || {}, copy = {};
        Object.keys(cfg.copy || {}).forEach(function (k) { copy[k] = { title: (cfg.copy[k] || {}).title }; });
        out.push({ activity_id: x.activity_id, copy: copy, default_locale: cfg.default_locale,
                   time_window: cfg.time_window,
                   quiz_bank: (cfg.gameplay_rules || {}).quiz_bank || "bf_persona_v1",
                   event_en: (cfg.meta || {}).event_en });
      });
      out.sort(function (m, n) {
        var x = (m.time_window || {}).start || "", y = (n.time_window || {}).start || "";
        return x < y ? 1 : x > y ? -1 : 0;
      });
      return [200, { quizzes: out }];
    }
    if (path === "/api/checkin") {
      var cfg2 = st().liveConfig(q.activity_id || "");
      if (!cfg2 || cfg2.gameplay !== "checkin" || !okUid(q.user_id)) return [400, { error: "bad_request" }];
      return [200, st().checkinView(cfg2, q.user_id, O4.sites.siteToday(cfg2))];
    }
    if (path === "/api/public/persona_stats") {
      var r3 = eng().get(q.activity_id || st().featured());
      var ev = r3 ? r3.eventsSnapshot() : {}, personas = {};
      Object.keys(ev).forEach(function (k) { if (k.indexOf("persona:") === 0) personas[k.slice(8)] = ev[k]; });
      return [200, personas];
    }
    if (path.indexOf("/api/content/") === 0) {
      var name = path.split("/").pop().replace(/[^a-z0-9_]/g, "");
      var bank = st().bank(name);
      return bank ? [200, bank] : [404, { error: "not_found" }];
    }
    if (path === "/api/console/health") {
      return [200, { ai_available: pl().useAi(), mode: pl().mode(), model: pl().useAi() ? O4.llm.model() : null,
                     featured: st().featured(), showcase: (window.O4_DATA.activities[0] || {}).activity_id,
                     static_build: true, built_at: window.O4_DATA.built_at }];
    }
    if (path === "/api/console/activities") return [200, { activities: st().list(), featured: st().featured() }];
    var m = /^\/api\/console\/activities\/([\w-]+)$/.exec(path);
    if (m) return consoleActivity(m[1]);
    m = /^\/api\/console\/drafts\/(\w+)$/.exec(path);
    if (m) {
      var d = st().draft(m[1]);
      return d ? [200, draftView(d)] : [404, { error: "no_draft" }];
    }
    return [404, { error: "not_found" }];
  }

  function handlePost(path, body) {
    var D = window.O4_DATA.tables;
    if (path === "/api/draw") {
      var uid = body.user_id;
      if (!okUid(uid)) return [400, { error: "bad_request", message: "user_id must be a 1-128 character string" }];
      var rid = body.request_id;
      if (rid !== null && rid !== undefined && (typeof rid !== "string" || !(rid.length >= 1 && rid.length <= 64))) {
        return [400, { error: "bad_request", message: "request_id must be a 1-64 character string" }];
      }
      var rt = eng().get(typeof body.activity_id === "string" ? body.activity_id : null);
      if (!rt) return [403, { error: "activity_not_open", message: "No activity is running" }];
      patchRuntime(rt);
      var gate = st().liveConfig(rt.conf.activity_id);
      if (gate && gate.gameplay === "checkin") {
        if (!st().checkinView(gate, uid, O4.sites.siteToday(gate)).unlocked) {
          return [403, { error: "checkin_required", message: "Check in for the required days first" }];
        }
      }
      return rt.draw(uid, rid === undefined ? null : rid);
    }
    if (path === "/api/reset") {
      try { var r = eng().reset(body); return [200, { ok: true, activity_id: r.conf.activity_id }]; }
      catch (e) { return [400, { error: "invalid_config", message: e.message }]; }
    }
    if (path === "/api/bonus") {
      var rtb = eng().get(body.activity_id || st().featured());
      if (!rtb || !okUid(body.user_id)) return [400, { error: "bad_request" }];
      var got = rtb.grantBonus(body.user_id, String(body.kind || ""));
      return [200, { granted: got[0], remaining_chances: got[1] }];
    }
    if (path === "/api/checkin") {
      var cfg = st().liveConfig(String(body.activity_id || ""));
      if (!cfg || cfg.gameplay !== "checkin" || !okUid(body.user_id)) return [400, { error: "bad_request" }];
      var today = O4.sites.siteToday(cfg), back = body.demo_backfill;
      if (back !== null && back !== undefined) {
        if (!(typeof back === "number" && back % 1 === 0 && back > 0 && back < 60)) return [403, { error: "demo_disabled" }];
        st().checkin(cfg.activity_id, body.user_id, today, back);
      } else {
        var pub = publicActivity(cfg.activity_id);
        if (pub && pub.status !== "open") return [403, { error: "activity_not_open" }];
        st().checkin(cfg.activity_id, body.user_id, today);
      }
      return [200, st().checkinView(cfg, body.user_id, today)];
    }
    if (path === "/api/events") {
      var rte = eng().get(body.activity_id || st().featured());
      var kind = String(body.type || "");
      if (!rte || !(EVENT_TYPES.indexOf(kind) >= 0 || /^persona:[a-z_]{1,40}$/.test(kind))) return [400, { error: "bad_event" }];
      rte.recordEvent(kind);
      return [200, { ok: true }];
    }
    return null;   // console routes are async; handled in consolePost
  }

  function consolePost(path, body) {
    var D = window.O4_DATA.tables;
    if (path === "/api/console/directions") {
      var text = String(body.text || "").trim();
      if (!text) return Promise.resolve([400, { error: "empty", message: "请先输入一句话需求" }]);
      var calls = [], dcalls = [];
      return Promise.all([pl().extract(text, calls), pl().directions(text, dcalls)]).then(function (both) {
        var sid = st().newId();
        st().sessions[sid] = { text: text, slots: both[0], calls: calls.concat(dcalls), dirs: both[1] };
        return [200, parseView(sid, st().sessions[sid])];
      }, function (e) {
        return [503, { error: "ai_unavailable",
                       message: "AI 服务暂时不可用：" + e.message + "。发奖服务和已上线活动不受影响。" }];
      });
    }
    if (path === "/api/console/recheck") {
      var sess = st().sessions[body.session || ""];
      if (!sess) return Promise.resolve([400, { error: "session_expired", message: "解析结果已过期，请重新点一次“解析需求”" }]);
      sess.slots = mergeSlots(sess.slots, body.patch || {});
      return Promise.resolve([200, parseView(body.session, sess)]);
    }
    if (path === "/api/console/create") {
      var sess2 = st().sessions[body.session || ""];
      var text2 = String(body.text || (sess2 || {}).text || "").trim();
      if (!text2) return Promise.resolve([400, { error: "empty", message: "请先输入一句话需求" }]);
      var budget = typeof body.budget === "number" ? body.budget : null;
      var currency = String(body.currency || "").trim().toUpperCase();
      if (D.ALLOWED_CURRENCIES.indexOf(currency) < 0) {
        return Promise.resolve([400, { error: "currency_required",
                                       message: "请先在“我听懂的”里选择币种（网站支持的 " + D.ALLOWED_CURRENCIES.length + " 种之一）" }]);
      }
      var gp = body.gameplay || ((sess2 || {}).slots || {}).gameplay || "quiz";
      var locale = null;
      if (gp !== "quiz") {
        locale = String(body.locale || "").trim().toLowerCase();
        if (D.ALLOWED_LOCALES.indexOf(locale) < 0) {
          return Promise.resolve([400, { error: "locale_required",
                                         message: "请先在“我听懂的”里选择页面语言（目前支持：" + D.ALLOWED_LOCALES.join("、") + "）" }]);
        }
      }
      var slots = null, preCalls = [];
      if (sess2 && !body.answers) {
        slots = JSON.parse(JSON.stringify(sess2.slots));
        preCalls = sess2.calls;
        if (body.gameplay) slots.gameplay = body.gameplay;
        if (body.bank) slots.quiz_bank = body.bank;
        if (body.patch) slots = mergeSlots(slots, body.patch);
      }
      if (body.answers) text2 = text2 + "\n运营补充：" + String(body.answers).trim();
      return pl().create(text2, { budget: budget, slots: slots, currency: currency, locale: locale }).then(function (res) {
        res.calls = preCalls.concat(res.calls || []);
        var d = st().addDraft("create", text2, res);
        return [200, draftView(d)];
      });
    }
    if (path === "/api/console/modify" || path === "/api/console/reuse") {
      var aid = body.activity_id, text3 = String(body.text || "").trim();
      var base = st().liveConfig(aid);
      if (!base || !text3) return Promise.resolve([400, { error: "bad_request", message: "需要选择活动并输入一句话" }]);
      var a = st().activity(aid);
      if (path.indexOf("modify") >= 0) {
        var rtm = eng().get(aid);
        var live = !!(rtm && rtm.windowStatus() === "open" && rtm.stats().total_draws > 0);
        return pl().modify(base, text3, { live_stats: rtm ? rtm.stats() : null, live: live }).then(function (res) {
          res.in_progress = live;
          var d = st().addDraft("modify", text3, res, aid, a.live_version);
          return [200, draftView(d)];
        });
      }
      return pl().reuse(base, text3).then(function (res) {
        var d = st().addDraft("reuse", text3, res, aid, a.live_version);
        return [200, draftView(d)];
      });
    }
    var m = /^\/api\/console\/activities\/([\w-]+)\/rollback$/.exec(path);
    if (m) {
      var aid2 = m[1], a2 = st().activity(aid2), v = body.version;
      if (!a2 || !(typeof v === "number" && v % 1 === 0 && v >= 1 && v <= a2.versions.length)) {
        return Promise.resolve([400, { error: "bad_request", message: "版本号不存在" }]);
      }
      var cur = st().liveConfig(aid2);
      var target = JSON.parse(JSON.stringify(a2.versions[v - 1].config));
      var changes = ck().diff(cur, target);
      var rtr = eng().get(aid2);
      var liveR = !!(rtr && rtr.windowStatus() === "open" && rtr.stats().total_draws > 0);
      var checkR = ck().validate(target, { live_stats: rtr ? rtr.stats() : null });
      var resR = { status: "rollback", config: target, changes: changes, risk: ck().classifyRisk(changes, liveR),
                   summary: "回滚到 v" + v + "（只回退配置，已发放数量和用户记录保留）",
                   calls: [], in_progress: liveR,
                   validation: { passed: checkR.ok, errors: checkR.errors.map(function (e) { return e.message; }),
                                 warnings: checkR.warnings.map(function (w) { return w.message; }) } };
      var dR = st().addDraft("rollback", "回滚到 v" + v, resR, aid2, a2.live_version);
      return Promise.resolve([200, draftView(dR)]);
    }
    m = /^\/api\/console\/drafts\/(\w+)\/revise$/.exec(path);
    if (m) {
      var d0 = st().draft(m[1]), text4 = String(body.text || "").trim();
      var base0 = ((d0 || {}).result || {}).config;
      if (!d0 || !base0 || !text4) {
        return Promise.resolve([400, { error: "bad_request", message: "需要一份有配置的草稿和一句修改" }]);
      }
      return pl().modify(base0, text4, { live: false }).then(function (res) {
        res.revised_from = d0.id;
        var aid0 = d0.base_activity;
        var liveCfg = (aid0 && d0.kind === "modify") ? st().liveConfig(aid0) : null;
        if (liveCfg && res.config) {
          var rt0 = eng().get(aid0);
          var inProg = !!(rt0 && rt0.windowStatus() === "open" && rt0.stats().total_draws > 0);
          res.changes = ck().diff(liveCfg, res.config);
          res.risk = ck().classifyRisk(res.changes, inProg);
          res.in_progress = inProg;
          res.vs_live = true;
        }
        ["assumptions", "notes"].forEach(function (k) {
          if (d0.result[k] !== undefined && res[k] === undefined) res[k] = d0.result[k];
        });
        var kind = ["create", "modify", "reuse"].indexOf(d0.kind) >= 0 ? d0.kind : "modify";
        var d = st().addDraft(kind, text4, res, d0.base_activity, d0.base_version);
        d.history.unshift({ at: d.created_at, event: "基于草稿 " + d0.id + " 继续修改" });
        st().save();
        return [200, draftView(d)];
      });
    }
    m = /^\/api\/console\/drafts\/(\w+)\/(submit|approve|reject|feature)$/.exec(path);
    if (m) return Promise.resolve(draftAction(m[1], m[2], body));
    if (path === "/api/console/import") {
      var cfgI = body.config;
      if (!(cfgI && typeof cfgI === "object" && cfgI.activity_id)) {
        return Promise.resolve([400, { error: "bad_request", message: "需要一份带 activity_id 的完整配置" }]);
      }
      var checkI = ck().validate(cfgI);
      var resI = { status: "imported", config: cfgI, changes: [], calls: [], summary: "导入已有配置",
                   risk: { approval: true, confirm: true, reasons: ["导入配置：奖品、概率、库存属于涉钱字段"] },
                   validation: { passed: checkI.ok, errors: checkI.errors.map(function (e) { return e.message; }),
                                 warnings: checkI.warnings.map(function (w) { return w.message; }) } };
      var dI = st().addDraft("import", body.note || "导入配置", resI);
      return Promise.resolve([200, draftView(dI)]);
    }
    if (path === "/api/console/validate") {
      var cfgV = body.config;
      return Promise.resolve([200, (cfgV && typeof cfgV === "object")
        ? ck().validate(cfgV) : { ok: false, errors: [{ path: "", message: "缺少 config" }] }]);
    }
    m = /^\/api\/console\/activities\/([\w-]+)\/feature$/.exec(path);
    if (m && st().activity(m[1])) {
      st().setFeatured(m[1]);
      return Promise.resolve([200, { featured: st().featured() }]);
    }
    return Promise.resolve([404, { error: "not_found" }]);
  }

  // ------------------------------------------------------------------ the shim
  function route(path, search, method, bodyText) {
    var q = {};
    new URLSearchParams(search || "").forEach(function (v, k) { if (q[k] === undefined) q[k] = v; });
    if (method === "GET") return Promise.resolve(handleGet(path, q));
    var body = null, err = null;
    if (bodyText) {
      try { body = JSON.parse(bodyText); } catch (e) { err = "request body must be UTF-8 JSON"; }
    }
    if (path === "/api/draw" || path === "/api/reset") {
      if (err || (path === "/api/draw" && !(body && typeof body === "object"))) {
        return Promise.resolve([400, { error: "bad_request", message: err || "body must be a JSON object" }]);
      }
    } else if (err) {
      return Promise.resolve([400, { error: "bad_request", message: err }]);
    }
    var direct = handlePost(path, (body && typeof body === "object") ? body : {});
    if (direct) return Promise.resolve(direct);
    return consolePost(path, (body && typeof body === "object") ? body : {}).catch(function (e) {
      return [500, { error: "internal_error", message: (e && e.name ? e.name : "Error") + ": " + (e && e.message) }];
    });
  }

  window.fetch = function (input, init) {
    var url = typeof input === "string" ? input : (input && input.url);
    if (typeof url !== "string" || url.indexOf("/api/") !== 0) return realFetch(input, init);
    init = init || {};
    var method = String(init.method || (input && input.method) || "GET").toUpperCase();
    var hash = url.indexOf("?");
    var path = hash < 0 ? url : url.slice(0, hash);
    var search = hash < 0 ? "" : url.slice(hash + 1);
    return route(path, search, method, init.body || null).then(function (pair) {
      return json(pair[0], pair[1]);
    });
  };

  O4.store.bootstrap();
  O4.api = { publicActivity: publicActivity, route: route };
})(window.O4 = window.O4 || {});
