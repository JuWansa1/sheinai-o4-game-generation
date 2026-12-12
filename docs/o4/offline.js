/* Browser port of app/ai/offline.py: the rule-based mode, so the console works with no AI at all.
 *
 * Produces the same JSON shapes as the AI steps (slots, directions, change list, reuse params,
 * copy), so the rest of the pipeline is identical in both modes. Handles common Chinese phrasings
 * only -- same scope as the Python. Every word list (sites, currencies, gameplays, events, copy
 * templates) is dumped out of offline.py by tools/build_static.py, so the vocabulary cannot drift;
 * what is re-implemented here is the matching itself.
 */
(function (O4) {
  "use strict";
  var D = window.O4_DATA.tables;
  var CK = null;   // resolved lazily: configkit.js is loaded before this file, O4.ck after
  function ck() { return CK || (CK = O4.ck); }
  var OFF = {};

  var N = D.N;
  var LABEL_ALT = D.LABEL_KEYS.join("|");

  function reEsc(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
  function squash(text) { return String(text === null || text === undefined ? "" : text).replace(/\s+/g, ""); }
  function has(t, w) { return t.indexOf(w) >= 0; }
  function anyIn(t, words) { return words.some(function (w) { return has(t, w); }); }
  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  function uniq(list) { var out = []; list.forEach(function (x) { if (out.indexOf(x) < 0) out.push(x); }); return out; }
  function fmtNum(v) { return v === null || v === undefined ? "" : String(v); }

  function num(s) {
    var v = String(s === null || s === undefined ? "" : s).trim();
    if (/^\d+$/.test(v)) return parseInt(v, 10);
    return D.CN[v] === undefined ? null : D.CN[v];
  }
  OFF.num = num;
  OFF.squash = squash;

  function currencyOf(word) {
    word = word || "";
    for (var i = 0; i < D.CURRENCIES.length; i++) {
      if (has(word, D.CURRENCIES[i][0])) return D.CURRENCIES[i][1];
    }
    return null;
  }
  OFF.currencyOf = currencyOf;

  OFF.findSites = function (text) {
    var t = squash(text);
    var mask = D.CURRENCIES.map(function (x) { return x[0]; })
      .concat(D.LANGS.map(function (x) { return x[0]; }))
      .concat(Object.keys(D.CITY_TZ).map(function (c) { return c + "时间"; }));
    mask.forEach(function (w) {
      if (!w) return;
      t = t.split(w).join(new Array(w.length + 1).join("#"));
    });
    var taken = new Array(t.length), found = [];
    D.SITE_WORDS.forEach(function (pair) {
      var w = pair[0], code = pair[1];
      if (!w) return;
      var re = new RegExp(reEsc(w), "g"), m;
      while ((m = re.exec(t)) !== null) {
        var s = m.index, e = s + m[0].length, clash = false;
        for (var i = s; i < e; i++) if (taken[i]) clash = true;
        if (!clash) {
          for (var j = s; j < e; j++) taken[j] = true;
          found.push([s, code, w]);
        }
        if (m[0].length === 0) re.lastIndex++;
      }
    });
    found.sort(function (a, b) { return a[0] - b[0] || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0); });
    var out = [];
    found.forEach(function (f) {
      if (!out.some(function (x) { return x.region === f[1]; })) out.push({ region: f[1], said: f[2] });
    });
    return out;
  };

  /* [[date, time|null], ...] in order of appearance; the year defaults to 2026. */
  OFF.findDates = function (t) {
    var out = [], re = /(?:(\d{4})年)?(\d{1,2})月(\d{1,2})日?(零点)?/g, m;
    while ((m = re.exec(t)) !== null) {
      var y = m[1] || "2026";
      out.push([y + "-" + pad2(parseInt(m[2], 10)) + "-" + pad2(parseInt(m[3], 10)), m[4] ? "00:00:00" : null, m.index + m[0].length]);
      if (m[0].length === 0) re.lastIndex++;
    }
    if (out.length === 1) {
      var re2 = /(?:到|至|~|-|—)(\d{1,2})日/g;
      re2.lastIndex = out[0][2];
      var m2 = re2.exec(t);
      if (m2) out.push([out[0][0].slice(0, 8) + pad2(parseInt(m2[1], 10)), null, m2.index + m2[0].length]);
    }
    return out.map(function (x) { return [x[0], x[1]]; });
  };

  OFF.findLangs = function (t) {
    var hits = [];
    D.LANGS.forEach(function (pair) {
      var i = t.indexOf(pair[0]);
      if (i >= 0) hits.push([i, pair[1]]);
    });
    hits.sort(function (a, b) { return a[0] - b[0] || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0); });
    var out = uniq(hits.map(function (x) { return x[1]; }));
    return out.length ? out : null;
  };

  OFF.findTz = function (t) {
    var cities = Object.keys(D.CITY_TZ).sort(function (a, b) { return b.length - a.length; });
    for (var i = 0; i < cities.length; i++) {
      if (has(t, cities[i] + "时间")) return D.CITY_TZ[cities[i]];
    }
    return null;
  };

  OFF.findEvent = function (t) {
    for (var i = 0; i < D.EVENT_KEYS.length; i++) if (has(t, D.EVENT_KEYS[i])) return D.EVENT_KEYS[i];
    return null;
  };

  // --------------------------------------------------------------------- create
  OFF.extract = function (text) {
    var t = squash(text);
    var slots = { sites: OFF.findSites(text), gameplay: null, event: OFF.findEvent(t), locales: OFF.findLangs(t),
                  default_locale: null, timezone: OFF.findTz(t), start: null, end: null, per_user_draws: null,
                  draws_scope: null, per_user_wins: null, wins_unlimited: false, tier_count: null,
                  tier_order: "unspecified", tiers: [], gameplay_rules: {}, style: null, budget: null };
    for (var i = 0; i < D.GAMEPLAY_KW.length; i++) {
      if (has(t, D.GAMEPLAY_KW[i][0])) { slots.gameplay = D.GAMEPLAY_KW[i][1]; break; }
    }
    var dates = OFF.findDates(t);
    if (dates.length) {
      slots.start = { date: dates[0][0], time: dates[0][1] };
      if (dates.length > 1) slots.end = { date: dates[1][0], time: dates[1][1] };
      else if (has(t, "当天")) slots.end = { date: dates[0][0], time: null };
    }
    t.split(/[，,。；;！!？?\n]/).forEach(function (c) {
      if (has(c, "不限中奖")) { slots.wins_unlimited = true; return; }
      var m = new RegExp("最多中(?:奖)?" + N + "次").exec(c) || new RegExp("中奖(?:上限|次数)?(?:为|最多)" + N + "次").exec(c);
      if (m) { slots.per_user_wins = num(m[1]); return; }
      if (anyIn(c, ["额外", "团长", "分享", "助力", "签到"])) return;
      if (anyIn(c, ["每人", "每个用户", "每位用户", "每位"])) {
        var m2 = new RegExp(N + "(?:次|个)").exec(c);
        if (m2) {
          slots.per_user_draws = num(m2[1]);
          slots.draws_scope = (has(c, "每天") || has(c, "每日")) ? "daily" : (has(c, "整场") ? "whole" : null);
        }
      }
    });
    var rules = slots.gameplay_rules;
    [["group_size", N + "人(?:拼团|成团|团)"],
     ["leader_bonus_draws", "团长多" + N + "?次"],
     ["share_bonus_draws", "分享[^，,。]*?(?:额外|多)(?:再)?(?:抽|玩|开)?" + N + "次"],
     ["checkin_days_required", "连续签到" + N + "天"],
     ["invite_required", "邀请(?:满)?" + N + "(?:个|位)?(?:好友|人)"],
     ["quiz_questions", "(?:答完|回答|答)" + N + "道"]].forEach(function (pair) {
      var m = new RegExp(pair[1]).exec(t);
      if (m) rules[pair[0]] = m[1] ? num(m[1]) : 1;
    });
    var mc = new RegExp("分" + N + "档").exec(t) || new RegExp(N + "档奖品").exec(t);
    if (mc) slots.tier_count = num(mc[1]);
    else if (has(t, "只有一档")) slots.tier_count = 1;
    slots.tiers = OFF.tiers(t);
    if (slots.tiers.length && slots.tier_count === null && /(头奖|一等奖)/.test(t) && slots.tiers.length > 1) {
      slots.tier_count = slots.tiers.length;
    }
    if (has(t, "从高到低") || /(头奖|一等奖|二等奖)/.test(t) || slots.tier_count) slots.tier_order = "explicit";
    var ms = /(?:主色调|色调|风格)([^，。,]+)/.exec(t);
    if (ms) slots.style = ms[1];
    var mb = /预算(\d+)/.exec(t);
    if (mb) slots.budget = parseInt(mb[1], 10);
    return slots;
  };

  OFF.tiers = function (t) {
    var curAlt = D.CURRENCIES.map(function (x) { return reEsc(x[0]); }).join("|");
    var pats = [["product", new RegExp("(\\d+(?:\\.\\d+)?)元购", "g")],
                ["coupon", new RegExp("(\\d+(?:\\.\\d+)?)(" + curAlt + ")?(?:优惠)?券", "g")],
                ["points", new RegExp("(\\d+)积分|积分(\\d+)点", "g")],
                ["free_shipping", new RegExp("免邮券|免邮|包邮券|免运费", "g")],
                ["gift", new RegExp("实物小礼品|实物礼品|小礼品", "g")]];
    var hits = [];
    pats.forEach(function (pair) {
      var kind = pair[0], re = pair[1], m;
      re.lastIndex = 0;
      while ((m = re.exec(t)) !== null) {
        var s = m.index, e = s + m[0].length;
        var overlap = hits.some(function (h) { return s < h[2] && h[1] < e; });
        if (!overlap) hits.push([kind, s, e, m]);
        if (m[0].length === 0) re.lastIndex++;
      }
    });
    hits.sort(function (a, b) { return a[1] - b[1]; });
    var out = [];
    hits.forEach(function (h, i) {
      var kind = h[0], s = h[1], e = h[2], m = h[3];
      var nxt = i + 1 < hits.length ? hits[i + 1][1] : t.length;
      var seg = t.slice(e, nxt);
      var cut = /每人|活动|。/.exec(seg);
      if (cut) seg = seg.slice(0, cut.index);
      var tier = { label: null, reward_type: kind, value: null, currency: null, min_spend: null,
                   stock_total: null, probability: null };
      if (kind === "coupon") {
        tier.value = parseFloat(m[1]);
        tier.currency = currencyOf(m[2] || "");
      } else if (kind === "points") {
        tier.value = parseInt(m[1] || m[2], 10);
      } else if (kind === "product") {
        var pm = new RegExp("到手价(\\d+(?:\\.\\d+)?)(" + curAlt + ")?").exec(seg);
        tier.value = pm ? parseFloat(pm[1]) : Math.trunc(parseFloat(m[1]));
        tier.currency = pm ? currencyOf(pm[2] || "") : null;
      } else {
        tier.value = 1;
      }
      var sm = /(\d+)(?:张|份|个|名)/.exec(seg);
      if (sm) tier.stock_total = parseInt(sm[1], 10);
      var pp = /(\d+(?:\.\d+)?)%/.exec(seg);
      if (pp) tier.probability = parseFloat(pp[1]) / 100;
      var from = Math.max(out.length ? hits[i - 1][2] : 0, s - 8);
      var lm = new RegExp("(" + LABEL_ALT + ")").exec(t.slice(from, s));
      if (lm) tier.label = lm[1];
      out.push(tier);
    });
    if (!out.length) {
      var re2 = new RegExp("(" + LABEL_ALT + ")[^、，,；;]*?(\\d+(?:\\.\\d+)?)%", "g"), m2;
      while ((m2 = re2.exec(t)) !== null) {
        out.push({ label: m2[1], reward_type: null, value: null, currency: null, min_spend: null,
                   stock_total: null, probability: parseFloat(m2[2]) / 100 });
        if (m2[0].length === 0) re2.lastIndex++;
      }
    }
    return out;
  };

  /* Build one direction card. Titles and gameplay never come from free text. */
  OFF.makeDirection = function (slot, key, requested, fit, text, event) {
    if (key === "custom") {
      var th = O4.quizgen.themeFor(text, event);
      return { key: slot, lib: "custom", gameplay: "quiz", title: th.title, hook: th.hook,
               share_reason: "题目、人格和关系卡都按这场活动现写，结果卡是天然的社交货币，分享不绑奖励",
               fit: fit || ((requested === "quiz" && slot === "A") ? "需求点名的玩法" : "AI 按本场主题定制"),
               implemented: true, page: "完整页面 · AI 定制题库", bank: "ai" };
    }
    var lib = D.LIBRARY[key], gp = lib[0], title = lib[1], hook = lib[2], share = lib[3];
    var page = D.FULL_PAGE.indexOf(gp) >= 0 ? "完整页面" : "通用开奖页";
    return { key: slot, lib: key, gameplay: gp, title: title, hook: hook, share_reason: share,
             fit: fit || ((requested && gp === requested && slot === "A") ? "需求点名的玩法" : page),
             implemented: true, page: page, bank: D.QUIZ_BANKS[key] || null };
  };

  /* A = what the request named, B = a quiz written for this occasion, C = a similar mechanic. */
  OFF.pickDirections = function (text, picks, fits) {
    var sl = OFF.extract(text);
    var g = sl.gameplay, ev = sl.event, chosen;
    if (new RegExp(D.REDFLAG_RE, "i").test(text || "")) chosen = ["redflags", "custom", "wheel"];
    else if (g === "quiz") chosen = ["custom", "redflags", "wheel"];
    else if (g) chosen = [g, "custom", D.SIMILAR[g] || "wheel"];
    else chosen = ["custom", "wheel", "calendar"];
    (picks || []).some(function (k) {
      if (D.LIBRARY[k] && chosen.indexOf(k) < 0 && k !== "persona") { chosen[2] = k; return true; }
      return false;
    });
    fits = fits || {};
    return ["A", "B", "C"].map(function (slot, i) {
      return OFF.makeDirection(slot, chosen[i], g, fits[chosen[i]], text, ev);
    });
  };

  OFF.directions = function (text) { return OFF.pickDirections(text); };

  // --------------------------------------------------------------------- modify / reuse
  OFF.route = function (text) {
    return anyIn(text || "", ["复制", "复用", "照搬", "搬到", "同步到", "拷贝"]) ? "reuse" : "modify";
  };

  OFF.modifyOps = function (base, text) {
    var t = squash(text), ops = [], said = [];
    var tiers = base.tiers || [], idx = null;
    var m = /(头奖|一等奖|二等奖|三等奖|四等奖|第([1-9一二三四五])档)/.exec(t);
    if (m) {
      idx = D.LABELS[m[1]] !== undefined ? D.LABELS[m[1]] : (num(m[2]) || 1) - 1;
    } else if (tiers.length === 1) idx = 0;
    if (has(t, "库存") || has(t, "份") || has(t, "张")) {
      var m1 = new RegExp("(?:追加|增加|加|补)" + N + "(?:份|张|个)").exec(t);
      var m2 = new RegExp("(?:减少|减)" + N + "(?:份|张|个)").exec(t);
      var m3 = new RegExp("库存(?:改为|改成|调到|调整为|设为)" + N).exec(t);
      if ((m1 || m2 || m3) && idx === null) {
        return { ops: [], summary_zh: "", questions: ["要改哪一档的库存？（例如：头奖库存追加 30 份）"] };
      }
      if (m1) {
        ops.push({ op: "increase", path: "tiers[" + idx + "].stock_total", by: num(m1[1]) });
        said.push("第 " + (idx + 1) + " 档库存 +" + num(m1[1]));
      } else if (m2) {
        ops.push({ op: "decrease", path: "tiers[" + idx + "].stock_total", by: num(m2[1]) });
        said.push("第 " + (idx + 1) + " 档库存 -" + num(m2[1]));
      } else if (m3) {
        ops.push({ op: "set", path: "tiers[" + idx + "].stock_total", value: num(m3[1]) });
        said.push("第 " + (idx + 1) + " 档库存改为 " + num(m3[1]));
      }
    }
    var mp = /概率(?:改为|改成|调到|调整为)(\d+(?:\.\d+)?)%/.exec(t);
    if (mp && idx !== null) {
      ops.push({ op: "set", path: "tiers[" + idx + "].probability", value: parseFloat(mp[1]) / 100 });
      said.push("第 " + (idx + 1) + " 档概率改为 " + mp[1] + "%");
    }
    if (has(t, "不限中奖")) {
      ops.push({ op: "set", path: "limits.per_user_wins", value: null });
      said.push("取消中奖上限");
    } else if (has(t, "中奖")) {
      var mw = new RegExp("(?:改为|改成|调到|调整为)" + N + "次").exec(t);
      if (mw) {
        ops.push({ op: "set", path: "limits.per_user_wins", value: num(mw[1]) });
        said.push("中奖上限改为 " + num(mw[1]) + " 次");
      }
    } else if (/(参与|机会|次数|抽奖|可以抽|可以玩)/.test(t)) {
      var md = new RegExp("(?:改为|改成|调到|调整为|增加到|提高到)" + N + "次").exec(t);
      if (md) {
        ops.push({ op: "set", path: "limits.per_user_draws", value: num(md[1]) });
        said.push("每人参与次数改为 " + num(md[1]) + " 次");
      }
    }
    var me = /(?:延长到|延期到|结束时间改为|结束改为|截止到)(\d{1,2})月(\d{1,2})日/.exec(t);
    if (me) {
      var tw = base.time_window;
      var end = O4.sites.localIso(tw.end.slice(0, 4) + "-" + pad2(parseInt(me[1], 10)) + "-" + pad2(parseInt(me[2], 10)),
                                  tw.end.slice(11, 19), tw.timezone);
      ops.push({ op: "set", path: "time_window.end", value: end });
      said.push("结束时间改为 " + end.slice(0, 10));
    }
    var mt = /标题(?:改为|改成)[“「"']?(.+?)[”」"']?$/.exec(t);
    if (mt) {
      ops.push({ op: "set", path: "copy." + base.default_locale + ".title", value: mt[1] });
      said.push("标题改为“" + mt[1] + "”");
    }
    if (!ops.length) {
      return { ops: [], summary_zh: "",
               questions: ["没听懂要改哪里。可以这样说：头奖库存追加 30 份 / 每人参与次数改为 3 次 / 活动延长到 12 月 10 日"] };
    }
    return { ops: ops, summary_zh: said.join("；"), questions: [] };
  };

  OFF.reuseParams = function (base, text) {
    var t = squash(text);
    var sites = OFF.findSites(text).filter(function (s) { return s.region !== base.region; });
    var m = /币种(?:换成|改为|改成|用)([^，。,]+)/.exec(t);
    var dates = OFF.findDates(t);
    return { target_sites: sites, currency: m ? currencyOf(m[1]) : null, locales: OFF.findLangs(t),
             timezone: OFF.findTz(t),
             start: dates.length ? { date: dates[0][0], time: dates[0][1] } : null,
             end: dates.length > 1 ? { date: dates[1][0], time: dates[1][1] } : null,
             event: OFF.findEvent(t),
             keep_time: ((has(t, "时间") && has(t, "不变")) || null),
             keep_limits: has(t, "不变") || null, other_changes_zh: null };
  };

  // --------------------------------------------------------------------- copy templates
  OFF.copyFor = function (cfg) {
    var meta = cfg.meta || {}, g = cfg.gameplay, lim = cfg.limits;
    var n = lim.per_user_draws, daily = lim.reset_period === "daily", wins = lim.per_user_wins;
    var top = (cfg.tiers && cfg.tiers.length) ? cfg.tiers[0].reward : {};
    var evEn = meta.event_en || "", evZh = meta.event || "";
    var hasCoupon = cfg.tiers.some(function (t) { return t.reward.type === "coupon"; });
    var redflags = g === "quiz" && (cfg.gameplay_rules || {}).quiz_bank === D.QUIZ_BANKS.redflags;
    var gpEn = D.GP_EN[g] || ["Prize Draw", "Play now"];
    var gpZh = D.GP_ZH[g] || ["抽奖", "立即参与"];
    var gpEs = D.GP_ES[g] || ["Sorteo", "Jugar ahora"];
    var s = n === 1 ? "" : "s";

    var en = { title: (evEn + " " + gpEn[0]).trim(),
               subtitle: n + " chance" + s + " per person" + (daily ? " per day" : "") + ". Top prize: " + ck().rewardLabelEn(top) + ".",
               cta: gpEn[1],
               rules: n + " chance" + s + " per person" + (daily ? " per day" : " for the whole event") + ". " +
                      ((wins === null || wins === undefined) ? "No limit on prizes per person"
                        : "Up to " + wins + " prize" + (wins === 1 ? "" : "s") + " per person") +
                      ". Odds are shown on the rules page.",
               how_to_use: hasCoupon
                 ? "Coupons land in Account > Coupons and apply at checkout when your order meets the minimum spend."
                 : "Your reward is added to your account right away.",
               share_text: redflags ? "Got my 3 shopping red flags: {persona} 🚩 Too accurate. What are yours?"
                 : g === "quiz" ? "I'm a {persona}. What kind of shopper are you?"
                 : "Come play the " + evEn + " with me." };
    if (redflags) { en.title = (evEn + " 3 Red Flags").trim(); en.cta = "Find my red flags"; }

    var zh = { title: evZh + gpZh[0],
               subtitle: "每人" + (daily ? "每天" : "") + " " + n + " 次机会，头奖：" + ck().rewardLabelZh(top),
               cta: gpZh[1],
               rules: "每人" + (daily ? "每天" : "整场") + " " + n + " 次机会，" +
                      ((wins === null || wins === undefined) ? "不限中奖次数" : "整场最多中奖 " + wins + " 次") +
                      "。各档概率在规则页公示。",
               how_to_use: hasCoupon ? "优惠券已放入「我的 > 优惠券」，订单满足门槛时结账自动抵扣。"
                 : "奖励已直接发放到你的账户。",
               share_text: redflags ? "测出我的 3 个购物 red flag：{persona} 🚩 有被说中。你的呢？"
                 : g === "quiz" ? "我是{persona}，你是哪种购物人格？"
                 : "我在玩「" + evZh + gpZh[0] + "」，一起来试试！" };
    if (redflags) { zh.title = evZh + " 3 Red Flags 测试"; zh.cta = "测出我的 red flags"; }

    var evEs = D.EVENT_ES[evEn] || evEn, gpEsName = gpEs[0];
    var esTitle = evEs ? evEs + " · " + gpEsName : gpEsName;
    var es = { title: esTitle,
               subtitle: n + " oportunidad" + (n === 1 ? "" : "es") + " por persona" + (daily ? " al día" : "") +
                         ". Premio mayor: " + ck().rewardLabelEs(top) + ".",
               cta: gpEs[1],
               rules: n + " oportunidad" + (n === 1 ? "" : "es") + " por persona" + (daily ? " al día" : " durante todo el evento") + ". " +
                      ((wins === null || wins === undefined) ? "Sin límite de premios por persona"
                        : "Hasta " + wins + " premio" + (wins === 1 ? "" : "s") + " por persona") +
                      ". Las probabilidades están en la página de reglas.",
               how_to_use: hasCoupon
                 ? "Los cupones llegan a Cuenta > Cupones y se aplican al pagar cuando tu pedido alcanza el mínimo."
                 : "Tu premio se añade a tu cuenta al instante.",
               share_text: "¡Juega conmigo en " + esTitle + "!" };

    var copy = {}, noPrize = {}, names = {};
    cfg.locales.forEach(function (loc) {
      var base = loc.split("-")[0];
      var src = base === "zh" ? zh : base === "es" ? es : en;
      copy[loc] = JSON.parse(JSON.stringify(src));
      noPrize[loc] = base === "zh" ? "这次没有中奖，谢谢参与！你的下一次机会还在。"
        : base === "es" ? "Esta vez no hubo suerte. ¡Gracias por jugar!" : "Not this time. Thanks for playing!";
    });
    var labelFor = { zh: ck().rewardLabelZh, es: ck().rewardLabelEs };
    cfg.tiers.forEach(function (t) {
      names[t.prize_id] = {};
      cfg.locales.forEach(function (loc) {
        var fn = labelFor[loc.split("-")[0]] || ck().rewardLabelEn;
        names[t.prize_id][loc] = fn(t.reward);
      });
    });
    var style = meta.style_hint || "";
    var pal = anyIn(style, ["热烈", "热情", "活力", "喜庆"]) ? D.PALETTES.warm
      : anyIn(style, ["稳重", "高级", "沉稳"]) ? D.PALETTES.calm : D.PALETTES["default"];
    var theme = { style: style || "bold-playful", primary: pal[0], secondary: pal[1], background: pal[2],
                  text: pal[3], motifs: [], font_hint: "" };
    return { copy: copy, no_prize: noPrize, tier_names: names, theme: theme };
  };

  OFF.fmtNum = fmtNum;
  O4.offline = OFF;
})(window.O4 = window.O4 || {});
